import Title from "./Title";
import React, { Suspense, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import useArticles from "../hooks/useArticles";
import SeriesNav from "../components/SeriesNav";
import ShareButton from "../components/ShareButton";
import ViewCount from "../components/ViewCount";
import { CategoryBadge } from "../components/ArticleInfo";
import { getArticleMeta } from "../articleMeta";
import { readingMinutes } from "../lib/articleText";
import { recordArticleView } from "../lib/articleViews";
import { sanitizeHtml } from "../lib/sanitizeHtml";
import RelatedArticles from "./RelatedArticles";
import "../article.css";

export default function PostPage() {
  const params = useParams();
  const { pathname, search, hash } = useLocation();
  const { post, posts, loading, error } = useArticles(params);
  const [recordedView, setRecordedView] = useState(null);
  const directory = post?.isLegacyStatic ? post.legacyDirectory : null;
  const redirecting = Boolean(!params.name && post?.legacyDirectory && pathname !== post.url);
  const Content = useMemo(() => directory
    ? React.lazy(() => import(`./${directory}/Content`)) : null, [directory]);
  // Static fallback articles are code modules without measurable HTML.
  const minutes = useMemo(() => readingMinutes(post?.contentHtml), [post]);
  useEffect(() => {
    if (!post && !loading) document.title = error
      ? "기사를 불러오지 못했습니다 | German Magazine"
      : "기사를 찾을 수 없습니다 | German Magazine";
  }, [post, loading, error]);
  useEffect(() => {
    if (!post || post.isLegacyStatic || redirecting || post.viewCount == null) return;
    let active = true;
    recordArticleView(post.id).then(count => {
      if (active && count !== null) setRecordedView({ id: post.id, count });
    });
    return () => { active = false; };
  }, [post, redirecting]);
  if (loading || error) return <>
    <Title title={error ? "기사를 불러오지 못했습니다" : undefined} />
    <main className={`container text-center mb-5${loading ? " page-loading" : ""}`} role={loading ? "status" : "alert"}>
      {loading ? "기사를 불러오는 중입니다…" : <>
        <p>기사를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        <Link to="/postlist">전체 기사 목록으로 돌아가기</Link>
      </>}
    </main>
  </>;
  if (!post) return <>
    <Title title="기사를 찾을 수 없습니다" subtitle="기사 주소를 다시 확인해 주세요." />
    <main className="container text-center mb-5"><Link to="/postlist">전체 기사 목록으로 돌아가기</Link></main>
  </>;
  if (redirecting) {
    return <Navigate replace to={{ pathname: post.url, search, hash }} />;
  }
  const displayedViews = recordedView?.id === post.id
    ? Math.max(recordedView.count, post.viewCount ?? 0)
    : post.viewCount;
  return <>
    <Title image={directory ? `./${directory}/` : undefined} backgroundUrl={post.coverImageUrl} title={post.title}
      eyebrow={<CategoryBadge category={getArticleMeta(post)?.category} linked />}
      subtitle={<>{post.cohort && `${post.cohort} · `}
        <Link className="reporter-byline" to={`/reporter/${post.reporterUsername}`}>{post.reporter} 기자</Link>
        {" · "}<span className="article-meta-date">{post.date}</span>
        {displayedViews != null && <>{" "}<ViewCount count={displayedViews} separator /></>}
        {minutes !== null && <>{" · "}<span className="article-reading-time">약 {minutes}분 읽기</span></>}</>}
      className={post.cohort ? "cohort-heading" : ""} />
    <main className="container px-4 px-lg-5">
      <div className="row gx-4 gx-lg-5 justify-content-center">
        <div className={`col-md-10 col-lg-8 col-xl-7${directory && !post.cohort ? " legacy-article" : ""}`}>
          <Suspense fallback={<p role="status">기사를 불러오는 중입니다…</p>}>
            {Content ? <Content /> : (
              <article className="article-body" dangerouslySetInnerHTML={{ __html: sanitizeHtml(post.contentHtml) }} />
            )}
            <SeriesNav key={post.url} seriesInfo={post.seriesInfo} />
            <ShareButton key={`share-${post.url}`} />
            <RelatedArticles post={post} posts={posts} />
          </Suspense>
        </div>
      </div>
    </main>
  </>;
}
