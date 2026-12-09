import { articleDirectory, articleUrl } from "../articlePaths";
import defaultMeta, { getArticleMeta, relatedArticles } from "../articleMeta";
import { trackEvent } from "../analytics";
import PreviewPost from "./PreviewPost";
import reporters from "./reporters";

// End of an article: its tags (plain text, not links) and up to three articles to read next.
export default function RelatedArticles({ post, posts = reporters, data = defaultMeta }) {
  const meta = getArticleMeta(post, data);
  if (!meta) return null;
  const related = relatedArticles(post, posts, data);
  const from = articleDirectory(post);

  return (
    <section className="article-end">
      <p className="article-tags">{meta.tags.map(tag => <span key={tag}>#{tag}</span>)}</p>
      {related.length > 0 && <>
        <h2 className="article-end__heading">이어서 읽기</h2>
        <div className="row">
          {related.map((next, index) => (
            <PreviewPost key={articleUrl(next)} to={articleUrl(next)} title={next.title}
              meta={`${next.reporter} 기자 / ${next.date}`}
              bgImg={`./${articleDirectory(next)}/`} cohort={next.cohort}
              onClick={() => trackEvent("related_article_click",
                { from_article: from, to_article: articleDirectory(next), position: index + 1 })} />
          ))}
        </div>
      </>}
    </section>
  );
}
