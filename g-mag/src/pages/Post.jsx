import Title from "./Title";
import React, { Suspense, useEffect, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import reporters from "./reporters";
import { articleDirectory, findArticle } from "../articlePaths";
import RelatedArticles from "./RelatedArticles";
import "../article.css";

export default function PostPage() {
  const params = useParams();
  const post = findArticle(reporters, params);
  const directory = post ? articleDirectory(post) : null;
  const Content = useMemo(() => directory
    ? React.lazy(() => import(`./${directory}/Content`)) : null, [directory]);
  useEffect(() => {
    if (!post) document.title = "기사를 찾을 수 없습니다 | German Magazine";
  }, [post]);
  if (!post) return <>
    <Title title="기사를 찾을 수 없습니다" subtitle="기사 주소를 다시 확인해 주세요." />
    <main className="container text-center mb-5"><Link to="/postlist">전체 기사 목록으로 돌아가기</Link></main>
  </>;
  return <>
    <Title image={`./${directory}/`} title={post.title}
      subtitle={post.cohort ? `${post.cohort} · ${post.reporter} 기자 · ${post.date}` : post.date}
      className={post.cohort ? "cohort-heading" : ""} />
    <main className="container px-4 px-lg-5">
      <div className="row gx-4 gx-lg-5 justify-content-center">
        <div className={`col-md-10 col-lg-8 col-xl-7${post.cohort ? "" : " legacy-article"}`}>
          <Suspense fallback={<p role="status">기사를 불러오는 중입니다…</p>}>
            <Content />
            <RelatedArticles post={post} />
          </Suspense>
        </div>
      </div>
    </main>
  </>;
}
