import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { Avatar, Cohorts, linkLabels } from "../components/ReporterInfo";
import { safeLink } from "../lib/safeLinks";
import useReporters from "../hooks/useReporters";
import { reporterRedirectPath } from "../services/reporters";
import PreviewPost from "./PreviewPost";

export default function ReporterProfile() {
  const { username } = useParams();
  const { search, hash } = useLocation();
  const canonical = reporterRedirectPath(username);
  const { reporter, loading, error } = useReporters(canonical ? null : username);
  if (canonical) return <Navigate replace to={{ pathname: canonical, search, hash }} />;
  if (loading) return <main className="desk-status" role="status">기자 프로필을 불러오는 중입니다…</main>;
  if (!reporter) return <main className="desk">
    <div className="desk-kicker">{error ? "Redaktion" : "404"}</div>
    <h1>{error ? "프로필을 불러오지 못했습니다" : "기자를 찾을 수 없습니다"}</h1>
    <Link className="desk-action secondary" to="/reporters">기자 목록으로 돌아가기</Link>
  </main>;
  const links = Object.entries(reporter.links || {})
    .map(([key, value]) => [key, safeLink(value)]).filter(([, url]) => url);
  return <main className="desk">
    <Link className="desk-back" to="/reporters">← 기자 목록</Link>
    <section className="desk-panel desk-person reporter-intro">
      <Avatar reporter={reporter} />
      <div>
        <Cohorts reporter={reporter} />
        <h1>{reporter.name} 기자</h1>
        {reporter.bio && <p>{reporter.bio}</p>}
        {links.length > 0 && <div className="reporter-links">
          {links.map(([key, url]) => <a key={key} href={url} target="_blank" rel="noopener noreferrer">
            {linkLabels.get(key) || key} <span aria-hidden="true">↗</span>
          </a>)}
        </div>}
      </div>
    </section>
    <h2 className="reporter-heading">작성 기사 <span>{reporter.articleCount}</span></h2>
    {!reporter.articleCount && <p className="desk-empty">아직 발행된 기사가 없습니다.</p>}
    <div className="row reporter-posts">
      {reporter.articles.map(post => <PreviewPost key={post.url} post={post} />)}
    </div>
  </main>;
}
