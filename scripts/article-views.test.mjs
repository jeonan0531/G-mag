import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(new URL("../g-mag/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");

const db = new PGlite();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const ids = {};
let publishedId;
let draftId;

async function asRole(role, id = "") {
  await db.exec(`reset role; set role ${role}; set request.jwt.claim.sub='${id}'`);
}

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    grant usage on schema auth to authenticated, service_role, anon;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/001_gmag_init.sql", import.meta.url), "utf8"));
  for (const [name, role, active] of [
    ["chief", "admin", true],
    ["writer", "reporter", true],
    ["other", "reporter", true],
    ["inactive", "reporter", false],
    ["outside", null, null],
  ]) {
    const id = crypto.randomUUID();
    ids[name] = id;
    await rows("insert into auth.users values ($1)", [id]);
    if (role) {
      await rows(
        "insert into gmag_reporters(id, auth_user_id, name, username, role, is_active) values ($1, $2, $3, $3, $4, $5)",
        [id, id, name, role, active]
      );
    }
  }
  await db.exec("alter default privileges in schema public grant all on tables to service_role, anon, authenticated");
  await db.exec(await readFile(new URL("../supabase/migrations/002_gmag_audit_logs.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/003_gmag_article_views.sql", import.meta.url), "utf8"));

  [{ id: publishedId }] = await rows(
    `insert into gmag_articles
       (reporter_id, title, status, category_id, tags, cover_image_url, content_html)
     values ($1, '발행 기사', 'published', 'life', array['생활'], 'https://example.org/cover.webp', '<p>본문</p>')
     returning id`,
    [ids.writer]
  );
  [{ id: draftId }] = await rows(
    `insert into gmag_articles
       (reporter_id, title, status, category_id, tags, cover_image_url, content_html)
     values ($1, '초안 기사', 'draft', 'life', array['생활'], 'https://example.org/cover.webp', '<p>초안</p>')
     returning id`,
    [ids.writer]
  );
});

after(() => db.close());

test("003 blocks direct writes from anon and authenticated roles", async () => {
  try {
    for (const [role, user] of [["anon"], ["authenticated", ids.writer], ["authenticated", ids.chief]]) {
      await asRole(role, user);
      for (const sql of [
        `select updated_at from gmag_article_views`,
        `insert into gmag_article_views(article_id, view_count) values (${publishedId}, 99)`,
        `update gmag_article_views set view_count = 99`,
        `delete from gmag_article_views`,
        `truncate gmag_article_views`,
      ]) {
        await assert.rejects(rows(sql), { code: "42501" });
      }
    }
  } finally {
    await db.exec("reset role");
  }
});

test("gmag_increment_article_view atomically increments published articles without touching gmag_articles.updated_at or audit logs", async () => {
  try {
    const [{ updated_at: beforeUpdatedAt }] = await rows(
      "select updated_at from gmag_articles where id = $1", [publishedId]
    );
    const [{ count: beforeAuditCount }] = await rows("select count(*)::int from gmag_audit_logs");

    await asRole("anon");
    assert.equal(Number((await rows("select gmag_increment_article_view($1) as c", [publishedId]))[0].c), 1);
    await asRole("authenticated", ids.chief);
    assert.equal(Number((await rows("select gmag_increment_article_view($1) as c", [publishedId]))[0].c), 2);
    await asRole("anon");
    assert.equal(Number((await rows("select gmag_increment_article_view($1) as c", [publishedId]))[0].c), 3);

    // Draft, missing, negative, zero, and null IDs must return null and not write rows.
    for (const invalid of [draftId, 999999, 0, -5, null]) {
      assert.equal((await rows("select gmag_increment_article_view($1) as c", [invalid]))[0].c, null);
    }

    await db.exec("reset role");
    const [{ updated_at: afterUpdatedAt }] = await rows(
      "select updated_at from gmag_articles where id = $1", [publishedId]
    );
    const [{ count: afterAuditCount }] = await rows("select count(*)::int from gmag_audit_logs");
    assert.equal(afterUpdatedAt.toISOString(), beforeUpdatedAt.toISOString());
    assert.equal(afterAuditCount, beforeAuditCount);

    const viewRows = await rows("select article_id, view_count::int as view_count from gmag_article_views order by article_id");
    assert.deepEqual(viewRows, [{ article_id: publishedId, view_count: 3 }]);
  } finally {
    await db.exec("reset role");
  }
});

test("RLS exposes published views publicly, hides unpublished views except to author and admin, and blocks draft increments", async () => {
  try {
    await asRole("anon");
    assert.deepEqual(
      await rows("select article_id, view_count::int as view_count from gmag_article_views"),
      [{ article_id: publishedId, view_count: 3 }]
    );

    // Unpublish the previously viewed article: count is preserved in DB,
    // no longer incrementable, hidden from anon/other/inactive/outside, visible to author & admin.
    await db.exec("reset role");
    await rows("update gmag_articles set status = 'draft' where id = $1", [publishedId]);

    await asRole("anon");
    assert.equal((await rows("select gmag_increment_article_view($1) as c", [publishedId]))[0].c, null);
    assert.deepEqual(await rows("select article_id from gmag_article_views"), []);

    for (const user of [ids.other, ids.inactive, ids.outside]) {
      await asRole("authenticated", user);
      assert.deepEqual(await rows("select article_id from gmag_article_views"), []);
    }

    for (const user of [ids.writer, ids.chief]) {
      await asRole("authenticated", user);
      assert.deepEqual(
        await rows("select article_id, view_count::int as view_count from gmag_article_views"),
        [{ article_id: publishedId, view_count: 3 }]
      );
    }

    // Deleting the article cascades and cleans up its view row.
    await db.exec("reset role");
    await rows("delete from gmag_articles where id = $1", [publishedId]);
    assert.deepEqual(await rows("select * from gmag_article_views where article_id = $1", [publishedId]), []);
  } finally {
    await db.exec("reset role");
  }
});
