import { useState } from "react";
import { createSeries, updateSeries, deleteSeries } from "../services/admin";

function SeriesForm({ group, articles, names, save, cancel, busy }) {
  const [ids, setIds] = useState(group.articleIds);
  const [title, setTitle] = useState(group.title || "");

  function move(index, delta) {
    const next = ids.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    setIds(next);
  }

  return <form className="admin-box" onSubmit={event => {
    event.preventDefault();
    save(title, ids);
  }}>
    <div className="admin-fields">
      <label>연작 제목<input required value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>발행 기사 추가<select value="" onChange={event => setIds([...ids, Number(event.target.value)])}>
        <option value="" disabled>추가할 기사 선택</option>
        {articles.filter(post => post.status === "published" && !ids.includes(post.id))
          .map(post => <option value={post.id} key={post.id}>{names.get(post.id)}</option>)}
      </select></label>
    </div>
    <ol>
      {ids.map((id, index) => <li key={id}>
        <div className="admin-member">
          <span>{names.get(id)}</span>
          <div className="studio-buttons">
            <button type="button" disabled={!index} onClick={() => move(index, -1)}>위</button>
            <button type="button" disabled={index === ids.length - 1} onClick={() => move(index, 1)}>아래</button>
            <button type="button" onClick={() => setIds(ids.filter(key => key !== id))}>제거</button>
          </div>
        </div>
      </li>)}
    </ol>
    <div className="studio-buttons">
      <button type="button" disabled={busy} onClick={cancel}>취소</button>
      <button className="desk-action" disabled={busy || !ids.length || !title.trim()}>연작 저장</button>
    </div>
  </form>;
}

export default function AdminSeries({ series, articles, run, busy }) {
  const [editing, setEditing] = useState(null);
  const names = new Map(articles.map(post => [
    post.id, (post.status === "draft" ? "[임시저장] " : "") + (post.title || "제목 없는 초안") + " · " + post.author.name,
  ]));
  function save(title, ids) {
    run(async () => {
      if (editing.id != null) await updateSeries(editing.id, title, ids, editing.articleIds);
      else await createSeries(title, ids);
      setEditing(null);
    }, "연작을 저장했습니다.");
  }
  const form = editing && <SeriesForm group={editing} names={names} articles={articles} busy={busy}
    cancel={() => setEditing(null)} save={save} />;

  return <>
    <div className="admin-heading">
      <strong>연작 {series.length}개</strong>
      <button className="desk-action" disabled={busy || !!editing}
        onClick={() => setEditing({ articleIds: [] })}>+ 새 연작 만들기</button>
    </div>
    {editing && editing.id == null && form}
    {series.map(group => <section className="admin-row" key={group.id}>
      {editing?.id === group.id ? form : <>
        <div>
          <h2>{group.title || "제목 없는 연작"}</h2>
          <ol>{group.articleIds.map(id => <li key={id}>{names.get(id)}</li>)}</ol>
        </div>
        <div className="studio-buttons">
          <button disabled={busy || !!editing} onClick={() => setEditing(group)}>연작 수정</button>
          <button className="danger" disabled={busy || !!editing} onClick={() => {
            if (window.confirm("연작을 삭제하시겠습니까? 기사는 그대로 유지됩니다.")) {
              run(() => deleteSeries(group.id), "연작을 삭제했습니다.");
            }
          }}>연작 삭제</button>
        </div>
      </>}
    </section>)}
  </>;
}
