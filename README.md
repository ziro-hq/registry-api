# registry-api

Free listing API for Ziro skills: Express, Prisma 7 and Neon Postgres.


```bash
npm install                 # also runs prisma generate
cp .env.example .env        # set DATABASE_URL
npm run db:deploy           # apply migrations
npm run db:seed             # first creator + repo-brief, issue-triage, skill-scan
npm run dev                 # http://localhost:4022
```

| Route | What it returns |
|---|---|
| `GET /skills` | Every listing with its creator, price, status and paid-call count |
| `GET /skills/:slug` | One listing, including its scan result |
| `GET /skills/:slug/SKILL.md` | The raw SKILL.md, cached for 5 minutes |
| `GET /skills.json` | Machine-readable index for agents |
| `GET /stats` | Number of skills, settled paid calls and USDC volume |
| `POST /skills` | Adds a listing, optionally with an `exampleInput`. Needs `Authorization: Bearer $REGISTRY_ADMIN_SECRET` |
| `POST /skills/:slug/verify` | Runs the three checks below and sets the status. Admin only, because it pays for one skill-scan call |

## Verification

1. **Payment:** calls the endpoint unpaid with the listing's `exampleInput`. It must answer `402`, offering an `exact` payment in USDC on the listing's network, for the listed price, paid to the creator's address.
2. **SKILL.md:** the frontmatter must have `name`, `description`, `endpoint`, `price` and `network`, and they must match the listing.
3. **Scan:** Ziro pays its own skill-scan endpoint over x402, using `VERIFIER_SECRET_KEY`, to review the SKILL.md. The scan runs only if checks 1 and 2 pass, so a failing listing costs nothing.

The listing becomes `verified` when all three pass and `flagged` when the scan flags it. Otherwise it stays `pending`, and verify answers `422` with the problems it found. The full report is saved in `scan_result`.

For local testing, `VERIFY_URL_REWRITE=https://api.ziro.surf=>http://localhost:4021` sends the checks to a local skills-api while the listings keep their public URLs.

The schema lives in `prisma/schema.prisma`, and this repo owns the migrations. skills-api keeps a copy of the schema only to generate its client. Change the schema here, run `npm run db:migrate`, then copy the file across.
