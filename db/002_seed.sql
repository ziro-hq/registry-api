-- First creator and the three launch skills. Safe to re-run.

insert into public.creators (name, github_handle, stellar_address)
values ('Kelechukwu Izuaba', 'Kaycee276', 'GCTUWCBVBAODT7CDNGQ6NFR5TMMMMFUFIH6EC7Q2Q3Q754J6N66DNAJ5')
on conflict (github_handle) do update set stellar_address = excluded.stellar_address;

insert into public.skills (slug, name, description, creator_id, skill_md_url, endpoint_url, http_method, price_usdc, network)
select v.slug, v.name, v.description, c.id,
       'https://raw.githubusercontent.com/ziro-hq/skills/main/' || v.slug || '/SKILL.md',
       'https://api.ziro.surf/v1/' || v.slug, 'POST', v.price, 'stellar:testnet'
from public.creators c
cross join (values
  ('repo-brief',   'repo-brief',   'GitHub repo URL in; stack, entry points, how to run and how to test it out.', 0.02),
  ('issue-triage', 'issue-triage', 'GitHub issue URL in; type, severity, likely files to touch and a reproduction checklist out.', 0.03),
  ('skill-scan',   'skill-scan',   'SKILL.md in; prompt-injection and risky-instruction findings plus a pass or flag verdict out.', 0.01)
) as v(slug, name, description, price)
where c.github_handle = 'Kaycee276'
on conflict (slug) do update
  set description = excluded.description, price_usdc = excluded.price_usdc,
      endpoint_url = excluded.endpoint_url, skill_md_url = excluded.skill_md_url;
