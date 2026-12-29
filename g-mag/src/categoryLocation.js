// Local list controls should neither reset the scroll position nor record another page view.
export function isPostListFilterChange(prev, next) {
  const isPostList = ({ pathname }) => pathname.replace(/\/+$/, "").toLowerCase() === "/postlist";
  if (!prev || !isPostList(prev) || !isPostList(next) || prev.search === next.search) return false;
  const externalParams = search => {
    const params = new URLSearchParams(search);
    for (const key of ["category", "q", "sort"]) params.delete(key);
    return params.toString();
  };
  return externalParams(prev.search) === externalParams(next.search);
}
