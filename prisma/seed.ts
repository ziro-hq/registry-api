// First creator and the three launch skills. Safe to re-run.
import { prisma } from "../src/db.js";

const SKILLS_REPO_RAW = "https://raw.githubusercontent.com/ziro-hq/skills/main";
// Placeholder until the domain is live.
const API_BASE = process.env.SKILLS_API_PUBLIC_URL ?? "https://api.ziro.surf";

const creator = await prisma.creator.upsert({
  where: { githubHandle: "Kaycee276" },
  update: { stellarAddress: "GCTUWCBVBAODT7CDNGQ6NFR5TMMMMFUFIH6EC7Q2Q3Q754J6N66DNAJ5" },
  create: {
    name: "Kelechukwu Izuaba",
    githubHandle: "Kaycee276",
    stellarAddress: "GCTUWCBVBAODT7CDNGQ6NFR5TMMMMFUFIH6EC7Q2Q3Q754J6N66DNAJ5",
  },
});

const skills = [
  { slug: "repo-brief", price: "0.02", example: { repoUrl: "https://github.com/stellar/js-stellar-sdk" }, description: "GitHub repo URL in; stack, entry points, how to run and how to test it out." },
  { slug: "issue-triage", price: "0.03", example: { issueUrl: "https://github.com/stellar/js-stellar-sdk/issues/1000" }, description: "GitHub issue URL in; type, severity, likely files to touch and a reproduction checklist out." },
  { slug: "skill-scan", price: "0.01", example: { skillMd: "---\nname: example\n---\nExample skill." }, description: "SKILL.md in; prompt-injection and risky-instruction findings plus a pass or flag verdict out." },
];

for (const s of skills) {
  const data = {
    name: s.slug,
    description: s.description,
    skillMdUrl: `${SKILLS_REPO_RAW}/${s.slug}/SKILL.md`,
    endpointUrl: `${API_BASE}/v1/${s.slug}`,
    httpMethod: "POST",
    exampleInput: s.example,
    priceUsdc: s.price,
    network: "stellar:testnet",
  };
  await prisma.skill.upsert({
    where: { slug: s.slug },
    update: data,
    create: { slug: s.slug, creatorId: creator.id, ...data },
  });
}

console.log(`Seeded creator ${creator.githubHandle} and ${skills.length} skills`);
await prisma.$disconnect();
