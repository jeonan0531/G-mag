-- Apply once after 001_gmag_init.sql (and 002_gmag_audit_logs.sql), as the schema owner.
begin;

create table public.gmag_article_views (
  article_id bigint primary key references public.gmag_articles(id) on delete cascade,
  view_count bigint not null default 0 check (view_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.gmag_article_views enable row level security;

-- Remove project-wide default grants, including direct writes, TRUNCATE, and updated_at reads.
revoke all on table public.gmag_article_views from public, anon, authenticated, service_role;
grant select (article_id, view_count) on table public.gmag_article_views to anon, authenticated;
grant select, insert, update, delete on table public.gmag_article_views to service_role;

create policy gmag_article_views_public on public.gmag_article_views
  for select to anon, authenticated
  using (exists (
    select 1 from public.gmag_articles a
    where a.id = gmag_article_views.article_id and a.status = 'published'
  ));

create policy gmag_article_views_private on public.gmag_article_views
  for select to authenticated
  using (exists (
    select 1 from public.gmag_articles a
    where a.id = gmag_article_views.article_id
      and (a.reporter_id = (select public.gmag_current_reporter_id()) or (select public.gmag_is_admin()))
  ));

create function public.gmag_increment_article_view(p_article_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  next_count bigint;
begin
  if p_article_id is null or p_article_id <= 0 then
    return null;
  end if;

  -- Increment only published articles in a single atomic statement so callers
  -- cannot probe drafts, inflate unpublished counts, or touch gmag_articles.updated_at.
  insert into public.gmag_article_views (article_id, view_count, updated_at)
  select a.id, 1, now()
  from public.gmag_articles a
  where a.id = p_article_id and a.status = 'published'
  on conflict (article_id) do update
    set view_count = gmag_article_views.view_count + 1,
        updated_at = now()
  returning view_count into next_count;

  return next_count;
end;
$$;

revoke all on function public.gmag_increment_article_view(bigint) from public;
grant execute on function public.gmag_increment_article_view(bigint) to anon, authenticated, service_role;

commit;
