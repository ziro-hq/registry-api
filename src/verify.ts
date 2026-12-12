// Verifies a listing before it gets the "verified" badge:
//   1. payment: the endpoint, called unpaid with the example input, answers 402 with an x402 offer
//      whose network, asset (USDC), amount and payTo match the listing;
//   2. skillMd: the SKILL.md frontmatter matches the listing (endpoint, price, network);
//   3. scan: Ziro pays its own skill-scan endpoint over x402 to review the SKILL.md.
// All three pass -> verified. Scan says "flag" -> flagged. Anything else -> stays pending.

import { decodePaymentRequiredHeader } from "@x402/core/http";
import { x402Client, wrapFetchWithPayment, decodePaymentResponseHeader } from "@x402/fetch";
import { createEd25519Signer, getDefaultAsset } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { prisma } from "./db.js";
import type { Prisma, SkillStatus } from "./generated/prisma/client.js";

type Network = `${string}:${string}`;

const SKILL_SCAN_URL = process.env.SKILL_SCAN_URL ?? "https://api.ziro.surf/v1/skill-scan";
const PROBE_TIMEOUT_MS = 60_000; // facilitators on free tiers can take up to a minute to wake
const SCAN_TIMEOUT_MS = 240_000;

/**
 * Dev only: "https://api.ziro.surf=>http://localhost:4021" makes verify call a local server
 * while listings and SKILL.md keep their public URLs.
 */
const REWRITES = (process.env.VERIFY_URL_REWRITE ?? "")
  .split(",")
  .map((r) => r.split("=>").map((s) => s.trim()))
  .filter((r): r is [string, string] => r.length === 2 && !!r[0] && !!r[1]);

const rewrite = (url: string) => {
  for (const [from, to] of REWRITES) if (url.startsWith(from)) return to + url.slice(from.length);
  return url;
};

export interface CheckResult {
  ok: boolean;
  problems: string[];
}

export interface VerifyReport {
  checkedAt: string;
  status: SkillStatus;
  payment: CheckResult & { offered?: unknown };
  skillMd: CheckResult;
  scan: { ran: boolean; verdict?: "pass" | "flag"; findings?: unknown[]; txHash?: string; error?: string };
}

type SkillWithCreator = Prisma.SkillGetPayload<{ include: { creator: true } }>;

// ---------- 1. Payment offer ----------

interface Offer {
  scheme: string;
  network: string;
  amount?: string;
  maxAmountRequired?: string; // x402 v1
  asset: string;
  payTo: string;
}

async function checkPayment(skill: SkillWithCreator): Promise<CheckResult & { offered?: unknown }> {
  const problems: string[] = [];
  const url = rewrite(skill.endpointUrl);
  const init: RequestInit = { method: skill.httpMethod, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) };
  if (skill.httpMethod !== "GET") {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(skill.exampleInput ?? {});
  }

  const res = await fetch(url, init).catch((e: Error) => e);
  if (res instanceof Error) return { ok: false, problems: [`Endpoint unreachable (${res.name})`] };
  if (res.status !== 402) {
    const hint = res.status === 400 ? " (set an exampleInput the endpoint accepts)" : "";
    return { ok: false, problems: [`Endpoint answered ${res.status}, expected 402 Payment Required${hint}`] };
  }

  let accepts: Offer[] = [];
  const header = res.headers.get("PAYMENT-REQUIRED");
  try {
    if (header) accepts = decodePaymentRequiredHeader(header).accepts as Offer[];
    else accepts = ((await res.json()) as { accepts?: Offer[] }).accepts ?? []; // x402 v1 puts it in the body
  } catch {
    return { ok: false, problems: ["402 response has no readable x402 payment requirements"] };
  }

  const offer = accepts.find((a) => a.network === skill.network);
  if (!offer) {
    return { ok: false, problems: [`No payment option on ${skill.network}`], offered: accepts };
  }

  let usdc: { asset: string; decimals: number };
  try {
    usdc = getDefaultAsset(skill.network as Network, "USDC");
  } catch {
    return { ok: false, problems: [`Unsupported network ${skill.network}`], offered: offer };
  }

  const expectedAmount = skill.priceUsdc.mul(10 ** usdc.decimals).toFixed(0);
  const amount = offer.amount ?? offer.maxAmountRequired;
  if (offer.scheme !== "exact") problems.push(`Scheme is "${offer.scheme}", expected "exact"`);
  if (offer.asset !== usdc.asset) problems.push(`Asset ${offer.asset} is not USDC (${usdc.asset})`);
  if (amount !== expectedAmount)
    problems.push(`Price is ${amount} base units, listing says ${expectedAmount} (${skill.priceUsdc.toString()} USDC)`);
  if (offer.payTo !== skill.creator.stellarAddress)
    problems.push(`payTo ${offer.payTo} is not the creator's address ${skill.creator.stellarAddress}`);

  return { ok: problems.length === 0, problems, offered: offer };
}

// ---------- 2. SKILL.md frontmatter ----------

export async function fetchSkillMd(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`SKILL.md fetch returned ${res.status}`);
  return (await res.text()).slice(0, 100_000);
}

function frontmatter(md: string): Record<string, string> | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (!m) return null;
  const out: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

function checkSkillMd(skill: SkillWithCreator, md: string): CheckResult {
  const fm = frontmatter(md);
  if (!fm) return { ok: false, problems: ["SKILL.md has no frontmatter"] };
  const problems: string[] = [];
  for (const key of ["name", "description", "endpoint", "price", "network"]) {
    if (!fm[key]) problems.push(`Frontmatter is missing "${key}"`);
  }
  if (fm.endpoint && fm.endpoint !== skill.endpointUrl)
    problems.push(`Frontmatter endpoint ${fm.endpoint} does not match listing ${skill.endpointUrl}`);
  if (fm.price && Number(fm.price) !== skill.priceUsdc.toNumber())
    problems.push(`Frontmatter price ${fm.price} does not match listing ${skill.priceUsdc.toString()}`);
  if (fm.network && fm.network !== skill.network)
    problems.push(`Frontmatter network ${fm.network} does not match listing ${skill.network}`);
  if (fm.http_method && fm.http_method.toUpperCase() !== skill.httpMethod)
    problems.push(`Frontmatter http_method ${fm.http_method} does not match listing ${skill.httpMethod}`);
  return { ok: problems.length === 0, problems };
}

// ---------- 3. skill-scan, paid over x402 ----------

let payingFetch: typeof fetch | null = null;
function getPayingFetch(): typeof fetch {
  if (payingFetch) return payingFetch;
  const secret = process.env.VERIFIER_SECRET_KEY;
  if (!secret) throw new Error("VERIFIER_SECRET_KEY is not set");
  const network = (process.env.VERIFIER_NETWORK ?? "stellar:testnet") as Network;
  const signer = createEd25519Signer(secret, network);
  const client = new x402Client().register("stellar:*", new ExactStellarScheme(signer));
  payingFetch = wrapFetchWithPayment(fetch, client);
  return payingFetch;
}

async function runScan(md: string): Promise<VerifyReport["scan"]> {
  try {
    const res = await getPayingFetch()(rewrite(SKILL_SCAN_URL), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skillMd: md.slice(0, 40_000) }),
      signal: AbortSignal.timeout(SCAN_TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { verdict?: "pass" | "flag"; findings?: unknown[]; error?: string };
    if (!res.ok || !body.verdict) return { ran: false, error: body.error ?? `skill-scan returned ${res.status}` };
    const header = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
    const txHash = header ? decodePaymentResponseHeader(header).transaction : undefined;
    return { ran: true, verdict: body.verdict, findings: body.findings ?? [], txHash };
  } catch (e) {
    return { ran: false, error: (e as Error).message };
  }
}

// ---------- Run ----------

const inFlight = new Set<string>();

export class VerifyBusyError extends Error {}

export async function verifySkill(skill: SkillWithCreator): Promise<VerifyReport> {
  if (inFlight.has(skill.slug)) throw new VerifyBusyError("Verification already running for this skill");
  inFlight.add(skill.slug);
  try {
    const payment = await checkPayment(skill);

    let skillMd: CheckResult;
    let md: string | null = null;
    try {
      md = await fetchSkillMd(skill.skillMdUrl);
      skillMd = checkSkillMd(skill, md);
    } catch (e) {
      skillMd = { ok: false, problems: [(e as Error).message] };
    }

    // Only pay for a scan once the cheap checks pass.
    const scan: VerifyReport["scan"] =
      payment.ok && skillMd.ok && md ? await runScan(md) : { ran: false, error: "Skipped: fix the checks above first" };

    const status: SkillStatus =
      scan.verdict === "flag" ? "flagged" : payment.ok && skillMd.ok && scan.verdict === "pass" ? "verified" : "pending";

    const report: VerifyReport = { checkedAt: new Date().toISOString(), status, payment, skillMd, scan };
    await prisma.skill.update({
      where: { id: skill.id },
      data: {
        status,
        verifiedAt: status === "verified" ? new Date() : null,
        scanResult: report as unknown as Prisma.InputJsonValue,
      },
    });
    return report;
  } finally {
    inFlight.delete(skill.slug);
  }
}
