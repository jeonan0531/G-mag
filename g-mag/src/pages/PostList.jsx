import { useSearchParams } from "react-router-dom";
import Container from "./Container.jsx";
import PreviewPost from "./PreviewPost.jsx";
import Title from "./Title";
import useArticles from "../hooks/useArticles";
import CategoryTabs from "../components/CategoryTabs";
import { ALL, filterByCategory, isCategoryId } from "../articleMeta";
import { categoryHeader } from "../categoryHeader";
import { trackEvent } from "../analytics";

export default function PostListPage() {
  const { posts, loading, error } = useArticles();
  const [searchParams, setSearchParams] = useSearchParams();
  const param = searchParams.get("category");
  const category = isCategoryId(param) ? param : ALL;
  const header = categoryHeader(category);
  // Replace instead of push: tabs are a filter, so Back leaves the list rather than stepping through tabs.
  const selectCategory = id => {
    // Keep other parameters (utm_*, fbclid, ga) so the change stays a category-only filter change.
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (id === ALL) next.delete("category"); else next.set("category", id);
      return next;
    }, { replace: true });
    trackEvent("category_select", { category_id: id, page_type: "postlist" });
  };

  return (
    <>
      <Title title="GermanMagazine" subtitle={header.subtitle} heading="site-heading"
        backgroundUrl={header.backgroundUrl} className="masthead--with-tabs" />
      <CategoryTabs selected={category} onSelect={selectCategory} />
      <Container>
        {loading && <p role="status">기사를 불러오는 중입니다…</p>}
        {error && <p role="alert">기사를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>}
        {filterByCategory(posts, category).map(post => (
          <PreviewPost key={post.url} post={post} />
        ))}
      </Container>
    </>
  );
}
