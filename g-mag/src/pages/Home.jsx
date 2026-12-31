import { useState } from "react";
import { Link } from "react-router-dom";
import PreviewPost from "./PreviewPost";
import Title from "./Title";
import { articleImage } from "./articleImage";
import useArticles from "../hooks/useArticles";
import useArticleSummary from "../hooks/useArticleSummary";
import { useHistoryEntry, useHomeVisit } from "../hooks/useHomeVisit";
import CategoryTabs from "../components/CategoryTabs";
import { ArticleByline, CategoryBadge } from "../components/ArticleInfo";
import { ALL, CATEGORIES, getArticleMeta } from "../articleMeta";
import { categoryHeader } from "../categoryHeader";
import { formatViewCount } from "../lib/articleViews";
import { trackEvent } from "../analytics";
import "../home.css";

function FeaturedArticle({ post, onShuffle }) {
  const { loading, lead, minutes } = useArticleSummary(post);
  const [shuffled, setShuffled] = useState(false);
  return (
    <section className="page-frame" aria-label="대표 기사">
      <article className="home-hero">
        <div className="home-hero__image"><img key={post.url} src={articleImage(post)} alt={post.title} /></div>
        <div className="home-hero__text">
          <CategoryBadge category={getArticleMeta(post)?.category} />
          <h2><Link to={post.url}>{post.title}</Link></h2>
          {(loading || lead) && <p className="home-hero__lead" aria-busy={loading}>{lead}</p>}
          <p className="article-byline"><ArticleByline post={post} minutes={minutes} /></p>
          <div className="home-hero__actions">
            <span className="home-hero__go" aria-hidden="true">기사 읽기 →</span>
            {onShuffle && <button type="button" className="home-refresh" onClick={() => { setShuffled(true); onShuffle(); }}>
              <span aria-hidden="true">↻</span> 다른 기사
            </button>}
          </div>
          <span className="visually-hidden" aria-live="polite">{shuffled && `대표 기사가 바뀌었습니다: ${post.title}`}</span>
        </div>
      </article>
    </section>
  );
}

function HomeCards({ posts }) {
  return <div className="home-cards">
    {posts.map(post => <PreviewPost key={post.url} post={post} heading="h3" column="" />)}
  </div>;
}

function RecommendedArticles({ posts, label, onRefresh }) {
  const [refreshed, setRefreshed] = useState(false);
  return (
    <section className="page-frame home-section" aria-labelledby="home-recommended-title">
      <div className="home-section-header">
        <h2 className="home-heading" id="home-recommended-title">{label}오늘의 추천 기사</h2>
        {onRefresh && <button type="button" className="home-refresh" onClick={() => { setRefreshed(true); onRefresh(); }}>
          <span aria-hidden="true">↻</span> 다른 추천
        </button>}
      </div>
      <HomeCards posts={posts} />
      <span className="visually-hidden" aria-live="polite">
        {refreshed && `추천 기사가 바뀌었습니다: ${posts.map(post => post.title).join(", ")}`}
      </span>
    </section>
  );
}

function PopularArticles({ posts, label }) {
  // The catalog is newest first, and stable sorting keeps that order for ties.
  const top = posts.filter(post => post.viewCount != null).sort((a, b) => b.viewCount - a.viewCount).slice(0, 3);
  // One article, or articles nobody has read yet, make no ranking.
  if (posts.length < 2 || !top[0]?.viewCount) return null;
  return (
    <section className="home-top" aria-labelledby="home-top-title">
      <div className="page-frame">
        <h2 className="home-heading" id="home-top-title">{label}많이 읽힌 기사 TOP 3</h2>
        <ol>
          {top.map((post, index) => <li key={post.url}>
            <span className="home-top__number" aria-hidden="true">0{index + 1}</span>
            <div>
              <p className="home-top__category">{CATEGORIES.find(({ id }) => id === getArticleMeta(post)?.category)?.name}</p>
              <h3><Link to={post.url}>{post.title}</Link></h3>
              <p className="article-byline"><span>{post.reporter} 기자</span>{" "}<span>{formatViewCount(post.viewCount)}</span></p>
            </div>
          </li>)}
        </ol>
      </div>
    </section>
  );
}

function HomeVisit({ entry, posts, loading, error }) {
  const { category, inCategory, featured, latest, recommended, selectCategory, shuffle, recommendMore } = useHomeVisit(entry, posts);
  const header = categoryHeader(category);
  const empty = !loading && !error && !inCategory.length;
  const label = category === ALL ? "" : `${CATEGORIES.find(({ id }) => id === category).name} `;
  const chooseCategory = id => {
    selectCategory(id);
    trackEvent("category_select", { category_id: id, page_type: "home" });
  };

  return (
    <>
      <Title title="GermanMagazine" subtitle={header.subtitle} heading="site-heading"
        backgroundUrl={header.backgroundUrl} className="masthead--with-tabs" />
      <CategoryTabs selected={category} onSelect={chooseCategory} />
      <main>
        {loading && <p className="page-frame page-loading" role="status">기사를 불러오는 중입니다…</p>}
        {error && <p className="page-frame" role="alert">기사를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>}
        {empty && <p className="page-frame home-empty">아직 등록된 기사가 없습니다.</p>}
        {featured && <FeaturedArticle key={category} post={featured} onShuffle={shuffle} />}
        {latest.length > 0 && <section className="page-frame home-section" aria-labelledby="home-latest-title">
          <h2 className="home-heading" id="home-latest-title">{label}최신 기사</h2>
          <HomeCards posts={latest} />
        </section>}
        {recommended.length > 0 && <RecommendedArticles key={`${category}-recommended`} posts={recommended} label={label} onRefresh={recommendMore} />}
        <PopularArticles posts={inCategory} label={label} />
        <div className="page-frame home-more">
          {category === ALL || empty
            ? <Link className="btn btn-primary" to="/postlist">더 많은 글이 궁금하다면? →</Link>
            : <Link className="btn btn-primary" to={`/postlist?category=${category}`}>이 분야 기사 더 보기 →</Link>}
        </div>
      </main>
    </>
  );
}

export default function HomePage() {
  const { posts, loading, error } = useArticles();
  const entry = useHistoryEntry();
  // Neighbouring history entries can both be the home page, so each one gets its own state.
  return <HomeVisit key={entry} entry={entry} posts={posts} loading={loading} error={error} />;
}
