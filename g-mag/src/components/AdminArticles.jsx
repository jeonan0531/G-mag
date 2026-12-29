import { useState } from "react";
import { Link } from "react-router-dom";
import { articleUrl } from "../articlePaths";
import { draftKey, removeDraft } from "../lib/articleDraft";
import { formatViewCount } from "../lib/articleViews";
import { togglePublication } from "../services/admin";
import { deleteArticle } from "../services/articles";

export default function AdminArticles({ articles, reporters, me, busy, run }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [author, setAuthor] = useState("");
  const visible = articles.filter(post =>
    (!status || post.status === status) && (!author || post.reporter_id === author) &&
    (post.title + " " + post.author.name).toLowerCase().includes(search.trim().toLowerCase()));

  function remove(post) {
    if (!window.confirm("‘" + (post.title || "제목 없는 초안") + "’ 기사를 삭제하시겠습니까? 복구할 수 없습니다.")) return;
    run(async () => {
      await deleteArticle(post.id);
      removeDraft(draftKey(me.id, post.id));
    }, "기사를 삭제했습니다.");
  }

  return <>
    <div className="admin-fields admin-filters">
      <label>검색<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="제목 또는 기자명" /></label>
      <label>상태<select value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">전체</option><option value="draft">임시저장</option><option value="published">발행됨</option>
      </select></label>
      <label>작성 기자<select value={author} onChange={e => setAuthor(e.target.value)}>
        <option value="">전체 기자</option>
        {reporters.map(person => <option key={person.id} value={person.id}>{person.name} (@{person.username})</option>)}
      </select></label>
    </div>
    <div className="admin-heading"><strong>기사 {visible.length}편</strong></div>
    {!visible.length && <p className="desk-empty">조건에 맞는 기사가 없습니다.</p>}
    {visible.map(post => {
      const published = post.status === "published";
      const action = published ? "임시저장 전환" : "발행";
      const title = post.title.trim() || "제목 없는 초안";
      const viewLabel = (published || (post.viewCount ?? 0) > 0) ? formatViewCount(post.viewCount) : null;
      return <article className="admin-row" key={post.id} aria-label={title}>
        <div>
          <span className={"studio-badge " + post.status}>{published ? "발행됨" : "임시저장"}</span>
          <h2>{title}</h2>
          <div className="admin-meta">
            <span>{post.author.name}</span><span>{post.cohort || "기존"}</span><span>{post.category?.name || "분야 미지정"}</span>
            <time dateTime={post.published_at}>{published ? "발행일" : "발행 예정일"} {post.published_at}</time>
            {viewLabel && <span className="article-view-count">{viewLabel}</span>}
          </div>
        </div>
        <div className="studio-buttons">
          {published && <Link className="desk-action secondary compact"
            to={articleUrl({ id: post.id, legacyDirectory: post.legacy_directory ?? null })}>보기</Link>}
          <Link className="desk-action secondary compact" to={"/studio/edit/" + post.id}>수정</Link>
          <button className={"desk-action compact" + (published ? " secondary" : "")} disabled={busy} onClick={() => {
            if (window.confirm("‘" + title + "’ 기사에 " + action + " 작업을 진행하시겠습니까?")) {
              run(() => togglePublication(post), "기사 상태를 변경했습니다.");
            }
          }}>{action}</button>
          <button disabled={busy} className="desk-action danger compact" onClick={() => remove(post)}>삭제</button>
        </div>
      </article>;
    })}
  </>;
}
