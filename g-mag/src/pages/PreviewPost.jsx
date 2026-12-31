import { Link } from "react-router-dom";
import { articleUrl } from "../articlePaths";
import { getArticleMeta } from "../articleMeta";
import { ArticleByline, CategoryBadge } from "../components/ArticleInfo";
import { articleImage, staticImage } from "./articleImage";
import "../article.css";

// Exchange also supplies standalone cards without an article model.
// `column` holds the grid classes; home passes none because its own grid places the cards.
export default function PreviewPost({ post, to, title, meta, bgImg, heading: Heading = "h2", column = "col-sm-6 col-xl-4" }) {
  if (post) {
    to = post.url ?? articleUrl(post);
    title = post.title;
    meta = <ArticleByline post={post} />;
  }
  return (
    <div className={`${column} article-card-column`}>
      <div className="article-card">
        <Link to={to}>
          <img alt={title} src={post ? articleImage(post) : staticImage(bgImg)} loading="lazy" className="article-card__image" />
          <div className="article-card__body">
            {post && <CategoryBadge category={getArticleMeta(post)?.category} />}
            <Heading className="card-title">{title}</Heading>
            <p className="card-text article-byline">{post ? meta : <span>{meta}</span>}</p>
          </div>
        </Link>
      </div>
    </div>
  );
}
