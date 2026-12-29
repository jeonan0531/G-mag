import Container from "./Container";
import PreviewPost from "./PreviewPost";
import Title from "./Title";
import { Link } from "react-router-dom";
import { leeInterview } from "./이군호/1/interview";
import { jangInterview } from "./장채홍/1/interview";
import "./Exchange.css";

export default function ExchangePage() {
  return (
    <>
      <Title
        title="Erfahrungsberichte"
        subtitle="충남대학교 독어독문학과 사람들의 이야기"
        heading="site-heading"
        className="exchange-heading"
      />

      <main className="exchange-list" lang="ko">
        <Container>
          <PreviewPost
            to={jangInterview.path}
            title={jangInterview.title}
            meta={jangInterview.byline}
            bgImg="./장채홍/1/"
          />
          <PreviewPost
            to={leeInterview.path}
            title={leeInterview.title}
            meta={leeInterview.byline}
            bgImg="./이군호/1/"
          />
          <PreviewPost
            to="/post/최장훈/1"
            title="18학번 최장훈 선배의 교환학생 후기"
            meta="전우빈, 신정환 · 2023-09-24"
            bgImg="./최장훈/1/"
          />
          <PreviewPost
            to="/post/박채은/1"
            title="19학번 박채은 선배의 교환학생 인터뷰"
            meta="전우빈, 신정환 · 2023-09-18"
            bgImg="./박채은/1/"
          />
          <div className="col-12 d-flex justify-content-end mb-4">
            <Link className="btn btn-primary" to="/postlist">
              독일에 대한 다양한 정보가 궁금하다면? →
            </Link>
          </div>
        </Container>
      </main>
    </>
  );
}
