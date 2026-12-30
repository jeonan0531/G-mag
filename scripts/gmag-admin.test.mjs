import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHandler } from "../supabase/functions/gmag-admin/handler.ts";

const require = createRequire(new URL("../g-mag/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const users = new Map();
const ids = {};
let rejectWrite = false;
const auth = {
  getUser(jwt) {
    return { data: { user: users.get(jwt) }, error: !users.has(jwt) };
  },
  admin: {
    async createUser({ email, password, email_confirm }) {
      assert.equal(email_confirm, true);
      const id = crypto.randomUUID();
      await rows("insert into auth.users values ($1)", [id]);
      const user = { id, email, password };
      users.set(id, user);
      return { data: { user } };
    },
    async deleteUser(id) {
      await rows("delete from auth.users where id=$1", [id]);
      users.delete(id);
      return {};
    },
    getUserById(id) { return auth.getUser(id); },
    updateUserById(id, { password }) {
      users.get(id).password = password;
      return {};
    },
  },
};

// Each simulated REST request commits independently. Hooks force specific races.
function from(table, hooks = {}) {
  if (table === "gmag_audit_logs") {
    return {
      async insert(entry) {
        const names = Object.keys(entry);
        const params = names.map((_, index) => "$" + (index + 1));
        await rows("insert into gmag_audit_logs (" + names + ") values (" + params + ")", Object.values(entry));
        return { error: null };
      },
    };
  }
  assert.ok(["gmag_reporters", "gmag_articles"].includes(table));
  let operation = "select * from gmag_reporters";
  const filters = [];
  const args = [];
  let head = false;
  const bind = value => "$" + args.push(value);
  return {
    select(fields, options) {
      head = options?.head;
      if (head) {
        assert.equal(fields, "id");
        assert.equal(options.count, "exact");
      }
      return this;
    },
    eq(key, value) { filters.push(key + "=" + bind(value)); return this; },
    is(key, value) { assert.equal(value, null); filters.push(key + " is null"); return this; },
    not(key, operator, value) {
      assert.equal(operator, "is");
      assert.equal(value, null);
      filters.push(key + " is not null");
      return this;
    },
    then(resolve, reject) {
      assert.ok(head);
      return this.count().then(resolve, reject);
    },
    async count() {
      await hooks.beforeCount?.();
      const [{ count }] = await rows("select count(*)::int from " + table + " where " + filters.join(" and "), args);
      await hooks.afterCount?.();
      return { count: hooks.missingCount ? null : count };
    },
    insert(data) {
      operation = "insert into gmag_reporters (" + Object.keys(data) + ") values (" + Object.values(data).map(bind) + ")";
      return this;
    },
    update(data) {
      operation = "update gmag_reporters set " + Object.entries(data).map(([key, value]) => key + "=" + bind(value));
      return this;
    },
    delete() {
      assert.equal(table, "gmag_reporters");
      operation = "delete from gmag_reporters";
      return this;
    },
    async maybeSingle() {
      const write = !operation.startsWith("select");
      if (rejectWrite && write) return { error: new Error("simulated DB failure") };
      const where = filters.length ? " where " + filters.join(" and ") : "";
      let data;
      try {
        data = await rows(operation + where + (write ? " returning *" : ""), args);
      } catch (error) {
        return { error };
      }
      if (write) await hooks.afterWrite?.(data[0]);
      else await hooks.afterRead?.(data[0]);
      assert.ok(data.length <= 1);
      return { data: data[0] };
    },
    single() { return this.maybeSingle(); },
  };
}
const handler = createHandler({ auth, from }, "https://extra.example");
const latestAudit = async (event) => (await rows(
  "select * from gmag_audit_logs where event_type=$1 order by id desc limit 1", [event]))[0];

async function post(input, status, jwt = ids.chief, handle = handler) {
  const response = await handle(new Request("https://local/", {
    method: "POST", body: JSON.stringify(input), headers: jwt ? { authorization: "Bearer " + jwt } : {},
  }));
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(response.status, status, body.error);
  if (status !== 200) assert.deepEqual(Object.keys(body), ["error"]);
  return body;
}
before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select current_setting('request.jwt.claim.sub',true)::uuid
    $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    grant usage on schema auth to authenticated,service_role,anon;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/001_gmag_init.sql", import.meta.url), "utf8"));
  for (const name of ["chief", "writer", "inactive", "outside", "legacy"]) {
    const { data: { user } } = await auth.admin.createUser({ email: name + "@gmag.local", email_confirm: true });
    ids[name] = user.id;
    if (name !== "outside") await rows(
      "insert into gmag_reporters(id,auth_user_id,name,username,role,is_active) values ($1,$2,$3,$3,$4,$5)",
      [user.id, name === "legacy" ? null : user.id, name,
        ["chief", "inactive"].includes(name) ? "admin" : "reporter", name !== "inactive"]);
  }
  // Match an existing 001 installation with reporters already present and default service grants.
  await db.exec("alter default privileges in schema public grant all on tables to service_role");
  await db.exec(await readFile(new URL("../supabase/migrations/002_gmag_audit_logs.sql", import.meta.url), "utf8"));
});
after(() => db.close());

async function asRole(role, id = "") {
  await db.exec("reset role; set role " + role + "; set request.jwt.claim.sub='" + id + "'");
}

test("002 restricts audit reads to admins, direct writes and RPCs to service_role", async () => {
  try {
    await asRole("service_role");
    await rows("insert into gmag_audit_logs(event_type) values ('test.access')");
    assert.equal((await rows("select * from gmag_audit_logs")).length, 1);
    for (const sql of ["update gmag_audit_logs set severity='warn'", "delete from gmag_audit_logs",
      "truncate gmag_audit_logs"]) {
      await assert.rejects(rows(sql), { code: "42501" });
    }
    for (const [role, user] of [["anon"], ["authenticated", ids.writer], ["authenticated", ids.chief]]) {
      await asRole(role, user);
      const read = rows("select event_type from gmag_audit_logs");
      if (role === "anon") await assert.rejects(read, { code: "42501" });
      else assert.equal((await read).length, user === ids.chief ? 1 : 0);
      for (const sql of [
        "insert into gmag_audit_logs(event_type) values ('forged')",
        "delete from gmag_audit_logs", "update gmag_audit_logs set severity='info'",
        "select gmag_security_summary()", "select gmag_prune_audit_logs()",
      ]) await assert.rejects(rows(sql), { code: "42501" });
    }
  } finally {
    await asRole("postgres");
    await rows("delete from gmag_audit_logs where event_type='test.access'");
  }
});

test("002 audits admin inserts, deletions, account linking, replacement and unlinking", async () => {
  try {
    await asRole("service_role");
    await rows("insert into gmag_reporters(username,name,role) values ('extra','추가','admin'),('member','일반','reporter')");
    await rows("update gmag_reporters set auth_user_id=$1 where username='extra'", [ids.outside]);
    await rows("update gmag_reporters set auth_user_id=$1 where username='extra'", [ids.legacy]);
    await rows("update gmag_reporters set auth_user_id=null where username='extra'");
    await rows("update gmag_reporters set auth_user_id=$1 where username='member'", [ids.outside]);
    await rows("delete from gmag_reporters where username='member'");
    await rows("delete from gmag_reporters where username='extra'");
    const events = await rows("select event_type,severity,meta from gmag_audit_logs order by id");
    const admin = { username: "extra", role: "admin" };
    const reporter = { username: "member", role: "reporter" };
    assert.deepEqual(events.map(e => [e.event_type, e.severity, e.meta]), [
      ["reporter.admin_created", "critical", { ...admin, is_active: true }],
      ["reporter.auth_user_linked", "critical", admin],
      ["reporter.auth_user_changed", "critical", { ...admin, unlinked: false }],
      ["reporter.auth_user_changed", "critical", { ...admin, unlinked: true }],
      ["reporter.auth_user_linked", "info", reporter],
      ["reporter.deleted", "warn", { ...reporter, had_auth_user: true }],
      ["reporter.deleted", "critical", { ...admin, had_auth_user: false }],
    ]);
    const [{ counts }] = await rows("select gmag_security_summary()->'audit_counts' as counts");
    assert.equal(counts.by_event["reporter.deleted"], 2);
    assert.deepEqual(counts.critical_by_event, {
      "reporter.admin_created": 1, "reporter.auth_user_changed": 2,
      "reporter.auth_user_linked": 1, "reporter.deleted": 1,
    });
  } finally {
    await asRole("postgres");
    await rows("delete from gmag_reporters where username in ('extra','member')");
    await rows("delete from gmag_audit_logs");
  }
});

test("002 audits direct permission and article changes even without a valid auth claim", async () => {
  try {
    await asRole("authenticated", ids.chief);
    await rows("update gmag_reporters set role='admin',is_active=false where id=$1", [ids.writer]);
    await asRole("service_role");
    await rows("update gmag_reporters set role='reporter',is_active=true where id=$1", [ids.writer]);
    await rows("update gmag_reporters set role=role where id=$1", [ids.writer]);
    await rows(`insert into gmag_articles(id,reporter_id,title,category_id,cover_image_url,content_html,tags)
      values (900,$1,repeat('가',150),'life','cover','본문','{test}')`, [ids.writer]);
    await rows("update gmag_articles set status='published' where id=900");
    await rows("delete from gmag_articles where id=900");
    const events = await rows("select * from gmag_audit_logs order by id");
    assert.deepEqual(events.map(e => e.event_type), [
      "reporter.role_changed", "reporter.active_changed", "reporter.role_changed", "reporter.active_changed",
      "article.status_changed", "article.published_deleted",
    ]);
    assert.deepEqual(events.map(e => e.severity), ["critical", "warn", "critical", "warn", "info", "warn"]);
    assert.equal(events[0].actor_auth_id, ids.chief);
    assert.equal(events[0].actor_reporter_id, ids.chief);
    assert.equal(events[0].target_id, ids.writer);
    assert.equal(events[2].actor_auth_id, null);
    assert.deepEqual(events[0].meta, { username: "writer", old_role: "reporter", new_role: "admin" });
    assert.deepEqual(events[1].meta, { username: "writer", old_active: true, new_active: false });
    assert.equal(events[4].meta.new_status, "published");
    assert.deepEqual(events[5].meta, { title: "가".repeat(120), reporter_id: ids.writer, status: "published" });
    await rows("insert into gmag_articles(id,reporter_id,title) values (901,$1,'서버 192.0.2.1')", [ids.writer]);
    await rows("delete from gmag_articles where id=901");
    const draft = await latestAudit("article.draft_deleted");
    assert.equal(draft.severity, "info");
    assert.equal(draft.meta.title, "[redacted]");
  } finally {
    await asRole("postgres");
    await rows("delete from gmag_audit_logs");
  }
});

test("002 scopes Auth counts to exact local accounts and tolerates absent or incompatible sources", async () => {
  const summary = async () => (await rows("select gmag_security_summary() as result"))[0].result;
  try {
    await asRole("service_role");
    const unavailable = (await summary()).auth_events;
    assert.equal(unavailable.source_available, false);
    assert.equal(unavailable.failed_login_supported, false);
    assert.ok(!("login_failed" in unavailable));
    await rows(`insert into gmag_audit_logs(event_type,severity)
      select 'event.' || n, 'warn' from generate_series(1,21) n`);
    await rows(`insert into gmag_audit_logs(event_type,severity,created_at)
      values ('expired','critical',now()-interval '25 hours'), ('new','info',now())`);
    await asRole("postgres");
    await db.exec("create table auth.audit_log_entries(created_at timestamptz default now(), payload jsonb)");
    for (const [actor, action] of [
      ["chief@gmag.local", "login"], ["writer@GMAG.LOCAL", "user_modified"],
      ["writer@gmag.local", "user_recovery_requested"],
      ["chief@gmag.local", "user_updated_password"], ["writer@gmag.local", "token_revoked"],
      ["writer@gmag.local", "logout"], ["other@example.com", "login"],
      ["chief@gmag.local.invalid", "login"], ["x@other@gmag.local", "login"],
    ]) {
      await rows("insert into auth.audit_log_entries(payload) values ($1)", [
        { actor_username: actor, action, traits: { note: "chief@gmag.local" } },
      ]);
    }
    await rows("insert into auth.audit_log_entries values (now() - interval '2 days', $1)",
      [{ actor_username: "chief@gmag.local", action: "login" }]);
    await asRole("service_role");
    const result = await summary();
    assert.deepEqual(result.auth_events, {
      source_available: true, failed_login_supported: false, login_success: 1,
      password_or_profile_updated: 2, token_revoked: 1, recovery_requested: 1, other_events: 1,
    });
    assert.doesNotMatch(JSON.stringify(result), /@/);
    assert.equal(result.inventory.active_admins, 1);
    assert.equal(result.inventory.total_reporters, 4);
    assert.equal(result.audit_counts.by_event.expired, undefined);
    assert.equal(result.audit_counts.by_event.new, 1);
    assert.deepEqual(result.audit_counts.critical_by_event, {});
    assert.deepEqual(result.audit_counts.by_severity, { info: 1, warn: 21, critical: 0 });
    assert.equal(result.audit_counts.total, 22);
    assert.equal(result.recent_alerts.length, 20);
    assert.equal(result.recent_alerts[0].event_type, "event.21");
    await asRole("postgres");
    await rows("alter table auth.audit_log_entries rename column payload to obsolete");
    await asRole("service_role");
    assert.equal((await summary()).auth_events.source_available, false);
  } finally {
    await asRole("postgres");
    await rows("drop table if exists auth.audit_log_entries");
    await rows("delete from gmag_audit_logs");
  }
});

test("002 prune enforces 30 days and only removes expired entries", async () => {
  try {
    await asRole("service_role");
    await rows("insert into gmag_audit_logs(event_type,created_at) values ('old',now()-interval '181 days')");
    await assert.rejects(rows("select gmag_prune_audit_logs(29)"), { code: "22023" });
    assert.deepEqual(await rows("select gmag_prune_audit_logs() as n"), [{ n: 1 }]);
    assert.deepEqual(await rows("select gmag_prune_audit_logs(30) as n"), [{ n: 0 }]);
  } finally {
    await asRole("postgres");
  }
});

test("preflight uses exact origins and rejects lookalikes", async () => {
  for (const origin of ["https://g-mag.netlify.app", "http://localhost:3000", "https://extra.example"]) {
    const result = await handler(new Request("https://local/", { method: "OPTIONS", headers: { origin } }));
    assert.equal(result.status, 204);
    assert.equal(result.headers.get("access-control-allow-origin"), origin);
  }
  const denied = await handler(new Request("https://local/", {
    method: "POST", headers: { origin: "https://g-mag.netlify.app.attacker.example" },
  }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("access-control-allow-origin"), false);
  const entry = await latestAudit("admin.origin_blocked");
  assert.equal(entry.status_code, 403);
  assert.deepEqual(entry.meta, { origin_host: "g-mag.netlify.app.attacker.example" });
  const host = "abc.".repeat(62) + "local";
  for (const name of [host, host + "x"]) {
    await handler(new Request("https://local/", { headers: { origin: "https://" + name } }));
    const blocked = await latestAudit("admin.origin_blocked");
    assert.equal(blocked.meta.origin_host, name.length === 253 ? name : null);
  }
  for (const origin of ["https://192.0.2.1", "http://[::1]", "https://name:secret@example.org/?token=secret"]) {
    await handler(new Request("https://local/", { headers: { origin } }));
    assert.doesNotMatch(JSON.stringify((await latestAudit("admin.origin_blocked")).meta), /192\.0|::1|secret/);
  }
});

test("missing/invalid JWT, ordinary reporter, inactive admin, other app and temporary password", async () => {
  for (const jwt of ["", "invalid"]) await post({}, 401, jwt);
  const denied = await rows(`select event_type,severity,status_code,meta from gmag_audit_logs
    where event_type in ('admin.auth_missing','admin.auth_failed') order by id`);
  assert.deepEqual(denied, [
    { event_type: "admin.auth_missing", severity: "info", status_code: 401, meta: { stage: "read_authorization" } },
    { event_type: "admin.auth_failed", severity: "warn", status_code: 401, meta: { stage: "verify_user" } },
  ]);
  for (const jwt of [ids.writer, ids.inactive, ids.outside]) await post({}, 403, jwt);
  const forbidden = await latestAudit("admin.forbidden");
  assert.equal(forbidden.actor_auth_id, ids.outside);
  assert.equal(forbidden.severity, "critical");
  assert.deepEqual(forbidden.meta, { reason: "not_active_admin" });
  await rows("update gmag_reporters set must_change_password=true where id=$1", [ids.chief]);
  await post({}, 403);
  await rows("update gmag_reporters set must_change_password=false where id=$1", [ids.chief]);
  const blocked = await latestAudit("admin.forbidden");
  assert.equal(blocked.actor_reporter_id, ids.chief);
  assert.equal(blocked.severity, "warn");
  assert.deepEqual(blocked.meta, { reason: "must_change_password" });
  const [{ counts }] = await rows("select gmag_security_summary()->'audit_counts' as counts");
  assert.equal(counts.by_event["admin.forbidden"], 4);
  assert.equal(counts.critical_by_event["admin.forbidden"], 3);
});

test("failed audit writes do not interrupt valid requests or expose SDK errors", async t => {
  const log = t.mock.method(console, "error", () => {});
  for (const throws of [true, false]) {
    const handle = createHandler({ auth, from: table => table !== "gmag_audit_logs" ? from(table) : {
      async insert() {
        const error = new Error("secret");
        if (throws) throw error;
        return { error };
      },
    } });
    await post({ action: "update_reporter", reporterId: ids.chief, name: "chief" }, 200, ids.chief, handle);
  }
  assert.equal(log.mock.callCount(), 2);
  for (const call of log.mock.calls) {
    assert.deepEqual(call.arguments, ["gmag-admin", { stage: "write_audit_log" }]);
  }
});

test("other-app identities are refused before reporter lookup and never identified in the audit", async () => {
  const foreign = { id: crypto.randomUUID(), email: "other@example.com" };
  const tables = [];
  const handle = createHandler({
    auth: { getUser: () => ({ data: { user: foreign } }) },
    from(table) { tables.push(table); return from(table); },
  });
  await post({}, 403, "foreign", handle);
  assert.deepEqual(tables, ["gmag_audit_logs"]);
  const entry = await latestAudit("admin.forbidden");
  assert.equal(entry.actor_auth_id, null);
  assert.ok(!JSON.stringify(entry).includes(foreign.email));
});

const create = { action: "create_reporter", name: "신입", username: " Rookie ", cohorts: ["5기"] };
const link = { action: "link_legacy_reporter", username: "alumni" };
test("creating an admin records a handler warning and a critical database event", async () => {
  const { reporter } = await post({ ...create, username: "newadmin", role: "admin" }, 200);
  try {
    const entry = await latestAudit("admin.create_reporter");
    assert.equal(entry.severity, "warn");
    assert.equal(entry.target_id, reporter.id);
    const trigger = await latestAudit("reporter.admin_created");
    assert.equal(trigger.severity, "critical");
    assert.equal(trigger.target_id, reporter.id);
  } finally {
    await rows("delete from gmag_reporters where id=$1", [reporter.id]);
    await auth.admin.deleteUser(reporter.auth_user_id);
  }
});

test("create/link rollback and duplicate detection", async () => {
  const count = users.size;
  await post({ ...create, username: "chief" }, 409);
  await post({ ...create, username: "a@b" }, 400);
  await post({ ...create, role: "owner" }, 400);
  await post({ ...link, reporterId: ids.writer }, 409);
  rejectWrite = true;
  try {
    for (const input of [create, { ...link, reporterId: ids.legacy }]) {
      await post(input, 409);
      assert.equal(users.size, count);
    }
  } finally { rejectWrite = false; }
});

test("create, legacy connection and reset issue fresh credentials, prevent self and unrelated auth reset", async () => {
  const reset = { action: "reset_password", reporterId: ids.legacy };
  await post(reset, 409);
  await post({ ...reset, reporterId: ids.chief }, 409);
  const original = users.get(ids.writer).email;
  users.get(ids.writer).email = "someone@example.org";
  await post({ ...reset, reporterId: ids.writer }, 409);
  users.get(ids.writer).email = original;
  for (const input of [create, { ...link, reporterId: ids.legacy }, reset]) {
    const result = await post(input, 200);
    const { reporter, temporaryPassword } = result;
    const user = users.get(reporter.auth_user_id);
    assert.equal(user.email, (input === create ? "rookie" : "alumni") + "@gmag.local");
    assert.equal(user.password, temporaryPassword);
    assert.match(temporaryPassword, /^[a-zA-Z0-9!@]{16}$/);
    assert.equal(reporter.must_change_password, true);
    assert.equal(reporter.is_active, true);
    const entry = await latestAudit("admin." + input.action);
    assert.equal(entry.actor_auth_id, ids.chief);
    assert.equal(entry.actor_reporter_id, ids.chief);
    assert.equal(entry.target_id, reporter.id);
    assert.equal(entry.severity, input === reset ? "warn" : "info");
    assert.ok(!JSON.stringify(entry).includes(temporaryPassword));
    assert.deepEqual(entry.meta, input === create ? { username: "rookie", role: "reporter" }
      : input === reset ? { username: "alumni" } : { username: "alumni", previous_username: "legacy" });
    if (input.action === link.action) {
      assert.equal(result.previousUsername, "legacy");
      await rows("update gmag_reporters set must_change_password=false where id=$1", [ids.legacy]);
    }
  }
});

const remove = reporterId => ({ action: "delete_reporter", reporterId });
const reporterById = async id => (await rows("select * from gmag_reporters where id=$1", [id]))[0];

test("deleting a linked reporter without articles removes the profile before Auth and audits both", async () => {
  const { reporter } = await post({ ...create, username: "unused" }, 200);
  const { id, auth_user_id } = reporter;
  const result = await post(remove(id), 200);
  assert.equal(result.reporter.id, id);
  assert.equal(result.reporter.auth_user_id, auth_user_id);
  assert.equal(await reporterById(id), undefined);
  assert.equal(users.has(auth_user_id), false);
  assert.deepEqual(await rows("select id from auth.users where id=$1", [auth_user_id]), []);
  const entry = await latestAudit("admin.delete_reporter");
  assert.equal(entry.target_id, id);
  assert.equal(entry.actor_reporter_id, ids.chief);
  assert.equal(entry.status_code, 200);
  assert.equal(entry.severity, "warn");
  assert.deepEqual(entry.meta, { username: "unused", had_auth_user: true, auth_deleted: true });
  const trigger = await latestAudit("reporter.deleted");
  assert.equal(trigger.target_id, id);
  assert.equal(trigger.meta.had_auth_user, true);
});

test("deleting an unlinked reporter without articles leaves Auth untouched", async t => {
  const [{ id }] = await rows("insert into gmag_reporters(username,name) values ('unlinked','미연결') returning id");
  const lookup = t.mock.method(auth.admin, "getUserById");
  const deletion = t.mock.method(auth.admin, "deleteUser");
  const { reporter } = await post(remove(id), 200);
  assert.equal(reporter.id, id);
  assert.equal(await reporterById(id), undefined);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(deletion.mock.callCount(), 0);
  assert.deepEqual((await latestAudit("admin.delete_reporter")).meta,
    { username: "unlinked", had_auth_user: false, auth_deleted: false });
});

async function refusedDeletion(id, message, handle = handler, status = 409) {
  const before = await reporterById(id);
  const result = await post(remove(id), status, ids.chief, handle);
  assert.equal(result.error, message);
  assert.deepEqual(await reporterById(id), before);
  assert.ok(users.has(before.auth_user_id));
}

test("deletion rejects the caller and other admins, including inactive admins", async () => {
  await refusedDeletion(ids.chief, "본인 계정은 삭제할 수 없습니다.");
  await refusedDeletion(ids.inactive, "운영진 계정은 먼저 역할을 기자로 변경한 뒤 삭제해 주세요.");
});

const articleConflict = "작성한 기사가 있는 기자는 삭제할 수 없습니다.";
const addArticle = status => rows(`insert into gmag_articles
  (id,reporter_id,status,title,category_id,cover_image_url,content_html,tags)
  values (902,$1,$2,'기사','life','cover','본문','{test}')`, [ids.writer, status]);
const withHooks = hooks => createHandler({ auth, from: table => from(table, hooks) });

for (const status of ["published", "draft"]) {
  test("a " + status + " article blocks deletion before Auth lookup", async t => {
    const lookup = t.mock.method(auth.admin, "getUserById");
    await addArticle(status);
    t.after(() => rows("delete from gmag_articles where id=902"));
    await refusedDeletion(ids.writer, articleConflict);
    assert.equal(lookup.mock.callCount(), 0);
  });
}

test("deletion fails closed when the article count is unknown", async () => {
  await refusedDeletion(ids.writer, articleConflict, withHooks({ missingCount: true }));
});

test("an article inserted after counting blocks deletion via the foreign key and preserves Auth", async t => {
  t.after(() => rows("delete from gmag_articles where id=902"));
  await refusedDeletion(ids.writer, articleConflict, withHooks({ afterCount: () => addArticle("draft") }));
  assert.deepEqual(await rows("select reporter_id from gmag_articles where id=902"), [{ reporter_id: ids.writer }]);
});

test("promotion after counting prevents deletion and preserves Auth", async t => {
  t.after(() => rows("update gmag_reporters set role='reporter' where id=$1", [ids.writer]));
  const handle = withHooks({
    afterCount: () => rows("update gmag_reporters set role='admin' where id=$1", [ids.writer]),
  });
  const result = await post(remove(ids.writer), 409, ids.chief, handle);
  assert.equal(result.error, "기자 정보가 변경되었습니다. 목록을 새로고침해 주세요.");
  assert.equal((await reporterById(ids.writer)).role, "admin");
  assert.ok(users.has(ids.writer));
});

test("an Auth link changed after lookup prevents deletion of either account", async t => {
  t.after(() => rows("update gmag_reporters set auth_user_id=id where id=$1", [ids.writer]));
  const handle = withHooks({
    afterCount: () => rows("update gmag_reporters set auth_user_id=$1 where id=$2", [ids.outside, ids.writer]),
  });
  const result = await post(remove(ids.writer), 409, ids.chief, handle);
  assert.equal(result.error, "기자 정보가 변경되었습니다. 목록을 새로고침해 주세요.");
  assert.equal((await reporterById(ids.writer)).auth_user_id, ids.outside);
  assert.ok(users.has(ids.writer));
  assert.ok(users.has(ids.outside));
});

test("deletion refuses unrelated Auth identities, even another local username", async t => {
  const user = users.get(ids.writer);
  const original = user.email;
  t.after(() => { user.email = original; });
  for (const email of ["writer@example.org", "another@gmag.local"]) {
    user.email = email;
    await refusedDeletion(ids.writer, "기자 아이디와 로그인 계정이 일치하지 않습니다.");
  }
});

test("deletion stops on Auth lookup server and network errors", async t => {
  const lookup = t.mock.method(auth.admin, "getUserById", () => ({ data: { user: null }, error: { status: 503 } }));
  await refusedDeletion(ids.writer, "로그인 계정을 확인하지 못했습니다.", handler, 502);
  lookup.mock.mockImplementation(async () => { throw new Error("network"); });
  await refusedDeletion(ids.writer, "로그인 계정을 확인하지 못했습니다.", handler, 502);
});

test("a confirmed missing Auth account permits profile deletion without a second Auth operation", async t => {
  const { reporter } = await post({ ...create, username: "missing" }, 200);
  t.mock.method(auth.admin, "getUserById", () => ({
    data: { user: null }, error: { code: "user_not_found", status: 404 },
  }));
  const deletion = t.mock.method(auth.admin, "deleteUser");
  await post(remove(reporter.id), 200);
  assert.equal(await reporterById(reporter.id), undefined);
  assert.equal(deletion.mock.callCount(), 0);
  assert.deepEqual((await latestAudit("admin.delete_reporter")).meta,
    { username: "missing", had_auth_user: true, auth_deleted: false });
});

for (const throws of [false, true]) {
  test("Auth deletion failure after profile deletion is reported and audited (throws=" + throws + ")", async t => {
    const username = throws ? "exception" : "partial";
    const { reporter } = await post({ ...create, username }, 200);
    t.mock.method(console, "error", () => {});
    t.mock.method(auth.admin, "deleteUser", async () => {
      const error = new Error("private SDK error");
      if (throws) throw error;
      return { error };
    });
    const result = await post(remove(reporter.id), 500);
    assert.equal(result.error,
      "기자 정보는 삭제되었지만 로그인 계정 정리에 실패했습니다. Supabase Auth에서 해당 아이디를 확인해 주세요.");
    assert.equal(await reporterById(reporter.id), undefined);
    assert.ok(users.has(reporter.auth_user_id));
    const entry = await latestAudit("admin.delete_reporter");
    assert.equal(entry.target_id, reporter.id);
    assert.equal(entry.status_code, 500);
    assert.equal(entry.severity, "warn");
    assert.deepEqual(entry.meta, { username, had_auth_user: true, auth_deleted: false });
    assert.equal((await latestAudit("reporter.deleted")).target_id, reporter.id);
  });
}

test("REST update disallows self-lockout and ignores private and omitted columns", async () => {
  const self = { action: "update_reporter", reporterId: ids.chief };
  for (const change of [{ role: "reporter" }, { is_active: false }]) {
    assert.match((await post({ ...self, ...change }, 409)).error, /본인/);
  }
  const other = { ...self, reporterId: ids.writer };
  const { reporter } = await post({ ...other, name: "기자", role: "admin", cohorts: ["4기","5기"], username: "oops" }, 200);
  assert.deepEqual(reporter.cohorts, ["4기","5기"]);
  assert.equal(reporter.username, "writer");
  assert.equal(reporter.role, "admin");
  const audit = await latestAudit("admin.update_reporter");
  assert.equal(audit.severity, "warn");
  assert.deepEqual(audit.meta, { username: "writer", changed_fields: ["name", "cohorts", "role"] });
  for (const change of [{ role: "reporter" }, { is_active: false }]) {
    assert.match((await post({ ...self, ...change }, 409)).error, /본인/);
  }
  await post({ ...other, role: "reporter", is_active: false }, 200);
  await post({ ...self, is_active: false }, 403, ids.writer);
  const result = await post({ ...other, is_active: true }, 200);
  assert.equal(result.reporter.role, "reporter");
  assert.deepEqual(result.reporter.cohorts, ["4기", "5기"]);
});

test("cannot remove the last linked admin if the caller lost access after authorization", async () => {
  const handle = createHandler({ auth, from: table => from(table, {
    beforeCount: () => rows("update gmag_reporters set is_active=false where id=$1", [ids.chief]),
  }) });
  await rows("update gmag_reporters set role='admin' where id=$1", [ids.writer]);
  try {
    for (const change of [{ role: "reporter" }, { is_active: false }]) {
      await rows("update gmag_reporters set is_active=true where id=$1", [ids.chief]);
      const response = await post({ action: "update_reporter", reporterId: ids.writer, ...change }, 409, ids.chief, handle);
      assert.match(response.error, /마지막/);
      assert.deepEqual(await rows("select id from gmag_reporters where is_active and role='admin'"), [{ id: ids.writer }]);
    }
  } finally {
    await rows("update gmag_reporters set is_active=true where id=$1", [ids.chief]);
    await rows("update gmag_reporters set role='reporter' where id=$1", [ids.writer]);
  }
});

function waitForBoth() {
  let arrivals = 0;
  const { promise, resolve } = Promise.withResolvers();
  return () => {
    if (++arrivals === 2) resolve();
    return promise;
  };
}

test("simultaneous REST demotion and deactivation restore both accounts after failed rechecks", { timeout: 5000 }, async () => {
  await rows("update gmag_reporters set role='admin' where id=$1", [ids.writer]);
  const bothChecked = waitForBoth();
  const hooks = {
    afterCount: waitForBoth(),
    afterWrite: waitForBoth(),
    afterRead: row => row ? undefined : bothChecked(),
  };
  const handle = createHandler({ auth, from: table => from(table, hooks) });
  try {
    await Promise.all([
      post({ action: "update_reporter", reporterId: ids.writer, role: "reporter" }, 403, ids.chief, handle),
      post({ action: "update_reporter", reporterId: ids.chief, is_active: false }, 403, ids.writer, handle),
    ]);
    const admins = await rows("select id from gmag_reporters where is_active and role='admin'");
    assert.deepEqual(admins.map(row => row.id).sort(), [ids.chief, ids.writer].sort());
  } finally {
    await rows("update gmag_reporters set role='reporter',is_active=true where id=$1", [ids.writer]);
    await rows("update gmag_reporters set role='admin',is_active=true where id=$1", [ids.chief]);
  }
});

test("unexpected recheck failure restores privileges and logs only safe diagnostics", async t => {
  const log = t.mock.method(console, "error", () => {});
  await rows("update gmag_reporters set role='admin' where id=$1", [ids.writer]);
  let written = false;
  const handle = createHandler({ auth, from: table => from(table, {
    afterWrite() { written = true; },
    afterRead() {
      if (written) throw Object.assign(new Error("Bearer secret-token password=secret"), { code: "PGRST001" });
    },
  }) });
  try {
    const result = await post({ action: "update_reporter", reporterId: ids.writer, is_active: false }, 500, ids.chief, handle);
    assert.doesNotMatch(result.error, /secret/);
    const entry = await latestAudit("admin.error");
    assert.equal(entry.status_code, 500);
    assert.deepEqual(entry.meta, { stage: "recheck_admin", code: "PGRST001" });
    assert.equal(log.mock.callCount(), 1);
    assert.deepEqual(log.mock.calls[0].arguments, ["gmag-admin", {
      stage: "recheck_admin", type: "Error", code: "PGRST001",
    }]);
    assert.deepEqual(await rows("select is_active,role from gmag_reporters where id=$1", [ids.writer]),
      [{ is_active: true, role: "admin" }]);
  } finally {
    await rows("update gmag_reporters set role='reporter' where id=$1", [ids.writer]);
  }
});

test("001 RLS allows admin access to reporters, drafts and ordered series while restricting writers", async () => {
  const as = id => db.exec("reset role; set role authenticated; set request.jwt.claim.sub='" + id + "'");
  await rows("insert into gmag_articles(reporter_id) values ($1),($2)", [ids.chief, ids.writer]);
  const total = (await rows("select id from gmag_reporters")).length;
  await as(ids.writer);
  assert.equal((await rows("select * from gmag_articles")).length, 1);
  assert.equal((await rows("select * from gmag_reporters")).length, 1);
  await assert.rejects(rows("insert into gmag_series(title) values ('x')"), { code: "42501" });
  await as(ids.chief);
  assert.equal((await rows("select * from gmag_reporters")).length, total);
  assert.equal((await rows("update gmag_articles set title='수정' returning id")).length, 2);
  await rows("update gmag_reporters set name='작성자' where username='writer'");
  const [{ id }] = await rows("insert into gmag_series(title) values ('연작') returning id");
  await rows("insert into gmag_series_articles values ($1,1,2),($1,2,1)", [id]);
  await rows("update gmag_series set title='새 제목'");
  assert.deepEqual((await rows("select article_id::int as id from gmag_series_articles order by position")).map(r=>r.id), [2,1]);
  await rows("delete from gmag_series");
  assert.deepEqual(await rows("select * from gmag_series_articles"), []);
  assert.equal((await rows("delete from gmag_articles returning id")).length, 2);
});
