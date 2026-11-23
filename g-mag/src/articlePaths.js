// Legacy articles have no cohort; their public URLs remain unchanged.
export function articleDirectory(post) {
  return [post.cohort, post.reporter, String(post.id)].filter(Boolean).join("/");
}
export function articleUrl(post) {
  return "/post/" + articleDirectory(post).split("/").map(encodeURIComponent).join("/");
}
export function findArticle(posts, { cohort, name, id } = {}) {
  return posts.find(post => post.cohort === cohort && post.reporter === name && String(post.id) === id);
}
