import { articleDirectory } from "./articlePaths";
import defaultMeta from "./articleMeta.json";
import reporters from "./pages/reporters";

// Category and tag metadata lives in articleMeta.json, keyed by articleDirectory(post).
export const ALL = "all";
export const CATEGORIES = defaultMeta.categories;

export function isCategoryId(id) {
  return CATEGORIES.some(category => category.id === id);
}

export function getArticleMeta(post, data = defaultMeta) {
  if (post.tags) return post;
  return data.articles[articleDirectory(post)];
}

export function filterByCategory(posts, categoryId) {
  if (categoryId === ALL) return posts;
  return posts.filter(post => getArticleMeta(post)?.category === categoryId);
}

// Up to `limit` articles to read next: series siblings first, then articles sharing tags.
// Rare tags count more (weight = ln(N / df)); articles sharing nothing are never padded in.
export function relatedArticles(post, posts = reporters, data = defaultMeta, limit = 3) {
  const key = articleDirectory(post);
  const current = getArticleMeta(post, data);
  if (!current) return [];

  const entries = post.tags ? posts : Object.values(data.articles);
  const df = tag => entries.filter(entry => entry.tags.includes(tag)).length;
  const weight = new Map(current.tags.map(tag => [tag, Math.log(entries.length / df(tag))]));

  const group = post.series ?? data.series.find(keys => keys.includes(key)) ?? [];
  const seriesKeys = group.filter(k => k !== key);
  const byKey = new Map(posts.map(p => [articleDirectory(p), p]));
  const series = seriesKeys.map(k => byKey.get(k)).filter(Boolean);

  const scored = posts
    .map((candidate, index) => {
      const candidateKey = articleDirectory(candidate);
      const meta = getArticleMeta(candidate, data);
      if (candidateKey === key || seriesKeys.includes(candidateKey) || !meta) return null;
      const score = meta.tags.reduce((sum, tag) => sum + (weight.get(tag) || 0), 0);
      return score > 0 ? { candidate, index, score, sameCategory: meta.category === current.category } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score
      || Number(b.sameCategory) - Number(a.sameCategory)
      || new Date(b.candidate.date) - new Date(a.candidate.date)
      || a.index - b.index)
    .map(item => item.candidate);

  return [...series, ...scored].slice(0, limit);
}

export default defaultMeta;
