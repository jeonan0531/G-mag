import { articleDirectory, articleUrl } from "../articlePaths";
import { Link } from "react-router-dom";
import PreviewPost from "./PreviewPost";
import Title from "./Title";
import Container from "./Container";
import reporters from "./reporters";

export default function HomePage() {
  return (
    <>
      <Title title="GermanMagazine" subtitle="충남대학교 독어독문학과 웹메거진 동아리" heading="site-heading" />
      <Container>
        <div className="col-12 d-flex justify-content-center mb-4">
          <Link className="btn text-uppercase btn-lg custom-button" to="/quiz">
            <i className="fas fa-graduation-cap mr-2" aria-hidden="true"></i>
            🔔도전! 독문벨 준비하러가기!📖
            <i className="fas fa-graduation-cap mr-2" aria-hidden="true"></i>
          </Link>
        </div>
        {reporters.slice(0, 9).map(post => (
          <PreviewPost key={articleUrl(post)} to={articleUrl(post)} title={post.title}
            meta={`${post.reporter} 기자 / ${post.date}`}
            bgImg={`./${articleDirectory(post)}/`} cohort={post.cohort} />
        ))}
        <div className="col-12 d-flex justify-content-end mb-4">
          <Link className="btn btn-primary text-uppercase" to="/postlist">
            더 많은 글이 궁금하다면? →
          </Link>
        </div>
      </Container>
    </>
  );
}
