import reporters from "../pages/reporters";
import metadata from "../articleMeta.json";
import { articleDirectory, articleUrl } from "../articlePaths";
import { legacyUsername } from "../lib/legacyUsername";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { articleFields } from "../lib/articleDraft";
import { fetchViewCounts } from "../lib/articleViews";
import { requestError } from "../lib/requestError";

export { validateArticleForPublish } from "../lib/articleDraft";

function attachSeries(posts, title) {
  const items = posts.map(post => ({
    id: post.id, title: post.title, url: post.url, date: post.date, key: articleDirectory(post),
  }));
  const keys = items.map(item => item.key);
  posts.forEach((post, index) => {
    post.series = keys;
    post.seriesInfo = { title, items, index };
  });
}

export const staticArticles = reporters.map(post => {
  const directory = articleDirectory(post);
  return {
    ...post, ...metadata.articles[directory],
    reporterUsername: legacyUsername(post.reporter),
    cohort: post.cohort ?? null,
    legacyDirectory: directory,
    url: articleUrl(post),
    series: [],
    coverImageUrl: null, thumbnailImageUrl: null, contentHtml: null, viewCount: null, isLegacyStatic: true,
  };
});

const staticByKey = new Map(staticArticles.map(post => [articleDirectory(post), post]));
for (const keys of metadata.series) {
  attachSeries(keys.map(key => staticByKey.get(key)).filter(Boolean), null);
}

async function read(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

const summaryFields = "id,reporter_id,cohort,title,published_at,category_id,tags,cover_image_url,thumbnail_image_url,legacy_directory";
const studioFields = summaryFields + ",status,auto_publish_date,created_at,updated_at";
export const articleConflict = "다른 곳에서 먼저 수정되었습니다. 최신 내용을 확인해 주세요.";

async function studioRequest(query) {
  try {
    return await read(query);
  } catch (error) {
    throw new Error(requestError(error, "기사 요청을 처리하지 못했습니다. 다시 시도해 주세요."));
  }
}

export async function fetchMyArticles(reporterId) {
  const rows = await studioRequest(supabase.from("gmag_articles").select(studioFields).eq("reporter_id", reporterId)
    .order("updated_at", { ascending: false }).order("published_at", { ascending: false }));
  const views = await fetchViewCounts(rows.map(row => row.id));
  return rows.map(row => ({ ...row, viewCount: views ? (views.get(Number(row.id)) ?? 0) : null }));
}

export async function fetchEditableArticle(id, reporter) {
  if (!/^[1-9]\d{0,14}$/.test(id)) throw new Error("올바른 기사 주소가 아닙니다.");
  if (!reporter) {
    const { user } = await studioRequest(supabase.auth.getUser());
    reporter = user && await studioRequest(supabase.from("gmag_reporters").select("id,role")
      .eq("auth_user_id", user.id).eq("is_active", true).maybeSingle());
  }
  if (!reporter) throw new Error("기자 로그인이 필요합니다.");
  const row = await studioRequest(supabase.from("gmag_articles")
    .select(studioFields + ",content_json,content_html").eq("id", id).maybeSingle());
  if (!row || (row.reporter_id !== reporter.id && reporter.role !== "admin")) {
    throw new Error("기사를 찾을 수 없거나 수정 권한이 없습니다.");
  }
  if (row.reporter_id !== reporter.id) {
    // An admin's preview still credits the original author, including inactive writers.
    const author = await studioRequest(supabase.from("gmag_reporters").select("name")
      .eq("id", row.reporter_id).single());
    return { ...row, authorName: author.name };
  }
  return row;
}

export async function createArticle(payload) {
  const fields = { ...articleFields(payload), reporter_id: payload.reporter_id };
  return studioRequest(supabase.from("gmag_articles").insert(fields).select(studioFields).single());
}

export async function updateArticle(id, payload, expectedUpdatedAt) {
  if (!expectedUpdatedAt) throw new Error(articleConflict);
  const saved = await studioRequest(supabase.from("gmag_articles").update(articleFields(payload))
    .eq("id", id).eq("updated_at", expectedUpdatedAt).select(studioFields).maybeSingle());
  if (!saved) throw new Error(articleConflict);
  return saved;
}

export function deleteArticle(id) {
  // A denied DELETE may affect zero rows without an HTTP error.
  return studioRequest(supabase.from("gmag_articles").delete().eq("id", id).select("id").single());
}

function publishedQuery() {
  return supabase.from("gmag_articles").select(summaryFields).eq("status", "published")
    .order("published_at", { ascending: false }).order("id", { ascending: false });
}

function articleSummary(row, profile, views = null) {
  if (!profile) throw new Error("기사의 공개 기자 프로필을 찾을 수 없습니다.");
  const post = {
    id: row.id, title: row.title, date: row.published_at,
    reporter: profile.name, reporterUsername: profile.username, cohort: row.cohort,
    category: row.category_id, tags: row.tags,
    coverImageUrl: row.cover_image_url, thumbnailImageUrl: row.thumbnail_image_url,
    contentHtml: null, legacyDirectory: row.legacy_directory, series: [],
    viewCount: views ? (views.get(Number(row.id)) ?? 0) : null,
    isLegacyStatic: false,
  };
  return { ...post, url: articleUrl(post) };
}

export async function publishedBy(profile) {
  if (!isSupabaseConfigured) return staticArticles.filter(post => post.reporterUsername === profile.username);
  const rows = await read(publishedQuery().eq("reporter_id", profile.id));
  const views = await fetchViewCounts(rows.map(row => row.id));
  return rows.map(row => articleSummary(row, profile, views));
}

async function loadCatalog() {
  // Join on the public profile ID here. The FK points to the private account
  // table, which anonymous readers must never need to select.
  const [rows, profiles, groups, views] = await Promise.all([
    read(publishedQuery()),
    read(supabase.from("gmag_public_reporters").select("id,username,name")),
    read(supabase.from("gmag_series").select("id,title,gmag_series_articles(article_id,position)")),
    fetchViewCounts(),
  ]);
  const authors = new Map(profiles.map(profile => [profile.id, profile]));
  const posts = rows.map(row => articleSummary(row, authors.get(row.reporter_id), views));
  const byId = new Map(posts.map(post => [post.id, post]));
  for (const group of groups) {
    const siblings = group.gmag_series_articles.slice().sort((a, b) => a.position - b.position)
      .map(member => byId.get(member.article_id)).filter(Boolean);
    attachSeries(siblings, group.title);
  }
  return posts;
}

// Share only pending requests between the article page, analytics and StrictMode.
// Later navigations revalidate publication status instead of reusing stale HTML.
const pending = new Map();
function shared(key, load) {
  if (!pending.has(key)) pending.set(key, load().finally(() => pending.delete(key)));
  return pending.get(key);
}

export function listArticles() {
  return isSupabaseConfigured ? shared("catalog", loadCatalog) : Promise.resolve(staticArticles);
}

// Body of one published article, for summaries on pages that only loaded the list.
export function readArticleBody(id) {
  return shared("body:" + id, async () => {
    const row = await read(supabase.from("gmag_articles").select("content_html")
      .eq("status", "published").eq("id", String(id)).maybeSingle());
    return row?.content_html ?? null;
  });
}

export function readArticle(key) {
  if (!key) return Promise.resolve({ posts: [], post: null });
  if (!isSupabaseConfigured) {
    return Promise.resolve({ posts: staticArticles, post: staticArticles.find(p => p.legacyDirectory === key) });
  }
  return shared("post:" + key, async () => {
    const column = key.includes("/") ? "legacy_directory" : "id";
    const [posts, detail] = await Promise.all([
      listArticles(),
      read(supabase.from("gmag_articles").select("id,content_html")
        .eq("status", "published").eq(column, key).maybeSingle()),
    ]);
    const summary = detail && posts.find(post => post.id === detail.id);
    return { posts, post: summary ? { ...summary, contentHtml: detail.content_html } : null };
  });
}
