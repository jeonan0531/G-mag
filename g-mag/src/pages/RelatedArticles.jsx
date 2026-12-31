import { Link } from "react-router-dom";
import { articleDirectory, articleUrl } from "../articlePaths";
import defaultMeta, { getArticleMeta, relatedArticles } from "../articleMeta";
import { trackEvent } from "../analytics";
import { ArticleByline, CategoryBadge } from "../components/ArticleInfo";
import { articleImage } from "./articleImage";
import reporters from "./reporters";

// End of an article: its tags as searches and up to three articles to read next.
export default function RelatedArticles({ post, posts = reporters, data = defaultMeta }) {
  const meta = getArticleMeta(post, data);
  if (!meta) return null;
  const related = relatedArticles(post, posts, data);
  const from = articleDirectory(post);

  return (
    <section className="article-end">
      <p className="article-tags">
        {meta.tags.map(tag => <Link key={tag} to={`/postlist?q=${encodeURIComponent(tag)}`}>#{tag}</Link>)}
      </p>
      {related.length > 0 && <>
        <h2 className="article-end__heading">이어서 읽기</h2>
        <ul className="related-list">
          {related.map((next, index) => (
            <li key={articleUrl(next)}>
              <Link className="related-card" to={next.url ?? articleUrl(next)}
                onClick={() => trackEvent("related_article_click",
                  { from_article: from, to_article: articleDirectory(next), position: index + 1 })}>
                <div className="related-card__text">
                  <CategoryBadge category={getArticleMeta(next, data)?.category} />
                  <h3>{next.title}</h3>
                  <p className="article-byline"><ArticleByline post={next} /></p>
                </div>
                <img src={articleImage(next)} alt="" loading="lazy" />
              </Link>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
