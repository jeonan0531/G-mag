import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  matchGaRowsToArticles,
  normalizePostKey,
  planViewBackfill,
  runBackfill,
} from "./backfill-article-views.mjs";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const serviceAccountJson = JSON.stringify({
  client_email: "ga4-test@example.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
});

test("normalizePostKey decodes Korean paths, trims slashes and queries, and ignores non-post paths", () => {
  assert.equal(normalizePostKey("/post/%EC%A0%84%EC%9A%B0%EB%B9%88/1/"), "전우빈/1");
  assert.equal(normalizePostKey("/post/4기/박윤아/1?utm_source=ig"), "4기/박윤아/1");
  assert.equal(normalizePostKey("/post/81"), "81");
  assert.equal(normalizePostKey("/postlist"), null);
  assert.equal(normalizePostKey("/"), null);
});

test("matchGaRowsToArticles merges legacy, trailing-slash, and numeric alias paths into one article", () => {
  const articles = [
    { id: 10, title: "기존 기사", status: "published", legacy_directory: "전우빈/1" },
    { id: 81, title: "신규 기사", status: "published", legacy_directory: null },
  ];
  const { matched, unmatched } = matchGaRowsToArticles([
    { path: "/post/%EC%A0%84%EC%9A%B0%EB%B9%88/1", count: 14 },
    { path: "/post/전우빈/1/", count: 3 },
    { path: "/post/10", count: 2 },
    { path: "/post/81", count: 7 },
    { path: "/post/없는기자/999", count: 4 },
  ], articles);

  assert.equal(matched.get(10), 19);
  assert.equal(matched.get(81), 7);
  assert.equal(unmatched.get("/post/없는기자/999"), 4);
});

test("planViewBackfill is idempotent via max(current, gaCount)", () => {
  const articles = [
    { id: 10, title: "A", status: "published", legacy_directory: "전우빈/1" },
    { id: 11, title: "B", status: "published", legacy_directory: "전우빈/2" },
  ];
  const matched = new Map([[10, 15], [11, 3]]);
  const currentViews = new Map([[10, 2], [11, 5]]);
  const plan = planViewBackfill(matched, currentViews, articles);
  assert.deepEqual(plan.map(p => [p.articleId, p.current, p.next, p.willWrite]), [
    [10, 2, 15, true],
    [11, 5, 5, false],
  ]);
});

test("runBackfill defaults to dry-run without writing and writes merged rows only with --apply", async () => {
  const writes = [];
  const fetchImpl = async (url, options = {}) => {
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "test-token" }), { status: 200 });
    }
    if (url.includes("analyticsdata.googleapis.com")) {
      return new Response(JSON.stringify({
        rowCount: 2,
        rows: [
          { dimensionValues: [{ value: "/post/%EC%A0%84%EC%9A%B0%EB%B9%88/1" }], metricValues: [{ value: "21" }] },
          { dimensionValues: [{ value: "/post/81" }], metricValues: [{ value: "4" }] },
        ],
      }), { status: 200 });
    }
    if (url.includes("/rest/v1/gmag_articles")) {
      return new Response(JSON.stringify([
        { id: 10, title: "기존 기사", status: "published", legacy_directory: "전우빈/1" },
        { id: 81, title: "신규 기사", status: "published", legacy_directory: null },
      ]), { status: 200 });
    }
    if (url.includes("/rest/v1/gmag_article_views") && (options.method || "GET") === "GET") {
      return new Response(JSON.stringify([{ article_id: 81, view_count: 6 }]), { status: 200 });
    }
    if (url.includes("/rest/v1/gmag_article_views") && options.method === "POST") {
      writes.push(JSON.parse(options.body));
      return new Response("", { status: 201 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    GA4_PROPERTY_ID: "563340664",
    GA4_SERVICE_ACCOUNT_JSON: serviceAccountJson,
  };

  const logs = [];
  const dry = await runBackfill([], { env, fetchImpl, log: line => logs.push(line) });
  assert.equal(dry.toWrite.length, 1);
  assert.equal(writes.length, 0);

  await runBackfill(["--apply"], { env, fetchImpl, log: () => {} });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].length, 1);
  assert.equal(writes[0][0].article_id, 10);
  assert.equal(writes[0][0].view_count, 21);
});
