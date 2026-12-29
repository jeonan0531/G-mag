import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(new URL("../g-mag/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const rows = async sql => (await db.query(sql)).rows;
const migrate = async file => db.exec(await readFile(new URL("../supabase/migrations/" + file, import.meta.url), "utf8"));

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    grant usage on schema auth to authenticated, service_role, anon;
  `);
  await migrate("001_gmag_init.sql");
  await db.exec(`
    insert into gmag_reporters (username, name, role, is_active) values
      ('chief', '운영', 'admin', true),
      ('draftonly', '초안', 'admin', true),
      ('testuser', '테스트', 'reporter', false),
      ('editor', '편집장', 'admin', true),
      ('newcomer', '신입', 'reporter', true),
      ('alumni', '이전 기수', 'reporter', false);
    insert into gmag_articles (reporter_id) select id from gmag_reporters where username = 'draftonly';
    insert into gmag_articles (reporter_id, title, status, category_id, tags, cover_image_url, content_html)
      select id, '기사', 'published', 'life', array['생활'], 'https://example.org/cover.webp', '<p>본문</p>'
      from gmag_reporters where username in ('editor', 'alumni');
  `);
  await migrate("004_gmag_public_reporters_visibility.sql");
});

after(() => db.close());

test("anon sees new reporters and published authors, excluding unpublished admins and inactive test accounts", async () => {
  await db.exec("set role anon");
  try {
    const profiles = await rows("select * from gmag_public_reporters order by username");
    assert.deepEqual(profiles.map(p => p.username), ["alumni", "editor", "newcomer"]);
    assert.deepEqual(Object.keys(profiles[0]), ["id", "username", "name", "cohorts", "bio", "avatar_url", "links"]);
    const bylines = await rows(`
      select p.username from gmag_articles a left join gmag_public_reporters p on p.id = a.reporter_id
      order by p.username
    `);
    assert.deepEqual(bylines, [{ username: "alumni" }, { username: "editor" }]);
    await assert.rejects(rows("select * from gmag_reporters"), { code: "42501" });
  } finally {
    await db.exec("reset role");
  }
});

test("004 retains the owner-access security barrier and select-only grants", async () => {
  const [{ reloptions }] = await rows("select reloptions from pg_class where oid = 'public.gmag_public_reporters'::regclass");
  assert.ok(reloptions.includes("security_barrier=true"));
  assert.ok(!reloptions.includes("security_invoker=true"));
  const grants = await rows(`
    select grantee, privilege_type from information_schema.table_privileges
    where table_schema = 'public' and table_name = 'gmag_public_reporters'
      and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
    order by grantee
  `);
  assert.deepEqual(grants, ["anon", "authenticated", "service_role"].map(grantee => ({ grantee, privilege_type: "SELECT" })));
});
