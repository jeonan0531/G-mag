import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import Container from "./Container.jsx";
import PreviewPost from "./PreviewPost.jsx";
import Title from "./Title";
import useArticles from "../hooks/useArticles";
import CategoryTabs from "../components/CategoryTabs";
import { ALL, filterByCategory, isCategoryId } from "../articleMeta";
import { categoryHeader } from "../categoryHeader";
import { trackEvent } from "../analytics";
import "./PostList.css";

function searchArticles(posts, category, query, sort) {
  const keywords = query.trim().toLowerCase().split(/\s+/)
    .map(word => word.replace(/^#+/, "")).filter(Boolean);
  const matches = filterByCategory(posts, category).filter(post => {
    if (!keywords.length) return true;
    const text = [post.title, ...post.tags, `${post.reporter} 기자`, post.cohort].join(" ").toLowerCase();
    return keywords.every(word => text.includes(word));
  });
  // Both catalogs are newest first. Stable sorting preserves that order for ties.
  if (sort === "views") matches.sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
  return matches;
}

export default function PostListPage() {
  const { posts, loading, error } = useArticles();
  const [searchParams, setSearchParams] = useSearchParams();
  const input = useRef(null);
  const param = searchParams.get("category");
  const category = isCategoryId(param) ? param : ALL;
  const query = searchParams.get("q") || "";
  const hasViews = posts.some(post => post.viewCount != null);
  const sort = hasViews && searchParams.get("sort") === "views" ? "views" : "latest";
  const header = categoryHeader(category);
  const results = searchArticles(posts, category, query, sort);

  useEffect(() => {
    if (loading || error || hasViews || searchParams.get("sort") !== "views") return;
    const next = new URLSearchParams(searchParams);
    next.delete("sort");
    setSearchParams(next, { replace: true });
  }, [loading, error, hasViews, searchParams, setSearchParams]);

  function updateFilters(changes) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  function selectCategory(id) {
    updateFilters({ category: id === ALL ? "" : id });
    trackEvent("category_select", { category_id: id, page_type: "postlist" });
  }

  function clearSearch(resetAll = false) {
    updateFilters(resetAll ? { category: "", q: "", sort: "" } : { q: "" });
    input.current.focus();
  }

  return (
    <>
      <Title title="GermanMagazine" subtitle={header.subtitle} heading="site-heading"
        backgroundUrl={header.backgroundUrl} className="masthead--with-tabs" />
      <CategoryTabs selected={category} onSelect={selectCategory} />
      <Container>
        <div className="article-filters" role="search">
          <div className="article-search">
            <i className="fas fa-magnifying-glass" aria-hidden="true" />
            <input type="search" ref={input} aria-label="기사 검색" placeholder="제목, 태그, 기자명, 기수 검색"
              value={query} onChange={event => updateFilters({ q: event.target.value })} />
            {query && <button type="button" aria-label="검색어 지우기" onClick={() => clearSearch()}>×</button>}
          </div>
          <select aria-label="기사 정렬" value={sort} className="form-select"
            onChange={event => updateFilters({ sort: event.target.value === "views" ? "views" : "" })}>
            <option value="latest">최신순</option>
            {hasViews && <option value="views">조회수순</option>}
          </select>
          {!loading && !error && <div className="article-result-count" aria-live="polite">기사 {results.length}건</div>}
        </div>
        {loading ? <p className="page-loading" role="status">기사를 불러오는 중입니다…</p>
          : error ? <p role="alert">기사를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
          : <>
            {results.length === 0 && <div className="article-empty">
              <p>조건에 맞는 기사가 없습니다.</p>
              <button type="button" className="btn btn-primary" onClick={() => clearSearch(true)}>조건 초기화</button>
            </div>}
            {results.map(post => <PreviewPost key={post.url} post={post} />)}
          </>}
      </Container>
    </>
  );
}
