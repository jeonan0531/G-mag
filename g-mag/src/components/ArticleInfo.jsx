import { Link } from "react-router-dom";
import { CATEGORIES } from "../articleMeta";
import ViewCount from "./ViewCount";

export function CategoryBadge({ category, linked = false }) {
  const name = CATEGORIES.find(({ id }) => id === category)?.name;
  if (!name) return null;
  return linked
    ? <Link className="category-badge" to={`/postlist?category=${category}`}>{name}</Link>
    : <span className="category-badge">{name}</span>;
}

// Reporter, date and the optional numbers. CSS draws the dots between them.
export function ArticleByline({ post, minutes }) {
  return <>
    <span>{post.reporter} 기자</span>{" "}
    <span className="article-meta-date">{post.date}</span>{" "}
    {post.viewCount != null && <span><ViewCount count={post.viewCount} /></span>}{" "}
    {minutes != null && <span>약 {minutes}분 읽기</span>}
  </>;
}
