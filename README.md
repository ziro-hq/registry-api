# registry-api

Free listing API for Ziro skills, backed by Neon Postgres.

## Database

- `db/001_init.sql`: tables `creators`, `skills` and `calls`, plus the view `skill_call_counts`.
- `db/002_seed.sql`: the first creator and the three launch skills (repo-brief, issue-triage, skill-scan). Safe to re-run.

```bash
psql "$DATABASE_URL" -f db/001_init.sql
psql "$DATABASE_URL" -f db/002_seed.sql
```
