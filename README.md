# registry-api

Free listing API for Ziro skills, backed by Supabase Postgres.

## Database

- `supabase/migrations/20261212000000_init.sql`: tables `creators`, `skills`, `calls` and the view `skill_call_counts`. RLS is on with no policies, so only the service role can read or write.
- `supabase/seed.sql`: the first creator and the three launch skills (repo-brief, issue-triage, skill-scan).

Apply both in the Supabase SQL editor, in that order, or run `supabase db push` and then the seed.
