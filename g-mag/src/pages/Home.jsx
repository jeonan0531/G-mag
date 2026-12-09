import { useState } from "react";
import { articleDirectory, articleUrl } from "../articlePaths";
import { Link } from "react-router-dom";
import PreviewPost from "./PreviewPost";
import Title from "./Title";
import Container from "./Container";
import reporters from "./reporters";
import CategoryTabs from "../components/CategoryTabs";
import { ALL, filterByCategory } from "../articleMeta";
import { categoryHeader } from "../categoryHeader";
import { trackEvent } from "../analytics";

export default function HomePage() {
  // The home tab lives in component state only; the address (and page views) stay unchanged.
  const [category, setCategory] = useState(ALL);
  const header = categoryHeader(category);
  const selectCategory = id => {
    setCategory(id);
    trackEvent("category_select", { category_id: id, page_type: "home" });
  };

  return (
    <>
      <Title title="GermanMagazine" subtitle={header.subtitle} heading="site-heading"
        backgroundUrl={header.backgroundUrl} className="masthead--with-tabs" />
      <CategoryTabs selected={category} onSelect={selectCategory} />
      <Container>
        <div className="col-12 d-flex justify-content-center mb-4">
          <Link className="btn text-uppercase btn-lg custom-button" to="/quiz">
            <i className="fas fa-graduation-cap mr-2" aria-hidden="true"></i>
            🔔도전! 독문벨 준비하러가기!📖
            <i className="fas fa-graduation-cap mr-2" aria-hidden="true"></i>
          </Link>
        </div>
        {filterByCategory(reporters, category).slice(0, 9).map(post => (
          <PreviewPost key={articleUrl(post)} to={articleUrl(post)} title={post.title}
            meta={`${post.reporter} 기자 / ${post.date}`}
            bgImg={`./${articleDirectory(post)}/`} cohort={post.cohort} />
        ))}
        <div className="col-12 d-flex justify-content-end mb-4">
          {category === ALL ? (
            <Link className="btn btn-primary text-uppercase" to="/postlist">
              더 많은 글이 궁금하다면? →
            </Link>
          ) : (
            <Link className="btn btn-primary text-uppercase" to={`/postlist?category=${category}`}>
              이 분야 기사 더 보기 →
            </Link>
          )}
        </div>
      </Container>
    </>
  );
}
