import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { fetchAllArticlesForAdmin, fetchAllReportersForAdmin, fetchAllSeriesForAdmin } from "../services/admin";
import { requestError } from "../lib/requestError";
import AdminReporters, { Credentials } from "../components/AdminReporters";
import AdminArticles from "../components/AdminArticles";
import AdminSeries from "../components/AdminSeries";
import "../admin.css";

const tabs = [
  ["reporters", "기자 관리", AdminReporters],
  ["articles", "전체 기사 관리", AdminArticles],
  ["series", "연작 관리", AdminSeries],
];

async function load() {
  const [reporters, articles, series] = await Promise.all([
    fetchAllReportersForAdmin(), fetchAllArticlesForAdmin(), fetchAllSeriesForAdmin(),
  ]);
  return { reporters, articles, series };
}

export default function Admin() {
  const { reporter } = useAuth();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("reporters");
  const [credentials, setCredentials] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const feedback = useRef(null);
  const Panel = tabs.find(([id]) => tab === id)[2];

  useEffect(() => {
    let active = true;
    setBusy(true);
    load().then(result => {
      if (!active) return;
      const current = result.reporters.find(person => person.id === reporter.id);
      if (!current?.is_active || current.role !== "admin" || current.must_change_password) {
        setCredentials(null);
        setData(null);
        setError("운영진 권한을 확인한 후 다시 로그인해 주세요.");
      } else if (result.articles.some(post => !post.author)) {
        setError("기사의 작성자 정보를 확인할 수 없습니다. 목록을 새로고침해 주세요.");
      } else {
        setData(result);
      }
    }, err => {
      if (active) setError("목록을 갱신하지 못했습니다. " + requestError(err));
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [version, reporter.id]);

  function refresh() {
    setError("");
    setVersion(value => value + 1);
  }

  async function run(work, message) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await work();
      setNotice(message);
      refresh();
    } catch (err) {
      setError(/[가-힣]/.test(err.message) ? err.message : requestError(err));
      setBusy(false);
    }
    feedback.current?.focus();
  }

  return <main className="desk admin">
    <div className="desk-kicker">Redaktion / Admin</div>
    <div className="studio-top">
      <h1>매거진 관리</h1>
      <Link className="desk-action secondary" to="/studio">스튜디오로 돌아가기</Link>
    </div>
    <div className="desk-filters" role="group" aria-label="관리 메뉴">
      {tabs.map(([id, label]) => <button key={id} disabled={busy} aria-pressed={tab === id}
        onClick={() => { setTab(id); setError(""); setNotice(""); }}>{label}</button>)}
    </div>
    <div tabIndex={-1} ref={feedback} className="admin-feedback">
      {error && <div role="alert"><span>{error}</span> <button className="desk-action secondary compact" onClick={refresh}
        disabled={busy}>목록 새로고침</button></div>}
      {(notice || (busy && !error)) && <p className={notice ? "desk-success" : "desk-loading"} role="status">
        {notice || "처리 중…"}
        {notice && busy && <span className="admin-refreshing"><span>목록 갱신 중…</span></span>}
      </p>}
    </div>
    {credentials && <Credentials result={credentials} onDismiss={() => setCredentials(null)} />}
    {data && <Panel {...data} me={reporter} busy={busy} run={run}
      credentialsOpen={!!credentials} onIssue={setCredentials} />}
  </main>;
}
