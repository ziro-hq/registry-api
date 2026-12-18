# ziro-hq/registry-api

Free public listing API, agent index, and verification service for [Ziro](https://ziro.surf) skills — built with Express 5, TypeScript, Prisma 7, and Neon Postgres.

* **Live API:** https://registry.ziro.surf
* **Agent index:** https://registry.ziro.surf/skills.json
* **Stats:** https://registry.ziro.surf/stats
* **Health check:** https://registry.ziro.surf/health

## Routes

| Route | Auth | What it returns |
|---|---|---|
| `GET /health` | Public | `{"ok": true}` |
| `GET /skills` | Public | Every listing with creator info, price, status, and settled paid-call count |
| `GET /skills/:slug` | Public | One listing, including its saved `scanResult` verification report |
| `GET /skills/:slug/SKILL.md` | Public | Raw `SKILL.md` proxied from source (cached for 5 minutes) |
| `GET /skills.json` | Public | Machine-readable skill index for AI agents and crawlers |
| `GET /stats` | Public | Total skills, settled paid calls, and total USDC volume |
| `POST /skills` | Admin | Adds a listing (optionally with `exampleInput`) |
| `POST /skills/:slug/verify` | Admin | Runs the three verification checks below and updates status |

Admin routes require `Authorization: Bearer $REGISTRY_ADMIN_SECRET`.

## Verification

`POST /skills/:slug/verify` is admin-only because step 3 pays for one `skill-scan` call:

1. **Payment:** calls the endpoint unpaid with the listing's `exampleInput`. It must answer `402` offering an `exact` USDC payment on the listing's network, for the listed price, paid to the creator's Stellar address.
2. **SKILL.md:** fetches the file and checks that its frontmatter declares `name`, `description`, `endpoint`, `price`, and `network`, matching the listing.
3. **Safety scan:** pays Ziro's `skill-scan` endpoint over x402 using `VERIFIER_SECRET_KEY` to review the `SKILL.md`. Runs only when checks 1 and 2 pass, so a failing listing costs nothing.

A listing becomes `verified` when all three pass, `flagged` when the scan returns `flag`, and otherwise stays `pending` (answering `422` with the problems found). The full report, including any scan `txHash`, is stored in `scan_result`.

```bash
curl -X POST https://registry.ziro.surf/skills/repo-brief/verify \
  -H "Authorization: Bearer $REGISTRY_ADMIN_SECRET"
```

For local verification against a local `skills-api`, set `VERIFY_URL_REWRITE=https://api.ziro.surf=>http://localhost:4021` so listings keep their public URLs.

## Setup

Requires Node.js `>=24`.

```bash
npm install                 # also runs prisma generate
cp .env.example .env        # set DATABASE_URL and secrets
npm run db:deploy           # apply migrations
npm run db:seed             # first creator + repo-brief, issue-triage, skill-scan
npm run dev                 # http://localhost:4022
```

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | Neon Postgres connection string |
| `CORS_ORIGINS` | No | Comma-separated browser origins allowed for `GET` requests (default: `http://localhost:5173`) |
| `REGISTRY_ADMIN_SECRET` | For admin | Bearer token protecting `POST /skills` and `POST /skills/:slug/verify` |
| `VERIFIER_SECRET_KEY` | For verify | Stellar secret key (`S...`) that pays for `skill-scan` during verification |
| `SKILL_SCAN_URL` | No | Override `skill-scan` endpoint (default: `https://api.ziro.surf/v1/skill-scan`) |
| `VERIFY_URL_REWRITE` | No | Dev-only URL rewrite(s), e.g. `https://api.ziro.surf=>http://localhost:4021` |
| `PORT` | No | Server port (default: `4022`) |

## Database schema

`prisma/schema.prisma` and `prisma/migrations` are owned by this repository. [ziro-hq/skills-api](https://github.com/ziro-hq/skills-api) keeps a copy of `schema.prisma` only to generate its Prisma client for call logging. When changing the schema here, run `npm run db:migrate`, then copy the updated `schema.prisma` across to `skills-api`.

## Ziro repositories

| Repo | Purpose | Live |
|---|---|---|
| [ziro-hq/web](https://github.com/ziro-hq/web) | Listing page & Skill Inspector | https://ziro.surf |
| [ziro-hq/skills-api](https://github.com/ziro-hq/skills-api) | Paid skill HTTP endpoints (x402) | https://api.ziro.surf |
| [ziro-hq/registry-api](https://github.com/ziro-hq/registry-api) | Free listing API, `skills.json` & verifier | https://registry.ziro.surf |
| [ziro-hq/skills](https://github.com/ziro-hq/skills) | Open `SKILL.md` specifications | https://ziro.surf |
