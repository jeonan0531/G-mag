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
  assert.equal(table, "gmag_reporters");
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
      const [{ count }] = await rows("select count(*)::int from gmag_reporters where " + filters.join(" and "), args);
      await hooks.afterCount?.();
      return { count };
    },
    insert(data) {
      operation = "insert into gmag_reporters (" + Object.keys(data) + ") values (" + Object.values(data).map(bind) + ")";
      return this;
    },
    update(data) {
      operation = "update gmag_reporters set " + Object.entries(data).map(([key, value]) => key + "=" + bind(value));
      return this;
    },
    async maybeSingle() {
      const write = !operation.startsWith("select");
      if (rejectWrite && write) return { error: new Error("simulated DB failure") };
      const where = filters.length ? " where " + filters.join(" and ") : "";
      const data = await rows(operation + where + (write ? " returning *" : ""), args);
      if (write) await hooks.afterWrite?.(data[0]);
      else await hooks.afterRead?.(data[0]);
      assert.ok(data.length <= 1);
      return { data: data[0] };
    },
    single() { return this.maybeSingle(); },
  };
}
const handler = createHandler({ auth, from }, "https://extra.example");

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
});
after(() => db.close());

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
});

test("missing/invalid JWT, ordinary reporter, inactive admin, other app and temporary password", async () => {
  for (const jwt of ["", "invalid"]) await post({}, 401, jwt);
  for (const jwt of [ids.writer, ids.inactive, ids.outside]) await post({}, 403, jwt);
  await rows("update gmag_reporters set must_change_password=true where id=$1", [ids.chief]);
  await post({}, 403);
  await rows("update gmag_reporters set must_change_password=false where id=$1", [ids.chief]);
});

const create = { action: "create_reporter", name: "신입", username: " Rookie ", cohorts: ["5기"] };
const link = { action: "link_legacy_reporter", username: "alumni" };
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
    if (input.action === link.action) {
      assert.equal(result.previousUsername, "legacy");
      await rows("update gmag_reporters set must_change_password=false where id=$1", [ids.legacy]);
    }
  }
});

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
