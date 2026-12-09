// True when the article list stays open and only its ?category= filter changes.
// Such a change is a filter, not a new page: no page view and no scroll reset.
export function isPostListCategoryChange(prev, next) {
  const isPostList = ({ pathname }) => pathname.replace(/\/+$/, "").toLowerCase() === "/postlist";
  if (!prev || !isPostList(prev) || !isPostList(next)) return false;
  const prevParams = new URLSearchParams(prev.search);
  const nextParams = new URLSearchParams(next.search);
  if (prevParams.get("category") === nextParams.get("category")) return false;
  prevParams.delete("category");
  nextParams.delete("category");
  return prevParams.toString() === nextParams.toString();
}
