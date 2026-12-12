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
| `POST /skills` | Adds a listing. Needs `Authorization: Bearer $REGISTRY_ADMIN_SECRET` |

The schema lives in `prisma/schema.prisma`, and this repo owns the migrations. skills-api keeps a copy of the schema only to generate its client. Change the schema here, run `npm run db:migrate`, then copy the file across.
