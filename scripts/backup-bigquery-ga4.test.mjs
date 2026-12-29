import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runBackup } from "./backup-bigquery-ga4.mjs";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const account = JSON.stringify({
  client_email: "test@example.org",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
});
const env = { GA4_SERVICE_ACCOUNT_JSON: account };
const now = Date.parse("2026-01-01T00:00:00Z");
const day = 86400000;
const table = (tableId, expires) => ({
  tableReference: { tableId }, type: "TABLE",
  expirationTime: expires == null ? undefined : String(now + expires * day),
});
const daily = "events_20251201";
const schema = { fields: [
  { name: "event_timestamp", type: "INTEGER" },
  { name: "event_params", type: "RECORD", mode: "REPEATED", fields: [
    { name: "key", type: "STRING" },
    { name: "value", type: "RECORD", fields: [{ name: "string_value", type: "STRING" }] },
  ] },
] };

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), "gmag-bq-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function run(args, handler, config = env) {
  const output = [];
  const calls = [];
  let scope;
  const code = await runBackup(args, {
    env: config, now, log: message => output.push(message),
    fetchImpl: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      if (String(url) === "https://oauth2.googleapis.com/token") {
        const jwt = options.body.get("assertion");
        scope = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url")).scope;
        return Response.json({ access_token: "test-token" });
      }
      calls.push({ pathname, searchParams, options });
      if (options.headers.Authorization !== "Bearer test-token" || options.redirect !== "error") throw Error();
      return handler(pathname, searchParams);
    },
  });
  const text = output.join("\n");
  assert.doesNotMatch(text, /test-token|example\.org|PRIVATE KEY|private-row|private-error|secret-page/);
  return { code, text, calls, scope };
}

test("help and dry-run need no credentials, requests or files", async t => {
  const dir = await tempDir(t);
  for (const args of [["-h"], ["--help"], ["--dry-run", "--out", dir]]) {
    const result = await run(args, assert.fail, {});
    assert.equal(result.code, 0);
    assert.equal(result.scope, undefined);
    assert.equal(result.calls.length, 0);
    assert.match(result.text, args[0] === "--dry-run" ? /events_\d{8}.*만료/s : /--status/);
  }
  assert.deepEqual(await readdir(dir), []);
});

test("status follows listing tokens, reads no rows and includes exactly 14 days in the warning", async () => {
  const result = await run(["--status"], (_, params) => Response.json(params.get("pageToken") === "next+" ? {
    tables: [table(daily, 2), table("events_20251203", 15), table("events_intraday_20251204")],
  } : {
    tables: [table("users_20250101"), table("events_20251202", 14)], nextPageToken: "next+",
  }));
  assert.equal(result.code, 0);
  assert.equal(result.scope, "https://www.googleapis.com/auth/bigquery.readonly");
  assert.equal(result.calls.length, 2);
  for (const { pathname, options } of result.calls) {
    assert.equal(pathname, "/bigquery/v2/projects/german-magazine/datasets/analytics_563340664/tables");
    assert.equal(options.method, "GET");
  }
  assert.match(result.text, /총 4개.*2025-12-01.*2025-12-04/);
  assert.match(result.text, /14일 이내 2개.*2026-01-03/);
  assert.doesNotMatch(result.text, /users_/);
});

test("an empty dataset is reported without false expiration alarms", async () => {
  const result = await run(["--status"], () => Response.json({ totalItems: 0 }));
  assert.equal(result.code, 0);
  assert.match(result.text, /총 0개/);
  assert.match(result.text, /14일 이내 0개/);
});

test("status masks nonstandard suffixes and excludes expired tables from upcoming warnings", async () => {
  const result = await run(["--status"], () => Response.json({ tables: [
    table("events_private-row", -1), table("events_intraday_20260101"), table(daily, 16),
  ] }));
  assert.equal(result.code, 0);
  assert.match(result.text, /events_\[기타\].*만료 경과/);
  assert.match(result.text, /14일 이내 0개.*2026-01-17/);
});

test("zero rows produce a valid empty JSONL with its schema", async t => {
  const dir = await tempDir(t);
  const result = await run(["--out", dir], url => {
    if (url.endsWith("/tables")) return Response.json({ tables: [table(daily)] });
    if (url.endsWith(daily)) return Response.json({ schema, numRows: "0" });
    return Response.json({ totalRows: "0" });
  });
  assert.equal(result.code, 0);
  assert.equal(await readFile(join(dir, daily + ".jsonl"), "utf8"), "");
  assert.deepEqual(JSON.parse(await readFile(join(dir, daily + ".schema.json"), "utf8")), schema);
});

test("backup uses file credentials, exports nested rows and schema, skips existing dates and supports force", async t => {
  const dir = await tempDir(t);
  const file = join(dir, "account.json");
  await writeFile(file, account);
  const config = { BQ_PROJECT_ID: "custom-project", BQ_DATASET_ID: "analytics_1", GA4_SERVICE_ACCOUNT_FILE: file };
  const path = join(dir, daily + ".jsonl");
  const handler = (url, params) => {
    if (url.endsWith("/tables")) return Response.json({
      tables: [table("events_intraday_20251202"), table(daily), table("events_20251201_extra"), table("events_20250230")],
    });
    if (url.endsWith("/" + daily)) return Response.json({ schema, numRows: "2" });
    if (url.endsWith("/" + daily + "/data")) {
      if (params.get("pageToken") === "secret-page") {
        return Response.json({ totalRows: "2", rows: [{ f: [{ v: "2" }, { v: [] }] }] });
      }
      const pair = { f: [{ v: "private-row" }, { v: { f: [{ v: null }] } }] };
      return Response.json({ totalRows: "2", rows: [
        { f: [{ v: "9007199254740993" }, { v: [{ v: pair }] }] },
      ], pageToken: "secret-page" });
    }
    throw Error();
  };
  const args = ["--out", dir];
  const first = await run(args, handler, config);
  assert.equal(first.code, 0);
  assert.equal(first.calls.length, 4);
  assert.match(first.calls[0].pathname, /custom-project\/datasets\/analytics_1\/tables$/);
  assert.deepEqual((await readFile(path, "utf8")).trim().split("\n").map(line => JSON.parse(line)), [
    { event_timestamp: "9007199254740993", event_params: [{ key: "private-row", value: { string_value: null } }] },
    { event_timestamp: "2", event_params: [] },
  ]);
  assert.deepEqual(JSON.parse(await readFile(join(dir, daily + ".schema.json"), "utf8")), schema);
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
  assert.equal(manifest.tables.length, 1);
  assert.equal(manifest.tables[0].rows, 2);
  await writeFile(path, "original");
  const again = await run(args, handler, config);
  assert.equal(again.code, 0);
  assert.equal(again.calls.length, 1);
  assert.equal(await readFile(path, "utf8"), "original");
  const forced = await run([...args, "--force"], handler, config);
  assert.equal(forced.code, 0);
  assert.match(await readFile(path, "utf8"), /9007199254740993/);
});

test("an interrupted or incomplete force download preserves existing files and leaves no partial output", async t => {
  const dir = await tempDir(t);
  const path = join(dir, daily + ".jsonl");
  await writeFile(path, "original");
  for (const failure of ["partial", "network", "repeat"]) {
    const result = await run(["--out", dir, "--force"], (url, params) => {
      if (url.endsWith("/tables")) return Response.json({ tables: [table(daily)] });
      if (url.endsWith(daily)) return Response.json({ schema, numRows: "2" });
      if (failure === "network" && params.has("pageToken")) throw Error("private-error");
      return Response.json({ totalRows: "2", rows: [{ f: [{ v: "1" }, { v: [] }] }],
        pageToken: failure === "partial" ? undefined : "secret-page" });
    });
    assert.equal(result.code, 1);
    assert.equal(result.calls.length, failure === "partial" ? 3 : 4);
    assert.equal(await readFile(path, "utf8"), "original");
    assert.deepEqual(await readdir(dir), [daily + ".jsonl"]);
  }
});

test("unsafe settings, OAuth errors and BigQuery denials never echo secrets", async () => {
  const deny = () => Response.json({ error: { message: "private-error test@example.org test-token" } }, { status: 403 });
  const denied = await run(["--status"], deny);
  assert.equal(denied.code, 1);
  assert.match(denied.text, /403.*bigquery.tables.list/);
  for (const config of [{ GA4_SERVICE_ACCOUNT_JSON: "private-error" }, { ...env, BQ_DATASET_ID: "../private-error" }]) {
    const result = await run(["--status"], deny, config);
    assert.equal(result.code, 1);
    assert.equal(result.calls.length, 0);
  }
  const code = await runBackup(["--status"], { env, fetchImpl: deny, log: text => assert.doesNotMatch(text, /private-error|test-token|example.org/) });
  assert.equal(code, 1);
});
