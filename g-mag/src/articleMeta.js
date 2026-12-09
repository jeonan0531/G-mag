import { articleDirectory } from "./articlePaths";
import defaultMeta from "./articleMeta.json";

// Category and tag metadata lives in articleMeta.json, keyed by articleDirectory(post).
export const ALL = "all";
export const CATEGORIES = defaultMeta.categories;

export function isCategoryId(id) {
  return CATEGORIES.some(category => category.id === id);
}

export function getArticleMeta(post, data = defaultMeta) {
  return data.articles[articleDirectory(post)];
}

export function filterByCategory(posts, categoryId) {
  if (categoryId === ALL) return posts;
  return posts.filter(post => getArticleMeta(post)?.category === categoryId);
}

export default defaultMeta;
