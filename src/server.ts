import express, { type NextFunction, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "./db.js";
import type { Prisma } from "./generated/prisma/client.js";
import { verifySkill, VerifyBusyError } from "./verify.js";

const PORT = Number(process.env.PORT ?? 4022);
const CORS_ORIGINS = (process.env.CORS_ORIGINS ?? "http://localhost:5173").split(",").map((s) => s.trim());
const ADMIN_SECRET = process.env.REGISTRY_ADMIN_SECRET ?? "";

const app = express();
// Behind Render's proxy: trust X-Forwarded-* so URLs (x402 resource, skills.json links) use https.
app.set("trust proxy", true);
app.use(express.json({ limit: "64kb" }));

// Reads are public; the browser app needs CORS.
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && (CORS_ORIGINS.includes("*") || CORS_ORIGINS.includes(origin))) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "origin");
  }
  if (req.method === "OPTIONS") {
    res.setHeader("access-control-allow-methods", "GET");
    res.setHeader("access-control-allow-headers", "content-type");
    res.status(204).end();
    return;
  }
  next();
});

const skillInclude = { creator: true } satisfies Prisma.SkillInclude;
type SkillWithCreator = Prisma.SkillGetPayload<{ include: typeof skillInclude }>;

async function paidCallCounts(): Promise<Map<string, number>> {
  const rows = await prisma.call.groupBy({ by: ["skillId"], where: { txHash: { not: null } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.skillId, r._count._all]));
}

function publicSkill(s: SkillWithCreator, paidCalls: number) {
  return {
    slug: s.slug,
    name: s.name,
    description: s.description,
    endpoint: s.endpointUrl,
    httpMethod: s.httpMethod,
    priceUsdc: s.priceUsdc.toFixed(2),
    network: s.network,
    status: s.status,
    verifiedAt: s.verifiedAt,
    skillMdUrl: s.skillMdUrl,
    paidCalls,
    creator: { name: s.creator.name, githubHandle: s.creator.githubHandle, payTo: s.creator.stellarAddress },
  };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get(
  "/skills",
  wrap(async (_req, res) => {
    const [skills, counts] = await Promise.all([
      prisma.skill.findMany({ include: skillInclude, orderBy: { createdAt: "asc" } }),
      paidCallCounts(),
    ]);
    res.json({ skills: skills.map((s) => publicSkill(s, counts.get(s.id) ?? 0)) });
  }),
);

// Machine-readable index for agents and crawlers.
app.get(
  "/skills.json",
  wrap(async (req, res) => {
    const skills = await prisma.skill.findMany({ include: skillInclude, orderBy: { createdAt: "asc" } });
    const base = `${req.protocol}://${req.get("host")}`;
    res.json({
      version: 1,
      generatedAt: new Date().toISOString(),
      payment: { protocol: "x402", scheme: "exact", asset: "USDC" },
      skills: skills.map((s) => ({
        slug: s.slug,
        description: s.description,
        endpoint: s.endpointUrl,
        method: s.httpMethod,
        priceUsdc: s.priceUsdc.toFixed(7).replace(/0+$/, "").replace(/\.$/, ""),
        network: s.network,
        payTo: s.creator.stellarAddress,
        status: s.status,
        skillMd: `${base}/skills/${s.slug}/SKILL.md`,
      })),
    });
  }),
);

app.get(
  "/stats",
  wrap(async (_req, res) => {
    const [settled, skills] = await Promise.all([
      prisma.call.aggregate({ where: { txHash: { not: null } }, _count: { _all: true }, _sum: { amountUsdc: true } }),
      prisma.skill.count(),
    ]);
    res.json({
      skills,
      paidCalls: settled._count._all,
      volumeUsdc: (settled._sum.amountUsdc ?? 0).toString(),
    });
  }),
);

app.get(
  "/skills/:slug",
  wrap(async (req, res) => {
    const skill = await prisma.skill.findUnique({ where: { slug: String(req.params.slug) }, include: skillInclude });
    if (!skill) {
      res.status(404).json({ error: "Skill not found" });
      return;
    }
    const paidCalls = await prisma.call.count({ where: { skillId: skill.id, txHash: { not: null } } });
    res.json({ ...publicSkill(skill, paidCalls), scanResult: skill.scanResult });
  }),
);

// Raw SKILL.md, proxied from its source with a short cache.
const mdCache = new Map<string, { text: string; at: number }>();
const MD_TTL_MS = 5 * 60_000;

app.get(
  "/skills/:slug/SKILL.md",
  wrap(async (req, res) => {
    const skill = await prisma.skill.findUnique({ where: { slug: String(req.params.slug) } });
    if (!skill) {
      res.status(404).type("text/plain").send("Skill not found");
      return;
    }
    let cached = mdCache.get(skill.skillMdUrl);
    if (!cached || Date.now() - cached.at > MD_TTL_MS) {
      const upstream = await fetch(skill.skillMdUrl, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!upstream?.ok) {
        res.status(502).type("text/plain").send("Could not fetch SKILL.md");
        return;
      }
      cached = { text: (await upstream.text()).slice(0, 100_000), at: Date.now() };
      mdCache.set(skill.skillMdUrl, cached);
    }
    res.type("text/markdown; charset=utf-8").send(cached.text);
  }),
);

// ---------- Admin (shared secret until creator sign-up exists) ----------

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const given = Buffer.from(req.get("authorization")?.replace(/^Bearer /, "") ?? "");
  const expected = Buffer.from(ADMIN_SECRET);
  if (!ADMIN_SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

const SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;
const STELLAR = /^G[A-Z2-7]{55}$/;
const isHttps = (u: unknown) => typeof u === "string" && /^https:\/\/\S+$/.test(u) && u.length <= 500;

app.post(
  "/skills",
  requireAdmin,
  wrap(async (req, res) => {
    const b = req.body ?? {};
    const errors: string[] = [];
    if (!SLUG.test(b.slug ?? "")) errors.push("slug: lowercase letters, digits and dashes");
    if (typeof b.description !== "string" || !b.description.trim()) errors.push("description required");
    if (!isHttps(b.skillMdUrl)) errors.push("skillMdUrl must be https");
    if (!isHttps(b.endpointUrl)) errors.push("endpointUrl must be https");
    if (!(Number(b.priceUsdc) > 0)) errors.push("priceUsdc must be > 0");
    if (!b.creator?.githubHandle || !STELLAR.test(b.creator?.stellarAddress ?? ""))
      errors.push("creator.githubHandle and creator.stellarAddress (G...) required");
    if (errors.length) {
      res.status(400).json({ errors });
      return;
    }
    const creator = await prisma.creator.upsert({
      where: { githubHandle: b.creator.githubHandle },
      update: { stellarAddress: b.creator.stellarAddress },
      create: { name: b.creator.name ?? b.creator.githubHandle, githubHandle: b.creator.githubHandle, stellarAddress: b.creator.stellarAddress },
    });
    const exists = await prisma.skill.findUnique({ where: { slug: b.slug } });
    if (exists) {
      res.status(409).json({ error: "Slug already taken" });
      return;
    }
    const skill = await prisma.skill.create({
      data: {
        slug: b.slug,
        name: b.name ?? b.slug,
        description: b.description.trim().slice(0, 500),
        creatorId: creator.id,
        skillMdUrl: b.skillMdUrl,
        endpointUrl: b.endpointUrl,
        httpMethod: b.httpMethod === "GET" ? "GET" : "POST",
        exampleInput: b.exampleInput && typeof b.exampleInput === "object" ? b.exampleInput : undefined,
        priceUsdc: String(b.priceUsdc),
        network: b.network ?? "stellar:testnet",
      },
      include: skillInclude,
    });
    res.status(201).json(publicSkill(skill, 0));
  }),
);

// Spends USDC (one skill-scan call), so it sits behind the admin secret too.
app.post(
  "/skills/:slug/verify",
  requireAdmin,
  wrap(async (req, res) => {
    const skill = await prisma.skill.findUnique({ where: { slug: String(req.params.slug) }, include: skillInclude });
    if (!skill) {
      res.status(404).json({ error: "Skill not found" });
      return;
    }
    try {
      const report = await verifySkill(skill);
      res.status(report.status === "pending" ? 422 : 200).json({ slug: skill.slug, ...report });
    } catch (e) {
      if (e instanceof VerifyBusyError) {
        res.status(409).json({ error: e.message });
        return;
      }
      throw e;
    }
  }),
);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal error" });
});

app.listen(PORT, () => {
  console.log(`registry-api listening on http://localhost:${PORT}`);
});
