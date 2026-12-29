import { parseArgs } from "node:util";
import { fetchGoogleAccessToken, parseServiceAccount } from "./monitoring/ga4.mjs";
import { isEntryPoint, loadAccount } from "./monitoring/reportRuntime.mjs";

const DEFAULT_PROPERTY_ID = "563340664";
const DEFAULT_START_DATE = "2026-11-09";
const DEFAULT_END_DATE = "today";
const DEFAULT_METRIC = "sessions";
const ALLOWED_METRICS = new Set(["sessions", "screenPageViews"]);
const PAGE_SIZE = 500;
const UPSERT_CHUNK = 200;

export function normalizePostKey(rawPath) {
  if (typeof rawPath !== "string") return null;
  let path = rawPath.trim().split(/[?#]/)[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep malformed percent-encoding as-is so it can be reported under unmatched.
  }
  path = path.normalize("NFC").replace(/\/+$/, "");
  if (!path.startsWith("/post/")) return null;
  const key = path.slice("/post/".length);
  return key || null;
}

export function matchGaRowsToArticles(gaRows, articles) {
  const byLegacy = new Map();
  const byId = new Map();
  for (const article of articles) {
    byId.set(String(article.id), article);
    if (article.legacy_directory) {
      byLegacy.set(String(article.legacy_directory).normalize("NFC"), article);
    }
  }

  const matched = new Map();
  const unmatched = new Map();
  for (const row of gaRows) {
    const count = Number(row?.count ?? 0);
    if (!Number.isInteger(count) || count <= 0) continue;
    const key = normalizePostKey(row.path);
    if (!key) continue;
    const article = byLegacy.get(key) ?? (/^[1-9]\d{0,14}$/.test(key) ? byId.get(key) : null);
    if (article) {
      matched.set(article.id, (matched.get(article.id) ?? 0) + count);
    } else {
      const label = `/post/${key}`;
      unmatched.set(label, (unmatched.get(label) ?? 0) + count);
    }
  }
  return { matched, unmatched };
}

export function planViewBackfill(matched, currentViews, articles) {
  const byId = new Map(articles.map(article => [article.id, article]));
  const items = [];
  for (const [articleId, gaCount] of matched.entries()) {
    const article = byId.get(articleId);
    if (!article || gaCount <= 0) continue;
    const current = currentViews.get(articleId) ?? 0;
    const next = Math.max(current, gaCount);
    items.push({
      articleId,
      title: article.title,
      legacyDirectory: article.legacy_directory ?? null,
      status: article.status,
      current,
      gaCount,
      next,
      willWrite: next > current,
    });
  }
  return items.sort((a, b) => b.gaCount - a.gaCount || a.articleId - b.articleId);
}

export async function fetchGa4ArticleCounts({
  propertyId,
  serviceAccountJson,
  startDate = DEFAULT_START_DATE,
  endDate = DEFAULT_END_DATE,
  metric = DEFAULT_METRIC,
  timeoutMs = 20000,
  fetchImpl = fetch,
}) {
  if (!/^[1-9]\d*$/.test(propertyId)) throw new Error("GA4_PROPERTY_ID에 숫자 ID를 설정하세요.");
  if (!ALLOWED_METRICS.has(metric)) throw new Error(`지원하지 않는 지표입니다: ${metric}`);

  const serviceAccount = parseServiceAccount(serviceAccountJson);
  const token = await fetchGoogleAccessToken({ serviceAccount, timeoutMs, fetchImpl });
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;

  const rows = [];
  let offset = 0;
  for (;;) {
    const body = {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "pagePath" }],
      metrics: [{ name: metric }],
      dimensionFilter: {
        filter: {
          fieldName: "pagePath",
          stringFilter: { matchType: "BEGINS_WITH", value: "/post/" },
        },
      },
      orderBys: [{ metric: { metricName: metric }, desc: true }],
      limit: "10000",
      offset: String(offset),
    };
    const response = await fetchImpl(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`GA4 조회 실패 (HTTP ${response.status})`);
    const report = await response.json();
    const pageRows = report.rows ?? [];
    for (const row of pageRows) {
      const path = row.dimensionValues?.[0]?.value ?? "";
      const count = Math.round(Number(row.metricValues?.[0]?.value ?? 0));
      if (path && Number.isFinite(count) && count > 0) rows.push({ path, count });
    }
    offset += pageRows.length;
    if (!pageRows.length || offset >= (report.rowCount ?? 0)) break;
  }
  return rows;
}

function supabaseHeaders(serviceKey, extra = {}) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    ...extra,
  };
}

async function fetchAllSupabaseRows(baseUrl, serviceKey, path, fetchImpl = fetch) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const response = await fetchImpl(`${baseUrl}/rest/v1/${path}`, {
      headers: supabaseHeaders(serviceKey, {
        Range: `${offset}-${offset + PAGE_SIZE - 1}`,
        "Range-Unit": "items",
      }),
    });
    if (!response.ok) throw new Error(`Supabase 조회 실패 (${path}, HTTP ${response.status})`);
    const batch = await response.json();
    if (!Array.isArray(batch)) throw new Error("Supabase 응답 형식이 올바르지 않습니다.");
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

export async function applyViewUpdates(baseUrl, serviceKey, updates, fetchImpl = fetch) {
  const now = new Date().toISOString();
  const payload = updates.map(item => ({
    article_id: item.articleId,
    view_count: item.next,
    updated_at: now,
  }));
  for (let i = 0; i < payload.length; i += UPSERT_CHUNK) {
    const response = await fetchImpl(`${baseUrl}/rest/v1/gmag_article_views?on_conflict=article_id`, {
      method: "POST",
      headers: supabaseHeaders(serviceKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify(payload.slice(i, i + UPSERT_CHUNK)),
    });
    if (!response.ok) throw new Error(`Supabase 저장 실패 (HTTP ${response.status})`);
  }
}

function validateDateArg(name, value, allowRelative) {
  if (allowRelative && (value === "today" || value === "yesterday")) return value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${name} 형식이 올바르지 않습니다: ${value}`);
  return value;
}

export async function runBackfill(argv = [], { env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const { values } = parseArgs({
    args: argv,
    options: {
      apply: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      "start-date": { type: "string", default: DEFAULT_START_DATE },
      "end-date": { type: "string", default: DEFAULT_END_DATE },
      metric: { type: "string", default: DEFAULT_METRIC },
    },
    strict: true,
  });
  if (values.apply && values["dry-run"]) {
    throw new Error("--apply와 --dry-run은 함께 사용할 수 없습니다.");
  }
  const apply = Boolean(values.apply);
  const startDate = validateDateArg("--start-date", values["start-date"], false);
  const endDate = validateDateArg("--end-date", values["end-date"], true);
  const metric = values.metric;
  if (!ALLOWED_METRICS.has(metric)) throw new Error(`--metric은 sessions 또는 screenPageViews만 가능합니다.`);

  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const propertyId = env.GA4_PROPERTY_ID?.trim() || DEFAULT_PROPERTY_ID;
  const serviceAccountJson = await loadAccount(env);

  if (!supabaseUrl || !serviceKey) throw new Error("SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY를 설정하세요.");
  if (!serviceAccountJson) throw new Error("GA4_SERVICE_ACCOUNT_JSON 또는 GA4_SERVICE_ACCOUNT_FILE을 설정하세요.");

  const [gaRows, articles, viewRows] = await Promise.all([
    fetchGa4ArticleCounts({ propertyId, serviceAccountJson, startDate, endDate, metric, fetchImpl }),
    fetchAllSupabaseRows(supabaseUrl, serviceKey, "gmag_articles?select=id,title,status,legacy_directory&order=id.asc", fetchImpl),
    fetchAllSupabaseRows(supabaseUrl, serviceKey, "gmag_article_views?select=article_id,view_count&order=article_id.asc", fetchImpl),
  ]);

  const currentViews = new Map(viewRows.map(row => [Number(row.article_id), Number(row.view_count)]));
  const { matched, unmatched } = matchGaRowsToArticles(gaRows, articles);
  const plan = planViewBackfill(matched, currentViews, articles);
  const toWrite = plan.filter(item => item.willWrite);
  const totalGa = plan.reduce((sum, item) => sum + item.gaCount, 0);

  log(`[${apply ? "APPLY" : "DRY-RUN"}] GA4(${metric}, ${startDate} ~ ${endDate})`);
  log(`전체 기사 ${articles.length}편 중 매칭 ${plan.length}편 (합계 ${totalGa}), 반영 대상 ${toWrite.length}편, 미매칭 경로 ${unmatched.size}건`);
  log("");
  for (const item of plan) {
    const marker = item.willWrite ? `${item.current} -> ${item.next}` : `${item.current} (유지)`;
    const loc = item.legacyDirectory ? `/post/${item.legacyDirectory}` : `/post/${item.articleId}`;
    log(`#${item.articleId} | ${marker.padEnd(14)} | GA=${String(item.gaCount).padStart(4)} | ${loc} | ${item.title}`);
  }
  if (unmatched.size) {
    log("");
    log("미매칭 GA4 경로:");
    for (const [path, count] of [...unmatched.entries()].sort((a, b) => b[1] - a[1])) {
      log(`  ${count} | ${path}`);
    }
  }

  if (apply && toWrite.length) {
    await applyViewUpdates(supabaseUrl, serviceKey, toWrite, fetchImpl);
    log("");
    log(`완료: ${toWrite.length}편의 조회수를 gmag_article_views에 반영했습니다.`);
  } else if (!apply) {
    log("");
    log("미리보기 모드입니다. 실제 DB에 반영하려면 --apply 옵션을 붙여 실행하세요.");
  }

  return { plan, toWrite, unmatched };
}

if (isEntryPoint(import.meta.url)) {
  runBackfill(process.argv.slice(2)).catch(error => {
    console.error(error?.message || "조회수 복구 실행에 실패했습니다.");
    process.exitCode = 1;
  });
}
