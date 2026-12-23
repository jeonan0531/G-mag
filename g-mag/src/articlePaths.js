// Legacy articles have no cohort; their public URLs remain unchanged.
export function articleDirectory(post) {
  if (post.legacyDirectory) return post.legacyDirectory;
  if (post.isLegacyStatic === false || post.legacyDirectory === null) return String(post.id);
  return [post.cohort, post.reporter, String(post.id)].filter(Boolean).join("/");
}
export function articleUrl(post) {
  return "/post/" + articleDirectory(post).split("/").map(encodeURIComponent).join("/");
}
export function articleRouteKey({ cohort, name, id } = {}) {
  if (!/^[1-9]\d{0,14}$/.test(id) || (cohort && !name) || [name, cohort].some(part => part?.includes("/"))) return null;
  return [cohort, name, id].filter(Boolean).join("/");
}

export function findArticle(posts, params) {
  const key = articleRouteKey(params);
  return posts.find(post => articleDirectory(post) === key);
}
