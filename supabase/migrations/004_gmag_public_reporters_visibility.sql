begin;

-- Keep owner access so anonymous readers never need access to the account table.
create or replace view public.gmag_public_reporters with (security_barrier = true) as
  select id, username, name, cohorts, bio, avatar_url, links
  from public.gmag_reporters
  where (is_active = true and role <> 'admin')
     or exists (
       select 1 from public.gmag_articles a
       where a.reporter_id = gmag_reporters.id and a.status = 'published'
     );

revoke all on public.gmag_public_reporters from public, anon, authenticated, service_role;
grant select on public.gmag_public_reporters to anon, authenticated, service_role;

commit;
