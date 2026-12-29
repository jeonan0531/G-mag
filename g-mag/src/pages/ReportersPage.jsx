import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar, Cohorts } from "../components/ReporterInfo";
import Title from "./Title";
import useReporters from "../hooks/useReporters";

export default function Reporters() {
  const { reporters = [], loading, error } = useReporters();
  const [filter, setFilter] = useState("");
  const labels = new Set(reporters.flatMap(person => person.cohorts || []));
  const hasEarlier = labels.delete("기존");
  const cohorts = [...labels]
    .sort((a, b) => b.localeCompare(a, "ko", { numeric: true }));
  if (hasEarlier) cohorts.push("기존");
  const visible = reporters.filter(person => !filter || person.cohorts.includes(filter));

  return <>
    <Title
      title="젊은 매거진 기자단"
      subtitle="「젊은(German) 매거진」을 만드는 기자들입니다."
      heading="page-heading"
    />
    <main className="desk reporters-page">
      {loading ? <p className="desk-loading" role="status">기자단을 불러오는 중입니다…</p>
        : error ? <p role="alert">기자 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        : <>
          <div className="desk-filters" role="group" aria-label="활동 기수">
            {["", ...cohorts].map(value =>
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {value === "기존" ? "이전 기수" : value || "전체"}
              </button>)}
            <span aria-live="polite">{visible.length}명</span>
          </div>
          <div className="reporter-grid">
            {visible.map(person => <Link key={person.id} to={`/reporter/${person.username}`} className="reporter-card">
              <div className="desk-person">
                <Avatar reporter={person} />
                <div><h2>{person.name}</h2><Cohorts reporter={person} /></div>
              </div>
              {person.bio && <p>{person.bio}</p>}
              <div className="reporter-count">기사 {person.articleCount}편 <span aria-hidden="true">→</span></div>
            </Link>)}
          </div>
        </>}
    </main>
  </>;
}
