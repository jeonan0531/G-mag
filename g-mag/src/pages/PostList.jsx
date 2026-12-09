import { useSearchParams } from "react-router-dom";
import { articleDirectory, articleUrl } from "../articlePaths";
import Container from "./Container.jsx";
import PreviewPost from "./PreviewPost.jsx";
import Title from "./Title";
import reporters from "./reporters.jsx";
import CategoryTabs from "../components/CategoryTabs";
import { ALL, filterByCategory, isCategoryId } from "../articleMeta";
import { categoryHeader } from "../categoryHeader";
import { trackEvent } from "../analytics";

export default function PostListPage() {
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
        {filterByCategory(reporters, category).map(post => (
          <PreviewPost
            key={articleUrl(post)}
            to={articleUrl(post)}
            title={post.title}
            meta={`${post.reporter} 기자 / ${post.date}`}
            bgImg={`./${articleDirectory(post)}/`}
            cohort={post.cohort}
          />
        ))}
      </Container>
    </>
  );
}
