import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { Avatar, Cohorts } from "../components/ReporterInfo";
import { fetchMyArticles, deleteArticle } from "../services/articles";
import { draftKey, removeDraft } from "../lib/articleDraft";
import { formatViewCount } from "../lib/articleViews";
import { requestError } from "../lib/requestError";
import { articleUrl } from "../articlePaths";
import { CATEGORIES } from "../articleMeta";

const filters = [["all", "전체"], ["draft", "임시저장"], ["published", "발행됨"]];

export default function Studio() {
  const { reporter } = useAuth();
  const { state } = useLocation();
  const [posts, setPosts] = useState(null);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState(state?.notice || "");

  useEffect(() => {
    let active = true;
    fetchMyArticles(reporter.id).then(
      rows => { if (active) setPosts(rows); },
      err => { if (active) setError(requestError(err)); }
    );
    return () => { active = false; };
  }, [reporter.id]);

  async function remove(post) {
    if (!window.confirm(`‘${post.title || "제목 없는 초안"}’ 기사를 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다.`)) return;
    setDeleting(post.id);
    setError("");
    setNotice("");
    try {
      await deleteArticle(post.id);
      removeDraft(draftKey(reporter.id, post.id));
      setPosts(current => current.filter(item => item.id !== post.id));
      setNotice("기사를 삭제했습니다.");
    } catch (err) {
      setError(requestError(err));
    } finally {
      setDeleting(null);
    }
  }

  const matching = key => (posts || []).filter(post => key === "all" || post.status === key);
  const visible = matching(filter);
  return <main className="desk studio">
    <div className="desk-kicker">Redaktion / Studio</div>
    <div className="studio-top">
      <h1>내 기사</h1>
      <Link className="desk-action" to="/studio/write">+ 새 글 쓰기</Link>
    </div>
    <div className="studio-account">
      <Avatar reporter={reporter} />
      <div className="studio-account-name">
        <Link to={`/reporter/${reporter.username}`}>{reporter.name} 기자</Link>
        <Cohorts reporter={reporter} />
      </div>
      <div className="studio-account-links">
        {reporter.role === "admin" && <Link className="desk-action secondary compact" to="/admin">관리</Link>}
        <Link className="desk-action secondary compact" to="/studio/profile">내 프로필 편집</Link>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p className="desk-success" role="status">{notice}</p>}
    {!posts && !error && <p className="desk-loading" role="status">기사를 불러오는 중입니다…</p>}
    {posts && <>
      <div className="desk-filters" role="group" aria-label="기사 상태">
        {filters.map(([key, label]) => <button key={key} aria-pressed={filter === key}
          onClick={() => setFilter(key)}>{label} {matching(key).length}</button>)}
      </div>
      {!posts.length ? <div className="desk-empty">
        <p><strong>해당하는 기사가 없습니다.</strong>서버에 임시저장한 초안과 발행한 기사가 여기에 표시됩니다.</p>
        <Link className="desk-action secondary" to="/studio/write">첫 기사 쓰기</Link>
      </div> : !visible.length && <p className="desk-empty">해당하는 기사가 없습니다.</p>}
      {visible.map(post => {
        const image = post.thumbnail_image_url || post.cover_image_url;
        const published = post.status === "published";
        const url = articleUrl({ id: post.id, legacyDirectory: post.legacy_directory ?? null });
        const viewLabel = (published || (post.viewCount ?? 0) > 0) ? formatViewCount(post.viewCount) : null;
        return <article key={post.id} className="studio-item">
          {image ? <img src={image} loading="lazy" alt="" /> : <span className="studio-placeholder" aria-hidden="true">G</span>}
          <div>
            <span className={`studio-badge ${post.status}`}>{published ? "발행됨" : "임시저장"}</span>
            <h2>{post.title.trim() || "제목 없는 초안"}</h2>
            <small>{CATEGORIES.find(c => c.id === post.category_id)?.name || "분야 미지정"} · <time dateTime={post.published_at}>{published ? "발행일" : "발행 예정일"} {post.published_at}</time>{viewLabel && <>{" "}<span className="article-view-count">· {viewLabel}</span></>}</small>
          </div>
          <div className="studio-item-actions">
            {published && <Link className="desk-action secondary compact" to={url}>보기</Link>}
            <Link className="desk-action secondary compact" to={`/studio/edit/${post.id}`}>수정</Link>
            <button className="desk-action danger compact" disabled={deleting !== null} onClick={() => remove(post)}>삭제</button>
          </div>
        </article>;
      })}
    </>}
  </main>;
}
