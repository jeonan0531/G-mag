import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { requireApp } from "./legacy-content.mjs";

const cli = fileURLToPath(new URL("./migrate-legacy-articles.mjs", import.meta.url));
const css = readFileSync(new URL("../g-mag/src/article.css", import.meta.url), "utf8");
const { JSDOM } = requireApp("jsdom");

// Exercise the actual SDK, with a loopback-only PostgREST/Storage fixture.
// On conflict DO NOTHING returns only inserted rows, never the existing IDs.
function mockProject() {
  const tables = {
    gmag_reporters: [], gmag_articles: [], gmag_series: [], gmag_series_articles: [],
  };
  let nextId = 1;
  const uploads = [];
  const writes = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname.startsWith("/storage/v1/object/")) {
      const path = url.pathname.split("/legacy/")[1];
      if (request.method === "HEAD") {
        response.writeHead(uploads.includes(path) ? 200 : 404, { "Content-Type": "image/webp" });
        return response.end();
      }
      request.resume();
      uploads.push(path);
      return response.end("{}");
    }
    const name = url.pathname.split("/").pop();
    const rows = tables[name];
    if (!rows) return response.writeHead(404).end();
    response.setHeader("Content-Type", "application/json");
    if (request.method === "GET") return response.end(JSON.stringify(rows));
    request.setEncoding("utf8");
    let body = "";
    for await (const chunk of request) body += chunk;
    const keys = url.searchParams.get("on_conflict").split(",");
    const ignore = request.headers.prefer.includes("ignore-duplicates");
    const incoming = JSON.parse(body);
    writes.push({ name, ignore, count: incoming.length });
    const saved = [];
    for (const row of incoming) {
      const old = rows.find(item => keys.every(key => item[key] === row[key]));
      if (old && ignore) continue;
      if (old) Object.assign(old, row);
      else {
        if (name === "gmag_articles") row.id = nextId++;
        rows.push(row);
      }
      saved.push(old || row);
    }
    response.end(JSON.stringify(saved));
  });
  return { tables, server, writes, uploads };
}

function checkLayout(articles) {
  const { window } = new JSDOM(`<style>${css}</style><article class="article-body"></article>`);
  const root = window.document.querySelector("article");
  const body = key => articles.find(row => row.legacy_directory === key).content_html;
  const counts = { "전우빈/6": 10, "전우빈/8": 4, "윤아라/2": 2, "이지혁/2": 1 };
  for (const [key, count] of Object.entries(counts)) {
    root.innerHTML = body(key);
    const pairs = root.querySelectorAll(".article-photo-pair");
    assert.equal(pairs.length, count);
    for (const pair of pairs) {
      assert.equal(pair.querySelectorAll(":scope > figure > img").length, 2);
      const style = window.getComputedStyle(pair);
      assert.equal(style.display, "grid");
      assert.equal(style.gridTemplateColumns, "repeat(2, minmax(0, 1fr))");
      if (key === "전우빈/6" || key === "이지혁/2") {
        const table = pair.closest(".article-table table");
        assert.equal(window.getComputedStyle(table).tableLayout, "fixed");
        assert.equal(window.getComputedStyle(table).minWidth, "0");
      }
    }
  }
  root.innerHTML = body("4기/이일형/2");
  assert.equal(root.querySelectorAll(".article-photo-pair").length, 3);
  assert.match(root.textContent, /“In diesem Hause wurde Johann Wolfgang Goethe am 28\. August 1749 Geboren”/);
  root.innerHTML = body("윤아라/2");
  assert.equal(window.getComputedStyle(root.querySelector(".article-center")).textAlign, "center");
  const centered = articles.filter(row => {
    root.innerHTML = row.content_html;
    return [...root.querySelectorAll(".article-center")].some(node => node.textContent.trim());
  });
  assert.equal(centered.length, 16);
  window.close();
}

test("preserves edited drafts on repeat import and only republishes with --overwrite", async t => {
  const { tables, server, writes, uploads } = mockProject();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = {
    ...process.env, SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_SERVICE_ROLE_KEY: "mock",
  };
  const run = async (...args) => (await promisify(execFile)(process.execPath, [cli, ...args], { env })).stdout;
  const articles = tables.gmag_articles;
  const members = tables.gmag_series_articles;

  assert.match(await run(), /사진 쌍 복원 17곳/);
  assert.equal(articles.length, 64);
  assert.equal(writes.find(write => write.name === "gmag_articles").ignore, true);
  checkLayout(articles);
  const article = articles.find(row => row.legacy_directory === "이지혁/2");
  const original = structuredClone(article);
  Object.assign(article, {
    title: "웹에서 변경한 제목", status: "draft",
    content_html: "<p>편집 중</p>", content_json: { type: "doc", content: [] },
  });
  const draft = structuredClone(article);
  members.length = 0;
  const uploaded = uploads.length;
  const skipped = /건너뜀\(수정됨\) 1편: 이지혁\/2/;
  assert.match(await run(), skipped);
  assert.deepEqual(article, draft);
  assert.equal(uploads.length, uploaded);
  assert.equal(members.length, 4);
  assert(members.some(row => row.article_id === draft.id));

  const before = writes.length;
  assert.match(await run("--verify"), skipped);
  assert.equal(writes.length, before);
  assert.deepEqual(article, draft);
  await assert.rejects(run("--verify", "--overwrite"), /따로 실행하세요/);
  assert.equal(writes.length, before);

  const log = await run("--overwrite");
  assert.equal(log.match(/^\[덮어쓰기\]/gm).length, 64);
  assert.match(log, /\[덮어쓰기\] 이지혁\/2 /);
  assert(log.indexOf("[덮어쓰기] 이지혁/2") < log.indexOf("기사 저장"));
  assert.deepEqual(article, { ...original, content_json: null });
  assert.equal(articles.length, 64);
  assert.equal(members.length, 4);
});
