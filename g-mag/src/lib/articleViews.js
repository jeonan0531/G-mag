import { isSupabaseConfigured, supabase } from "./supabase";

const STORAGE_PREFIX = "gmag-viewed-article:";
const CHUNK_SIZE = 200;
const PAGE_SIZE = 500;
const FETCH_TIMEOUT_MS = 3000;

const viewedInSession = new Set();
const pendingViews = new Map();

export function normalizeViewCount(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) return null;
  return num;
}

export function formatViewCount(count) {
  const normalized = normalizeViewCount(count);
  if (normalized === null) return null;
  return `조회 ${normalized.toLocaleString("ko-KR")}`;
}

export function canTrackArticleView() {
  const hostname = process.env.REACT_APP_GA_HOSTNAME;
  return Boolean(
    process.env.NODE_ENV === "production" &&
    hostname &&
    typeof window !== "undefined" &&
    window.location.hostname === hostname
  );
}

function hasViewedInSession(id) {
  if (viewedInSession.has(id)) return true;
  try {
    return window.sessionStorage.getItem(STORAGE_PREFIX + id) === "1";
  } catch {
    return false;
  }
}

function markViewedInSession(id) {
  viewedInSession.add(id);
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + id, "1");
  } catch {
    // Private browsing or blocked storage falls back to in-memory deduplication.
  }
}

function unmarkViewedInSession(id) {
  viewedInSession.delete(id);
  try {
    window.sessionStorage.removeItem(STORAGE_PREFIX + id);
  } catch {
    // Ignore storage cleanup errors.
  }
}

export function resetViewedSession() {
  viewedInSession.clear();
  pendingViews.clear();
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage cleanup errors.
  }
}

function collectCounts(counts, rows) {
  for (const row of rows) {
    const id = Number(row?.article_id);
    const count = normalizeViewCount(row?.view_count);
    if (Number.isInteger(id) && id > 0 && count !== null) counts.set(id, count);
  }
}

function withTimeout(promise, ms = FETCH_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Fetch view counts separately so missing migrations or slow/failing view-table
// queries degrade gracefully instead of blocking article reads or edits.
export async function fetchViewCounts(articleIds) {
  if (!isSupabaseConfigured || !supabase || typeof supabase.from !== "function") return null;
  const load = async () => {
    try {
      const counts = new Map();
      if (Array.isArray(articleIds)) {
        const ids = [...new Set(articleIds.map(Number).filter(id => Number.isInteger(id) && id > 0))];
        if (!ids.length) return counts;
        for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
          const { data, error } = await supabase
            .from("gmag_article_views")
            .select("article_id,view_count")
            .in("article_id", ids.slice(i, i + CHUNK_SIZE));
          if (error || !Array.isArray(data)) return null;
          collectCounts(counts, data);
        }
        return counts;
      }

      for (let offset = 0; ; offset += PAGE_SIZE) {
        const { data, error } = await supabase
          .from("gmag_article_views")
          .select("article_id,view_count")
          .order("article_id")
          .range(offset, offset + PAGE_SIZE - 1);
        if (error || !Array.isArray(data)) return null;
        collectCounts(counts, data);
        if (data.length < PAGE_SIZE) return counts;
      }
    } catch {
      return null;
    }
  };
  return withTimeout(load());
}

export function recordArticleView(articleId) {
  const id = Number(articleId);
  if (!isSupabaseConfigured || !supabase || typeof supabase.rpc !== "function") return Promise.resolve(null);
  if (!Number.isInteger(id) || id <= 0 || !canTrackArticleView()) return Promise.resolve(null);
  if (pendingViews.has(id)) return pendingViews.get(id);
  if (hasViewedInSession(id)) return Promise.resolve(null);

  markViewedInSession(id);
  let rpcPromise;
  try {
    rpcPromise = Promise.resolve(supabase.rpc("gmag_increment_article_view", { p_article_id: id }));
  } catch (error) {
    rpcPromise = Promise.reject(error);
  }
  const request = rpcPromise
    .then(({ data, error }) => {
      if (error) {
        unmarkViewedInSession(id);
        return null;
      }
      return normalizeViewCount(data);
    })
    .catch(() => {
      unmarkViewedInSession(id);
      return null;
    })
    .finally(() => {
      pendingViews.delete(id);
    });

  pendingViews.set(id, request);
  return request;
}
