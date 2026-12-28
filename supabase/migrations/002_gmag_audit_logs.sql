-- Apply once after 001_gmag_init.sql, as the schema owner.
begin;

create table public.gmag_audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  event_type text not null,
  severity text not null default 'info' check (severity in ('info', 'warn', 'critical')),
  actor_auth_id uuid,
  actor_reporter_id uuid references public.gmag_reporters(id) on delete set null,
  target_type text,
  target_id text,
  status_code integer,
  meta jsonb not null default '{}'::jsonb
);

create index gmag_audit_logs_created_idx on public.gmag_audit_logs (created_at desc);
create index gmag_audit_logs_event_idx on public.gmag_audit_logs (event_type, created_at desc);
create index gmag_audit_logs_severity_idx on public.gmag_audit_logs (severity, created_at desc);

alter table public.gmag_audit_logs enable row level security;
-- Remove project-wide default grants, including UPDATE, DELETE and TRUNCATE.
revoke all on table public.gmag_audit_logs from public, anon, authenticated, service_role;
grant select on table public.gmag_audit_logs to authenticated;
grant select, insert on table public.gmag_audit_logs to service_role;
revoke all on sequence public.gmag_audit_logs_id_seq from public, anon, authenticated, service_role;
grant usage, select on sequence public.gmag_audit_logs_id_seq to service_role;

create policy gmag_audit_logs_admin_read on public.gmag_audit_logs
  for select to authenticated using ((select public.gmag_is_admin()));

-- Empty or invalid JWT claims in a SQL or service session must not fail a write.
create function public.gmag_audit_actor() returns table (auth_id uuid, reporter_id uuid)
language plpgsql stable set search_path = public as $$
begin
  begin
    auth_id := auth.uid();
  exception when others then
    auth_id := null;
  end;
  select r.id into reporter_id from public.gmag_reporters r where r.auth_user_id = auth_id;
  return next;
end;
$$;

-- Check the complete label before truncating so even a credential prefix is not retained.
create function public.gmag_audit_label(label text) returns text
language sql immutable set search_path = public as $$
  select case
    when label ~* '(password|비밀번호|api[_ -]?key|bearer|sb_(secret|publishable)_|private key|access_token|eyJ[\w-]*\.|[a-z0-9_-]{36,})'
      or label ~* '([0-9]{1,3}\.){3}[0-9]{1,3}|::|([a-f0-9]{1,4}:){3}'
    then '[redacted]' else left(label, 120) end;
$$;

create function public.gmag_log_reporter_security_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor record;
  details jsonb;
begin
  if tg_op = 'INSERT' and new.role <> 'admin' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.role is not distinct from new.role
      and old.is_active is not distinct from new.is_active
      and old.auth_user_id is not distinct from new.auth_user_id then
    return new;
  end if;
  select * into actor from public.gmag_audit_actor();
  if tg_op = 'DELETE' then
    insert into public.gmag_audit_logs
      (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
    values ('reporter.deleted', case when old.role = 'admin' then 'critical' else 'warn' end,
      actor.auth_id, actor.reporter_id, 'reporter', old.id::text,
      jsonb_build_object('username', public.gmag_audit_label(old.username), 'role', old.role,
        'had_auth_user', old.auth_user_id is not null));
    return old;
  end if;
  details := jsonb_build_object('username', public.gmag_audit_label(new.username), 'role', new.role);
  if tg_op = 'INSERT' then
    insert into public.gmag_audit_logs
      (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
    values ('reporter.admin_created', 'critical', actor.auth_id, actor.reporter_id, 'reporter', new.id::text,
      details || jsonb_build_object('is_active', new.is_active));
    return new;
  end if;
  if old.auth_user_id is distinct from new.auth_user_id then
    if old.auth_user_id is not null then
      insert into public.gmag_audit_logs
        (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
      values ('reporter.auth_user_changed', 'critical', actor.auth_id, actor.reporter_id, 'reporter', new.id::text,
        details || jsonb_build_object('unlinked', new.auth_user_id is null));
    else
      insert into public.gmag_audit_logs
        (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
      values ('reporter.auth_user_linked', case when new.role = 'admin' then 'critical' else 'info' end,
        actor.auth_id, actor.reporter_id, 'reporter', new.id::text, details);
    end if;
  end if;
  if old.role is distinct from new.role then
    insert into public.gmag_audit_logs
      (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
    values ('reporter.role_changed', 'critical', actor.auth_id, actor.reporter_id, 'reporter', new.id::text,
      jsonb_build_object('username', public.gmag_audit_label(new.username), 'old_role', old.role, 'new_role', new.role));
  end if;
  if old.is_active is distinct from new.is_active then
    insert into public.gmag_audit_logs
      (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
    values ('reporter.active_changed', 'warn', actor.auth_id, actor.reporter_id, 'reporter', new.id::text,
      jsonb_build_object('username', public.gmag_audit_label(new.username),
        'old_active', old.is_active, 'new_active', new.is_active));
  end if;
  return new;
end;
$$;

create trigger gmag_reporter_security_change after insert or update or delete on public.gmag_reporters
  for each row execute function public.gmag_log_reporter_security_change();

create function public.gmag_log_article_security_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor record;
begin
  select * into actor from public.gmag_audit_actor();
  if tg_op = 'DELETE' then
    insert into public.gmag_audit_logs
      (event_type, severity, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
    values (case when old.status = 'published' then 'article.published_deleted' else 'article.draft_deleted' end,
      case when old.status = 'published' then 'warn' else 'info' end,
      actor.auth_id, actor.reporter_id, 'article', old.id::text,
      jsonb_build_object('title', public.gmag_audit_label(old.title), 'status', old.status, 'reporter_id', old.reporter_id));
    return old;
  end if;
  insert into public.gmag_audit_logs
    (event_type, actor_auth_id, actor_reporter_id, target_type, target_id, meta)
  values ('article.status_changed', actor.auth_id, actor.reporter_id, 'article', new.id::text,
    jsonb_build_object('title', public.gmag_audit_label(new.title), 'old_status', old.status, 'new_status', new.status));
  return new;
end;
$$;

create trigger gmag_article_deleted after delete on public.gmag_articles
  for each row execute function public.gmag_log_article_security_change();
create trigger gmag_article_status_changed after update on public.gmag_articles
  for each row when (old.status is distinct from new.status)
  execute function public.gmag_log_article_security_change();

revoke all on function public.gmag_audit_actor(), public.gmag_audit_label(text),
  public.gmag_log_reporter_security_change(), public.gmag_log_article_security_change()
  from public, anon, authenticated, service_role;

create function public.gmag_security_summary(p_since timestamptz default now() - interval '24 hours')
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare
  auth_counts jsonb;
  counts jsonb;
  alerts jsonb;
  inventory jsonb;
begin
  with events as (
    select event_type, count(*) as total,
      count(*) filter (where severity = 'info') as info,
      count(*) filter (where severity = 'warn') as warn,
      count(*) filter (where severity = 'critical') as critical
    from public.gmag_audit_logs where created_at >= p_since group by event_type
  )
  select jsonb_build_object(
    'total', coalesce(sum(total), 0),
    'by_severity', jsonb_build_object('info', coalesce(sum(info), 0),
      'warn', coalesce(sum(warn), 0), 'critical', coalesce(sum(critical), 0)),
    'by_event', coalesce(jsonb_object_agg(event_type, total), '{}'::jsonb),
    'critical_by_event', coalesce(jsonb_object_agg(event_type, critical)
      filter (where critical > 0), '{}'::jsonb)
  ) into counts from events;

  select coalesce(jsonb_agg(a order by a.created_at desc, a.id desc), '[]'::jsonb) into alerts
  from (select id, created_at, event_type, severity, target_type, target_id, status_code, meta
        from public.gmag_audit_logs where created_at >= p_since and severity in ('warn', 'critical')
        order by created_at desc, id desc limit 20) as a;

  select jsonb_build_object(
    'total_reporters', count(*),
    'active_reporters', count(*) filter (where is_active),
    'active_admins', count(*) filter (where is_active and role = 'admin' and auth_user_id is not null)
  ) into inventory from public.gmag_reporters;
  select inventory || jsonb_build_object(
    'published_articles', count(*) filter (where status = 'published'),
    'draft_articles', count(*) filter (where status = 'draft'),
    'articles_created_since', count(*) filter (where created_at >= p_since),
    'articles_updated_since', count(*) filter (where updated_at >= p_since)
  ) into inventory from public.gmag_articles;

  -- Never match arbitrary payload text, actor display names or client-provided notes.
  begin
    if to_regclass('auth.audit_log_entries') is not null then
      with scoped as (
        select case payload ->> 'action'
          when 'login' then 'login_success'
          when 'user_modified' then 'password_or_profile_updated'
          when 'user_updated_password' then 'password_or_profile_updated'
          when 'user_recovery_requested' then 'recovery_requested'
          when 'token_revoked' then 'token_revoked'
          else 'other_events' end as event
        from auth.audit_log_entries
        where created_at >= p_since
          and coalesce(payload ->> 'actor_username', payload ->> 'email', payload #>> '{traits,email}')
            ~* '^[a-z0-9][a-z0-9_-]{2,31}@gmag\.local$'
      )
      select jsonb_build_object(
        'source_available', true, 'failed_login_supported', false,
        'login_success', count(*) filter (where event = 'login_success'),
        'password_or_profile_updated', count(*) filter (where event = 'password_or_profile_updated'),
        'recovery_requested', count(*) filter (where event = 'recovery_requested'),
        'token_revoked', count(*) filter (where event = 'token_revoked'),
        'other_events', count(*) filter (where event = 'other_events')
      ) into auth_counts from scoped;
    end if;
  exception when others then
    auth_counts := null;
  end;

  return jsonb_build_object('since', p_since, 'generated_at', now(), 'audit_counts', counts,
    'recent_alerts', alerts, 'inventory', inventory,
    'auth_events', coalesce(auth_counts, jsonb_build_object(
      'source_available', false, 'failed_login_supported', false, 'login_success', 0,
      'password_or_profile_updated', 0, 'recovery_requested', 0, 'token_revoked', 0, 'other_events', 0)));
end;
$$;

create function public.gmag_prune_audit_logs(p_keep_days integer default 180)
returns integer language plpgsql security definer set search_path = public as $$
declare
  removed integer;
begin
  if p_keep_days is null or p_keep_days < 30 then
    raise exception '감사 로그는 최소 30일간 보관해야 합니다.' using errcode = '22023';
  end if;
  delete from public.gmag_audit_logs where created_at < now() - make_interval(days => p_keep_days);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.gmag_security_summary(timestamptz), public.gmag_prune_audit_logs(integer)
  from public, anon, authenticated;
grant execute on function public.gmag_security_summary(timestamptz), public.gmag_prune_audit_logs(integer)
  to service_role;

commit;
