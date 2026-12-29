import { supabase } from "../lib/supabase";
import { todayKst, validateArticleForPublish } from "../lib/articleDraft";
import { fetchViewCounts } from "../lib/articleViews";
import { articleConflict } from "./articles";

export async function invokeAdminAction(action, payload = {}) {
  const unavailable = "관리 기능에 연결하지 못했습니다. 네트워크와 gmag-admin 함수 배포 상태를 확인해 주세요.";
  let response;
  try {
    response = await supabase.functions.invoke("gmag-admin", { body: { ...payload, action } });
  } catch {
    throw new Error(unavailable);
  }
  const { data, error } = response;
  if (!error && data && !data.error) return data;
  let message = data?.error;
  const context = error?.context;
  if (context?.json) {
    try { message = (await context.json()).error; } catch { /* Gateway returned a non-JSON error. */ }
  }
  if (typeof message === "string" && /[가-힣]/.test(message)) throw new Error(message);
  if (context?.status === 401) throw new Error("다시 로그인해 주세요.");
  if (context?.status === 403) throw new Error("운영진 권한을 확인해 주세요.");
  throw new Error(unavailable);
}

async function read(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// Request deterministic pages so the project API's row limit doesn't truncate lists.
async function all(table, fields, order = "id") {
  const rows = [];
  for (;;) {
    let query = supabase.from(table).select(fields, { count: "exact" });
    if (order !== "id") query = query.order(order, { ascending: false });
    const { data, count, error } = await query.order("id").range(rows.length, rows.length + 499);
    if (error) throw error;
    rows.push(...data);
    if (!data.length || count == null || rows.length >= count) return rows;
  }
}

export async function fetchAllReportersForAdmin() {
  const rows = await all("gmag_reporters",
    "id,username,name,cohorts,role,is_active,auth_user_id,must_change_password,gmag_articles(count)", "created_at");
  return rows.map(({ gmag_articles, ...reporter }) => ({ ...reporter, articleCount: gmag_articles[0]?.count || 0 }));
}

export async function fetchAllArticlesForAdmin() {
  const rows = await all("gmag_articles", "id,title,reporter_id,cohort,status,published_at,updated_at,legacy_directory," +
    "author:gmag_reporters(name),category:gmag_categories(name)", "updated_at");
  const views = await fetchViewCounts(rows.map(row => row.id));
  return rows.map(row => ({ ...row, viewCount: views ? (views.get(Number(row.id)) ?? 0) : null }));
}

export async function togglePublication(post) {
  // Imported published articles may still carry the DB default for new drafts.
  // Sending one back to draft must preserve its historical date on republication.
  const changes = { status: "draft", auto_publish_date: false };
  if (post.status === "draft") {
    const full = await read(supabase.from("gmag_articles")
      .select("title,category_id,tags,cover_image_url,content_html,auto_publish_date")
      .eq("id", post.id).eq("updated_at", post.updated_at).maybeSingle());
    if (!full) throw new Error(articleConflict);
    validateArticleForPublish(full);
    changes.status = "published";
    if (full.auto_publish_date) changes.published_at = todayKst();
  }
  const saved = await read(supabase.from("gmag_articles").update(changes)
    .eq("id", post.id).eq("updated_at", post.updated_at).select("id").maybeSingle());
  if (!saved) throw new Error(articleConflict);
}

export async function fetchAllSeriesForAdmin() {
  const rows = await all("gmag_series", "id,title,gmag_series_articles(article_id,position)", "created_at");
  return rows.map(({ gmag_series_articles, ...series }) => ({
    ...series, articleIds: gmag_series_articles.sort((a, b) => a.position - b.position).map(row => row.article_id),
  }));
}

function validateSeries(title, articleIds) {
  if (!title.trim()) throw new Error("연작 제목을 입력해 주세요.");
  if (!articleIds.length || new Set(articleIds).size !== articleIds.length) {
    throw new Error("중복 없이 기사를 한 편 이상 선택해 주세요.");
  }
}

function saveMembers(id, articleIds) {
  const members = articleIds.map((article_id, index) => ({ series_id: id, article_id, position: index + 1 }));
  return read(supabase.from("gmag_series_articles").upsert(members, { onConflict: "series_id,article_id" }));
}

export async function createSeries(title, articleIds) {
  validateSeries(title, articleIds);
  const { id } = await read(supabase.from("gmag_series").insert({ title: title.trim() }).select("id").single());
  try {
    await saveMembers(id, articleIds);
  } catch (error) {
    await deleteSeries(id);
    throw error;
  }
}

export async function updateSeries(id, title, articleIds, originalIds) {
  validateSeries(title, articleIds);
  // Only a removal relative to the form's snapshot expresses delete intent.
  // Keep concurrent additions in their relative order after the edited list.
  const original = new Set(originalIds);
  const selected = new Set(articleIds);
  const removed = originalIds.filter(key => !selected.has(key));
  const current = await read(supabase.from("gmag_series_articles")
    .select("article_id").eq("series_id", id).order("position"));
  const added = current.map(row => row.article_id).filter(key => !original.has(key) && !selected.has(key));
  await saveMembers(id, [...articleIds, ...added]);
  if (removed.length) {
    await read(supabase.from("gmag_series_articles").delete().eq("series_id", id).in("article_id", removed));
  }
  await read(supabase.from("gmag_series").update({ title: title.trim() }).eq("id", id).select("id").single());
}

export function deleteSeries(id) {
  return read(supabase.from("gmag_series").delete().eq("id", id).select("id").single());
}
