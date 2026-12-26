import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import ArticleEditor from "../components/ArticleEditor";
import ArticleMetadata from "../components/ArticleMetadata";
import { articleConflict, createArticle, updateArticle, deleteArticle, fetchEditableArticle } from "../services/articles";
import { draftKey, normalizeTags, removeDraft, todayKst } from "../lib/articleDraft";
import { requestError } from "../lib/requestError";
import useLocalDraft, { formatTime, readBackup } from "../hooks/useLocalDraft";
import Title from "./Title";
import "../article.css";

function initialFields(article, reporter) {
  const cohorts = [...reporter.cohorts].filter(value => value !== "기존")
    .sort((a, b) => b.localeCompare(a, "ko", { numeric: true }));
  const automatic = !article || (article.status === "draft" && article.auto_publish_date !== false);
  return {
    title: article?.title || "", category_id: article?.category_id || null,
    tags: article?.tags || [], tagInput: "", auto_publish_date: automatic,
    published_at: automatic ? todayKst() : article.published_at,
    cohort: article ? article.cohort : cohorts[0] || "",
    cover_image_url: article?.cover_image_url || "", thumbnail_image_url: article?.thumbnail_image_url || null,
    content_html: article?.content_html || "", content_json: article?.content_json || null,
  };
}

function Preview({ article, authorName, close }) {
  useEffect(() => {
    const top = window.scrollY;
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, top);
  }, []);
  return <>
    <div className="preview-bar"><strong>미리보기</strong><span>독자에게는 이렇게 보입니다.</span><button type="button" onClick={close}>편집으로 돌아가기</button></div>
    <Title title={article.title || "제목 없는 초안"} backgroundUrl={article.cover_image_url}
      className={article.cohort ? "cohort-heading" : ""}
      subtitle={[article.cohort, authorName + " 기자", article.published_at].filter(Boolean).join(" · ")} />
    <main className="container px-4 px-lg-5 studio-preview">
      <div className="row gx-4 gx-lg-5 justify-content-center">
        <div className="col-md-10 col-lg-8 col-xl-7">
          <article className="article-body" dangerouslySetInnerHTML={{ __html: article.content_html }} />
          <div className="article-end"><p className="article-tags">{article.tags.map(tag => <span key={tag}>#{tag}</span>)}</p></div>
        </div>
      </div>
    </main>
  </>;
}

function EditorForm({ reporter, article, initial, restored, storageKey }) {
  const { value, change, status, clear, baseUpdatedAt, markSaved } = useLocalDraft(storageKey, initial, restored, article?.updated_at);
  const { state } = useLocation();
  const [published, setPublished] = useState(article?.status === "published");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [preview, setPreview] = useState(null);
  const editor = useRef(null);
  const footer = useRef(null);
  const navigate = useNavigate();
  const justCreated = state?.draftSavedAt && state.draftSavedAt === article?.updated_at;
  const label = justCreated ? "임시저장했습니다. " + formatTime(state.draftSavedAt) : published ? "발행됨" : "초안";
  const message = uploads ? "사진 업로드 중…" : status || label;
  const tone = uploads ? "busy" : /^(임시저장했습니다|발행됨)/.test(message) ? "saved" : status ? "pending" : "";
  const locked = busy || uploads > 0;
  const onUploading = active => setUploads(count => count + (active ? 1 : -1));

  function snapshot() {
    if (!editor.current) throw new Error("편집기를 준비하고 있습니다. 잠시 후 다시 시도해 주세요.");
    return { ...value, tags: normalizeTags([...value.tags, value.tagInput || ""]), tagInput: "",
      published_at: value.auto_publish_date ? todayKst() : value.published_at, ...editor.current.snapshot() };
  }

  async function save(target) {
    if (locked) return;
    if (published && target === "draft" && !window.confirm("임시저장으로 전환하면 독자에게 기사가 보이지 않습니다. 계속하시겠습니까?")) return;
    setError("");
    setBusy(true);
    try {
      const payload = { ...snapshot(), status: target };
      const saved = article ? await updateArticle(article.id, payload, baseUpdatedAt)
        : await createArticle({ ...payload, reporter_id: reporter.id });
      if (target === "draft") {
        markSaved(saved, payload);
        setPublished(false);
        setBusy(false);
        if (!article) navigate(`/studio/edit/${saved.id}`, { replace: true, state: { draftSavedAt: saved.updated_at } });
        return;
      }
      clear();
      const notice = published ? "수정 내용을 저장했습니다." : "기사를 발행했습니다.";
      navigate("/studio", { replace: true, state: { notice } });
    } catch (err) {
      setError(requestError(err));
      setBusy(false);
    }
  }

  async function remove() {
    if (locked || !window.confirm("이 기사를 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다.")) return;
    setBusy(true);
    try {
      await deleteArticle(article.id);
      clear();
      navigate("/studio", { replace: true, state: { notice: "기사를 삭제했습니다." } });
    } catch (err) {
      setError(requestError(err));
      setBusy(false);
    }
  }

  return <>
    <main className="desk studio-editor" hidden={Boolean(preview)}>
      <Link className="desk-back" to="/studio">← 내 기사</Link>
      <div className="studio-top">
        <h1>{article ? "기사 수정" : "새 글 쓰기"}</h1>
        <span className={`draft-state ${tone}`} role="status">{message}</span>
      </div>
      <ArticleMetadata value={value} change={change} reporterId={reporter.id} onUploading={onUploading} disabled={busy} />
      <h2>본문</h2>
      <p className="desk-hint">사진을 끌어 놓거나 붙여넣을 수 있습니다. 사진 아래에 캡션을 쓰고 사진을 눌러 대체 텍스트를 편집하세요.</p>
      <ArticleEditor ref={editor} initial={initial} reporterId={reporter.id} disabled={busy} footer={footer}
        onChange={json => change({ content_json: json, content_html: "" })} onUploading={onUploading} />
      <div className="editor-footer" ref={footer}>
        {error && <div role="alert">{error}</div>}
        {error === articleConflict && <p className="desk-hint">현재 내용을 따로 복사한 뒤 새로고침하여 서버 수정본을 확인해 주세요.</p>}
        <div className="studio-buttons">
          {article && <button className="desk-action danger" disabled={locked} onClick={remove}>삭제</button>}
          <button className="desk-action secondary" disabled={locked} onClick={() => {
            try { setPreview(snapshot()); } catch (err) { setError(requestError(err)); }
          }}>미리보기</button>
          <button className="desk-action secondary" disabled={locked} onClick={() => save("draft")}>{published ? "임시저장으로 전환" : "임시저장"}</button>
          <button className="desk-action" disabled={locked} onClick={() => save("published")}>{published ? "수정 저장" : "발행하기"}</button>
        </div>
      </div>
    </main>
    {preview && <Preview article={preview} authorName={article?.authorName || reporter.name} close={() => setPreview(null)} />}
  </>;
}

function LoadEditor({ reporter, id }) {
  const storageKey = draftKey(reporter.id, id);
  const [backup, setBackup] = useState(() => readBackup(storageKey));
  const [restore, setRestore] = useState(false);
  const [article, setArticle] = useState(null);
  const [error, setError] = useState("");
  const { id: reporterId, role } = reporter;

  useEffect(() => {
    if (!id) return;
    let current = true;
    fetchEditableArticle(id, { id: reporterId, role }).then(
      row => { if (current) setArticle(row); },
      err => { if (current) setError(requestError(err)); }
    );
    return () => { current = false; };
  }, [id, reporterId, role]);

  if (error) return <main className="desk"><p role="alert">{error}</p><Link className="desk-action secondary" to="/studio">내 기사로 돌아가기</Link></main>;
  if (id && !article) return <main className="desk-status" role="status">기사를 불러오는 중입니다…</main>;
  const newer = article && backup?.baseUpdatedAt && article.updated_at !== backup.baseUpdatedAt &&
    Date.parse(article.updated_at) >= Date.parse(backup.baseUpdatedAt);
  if (backup && !restore) return <main className="desk desk-narrow">
    <div className="desk-kicker">Studio</div>
    <h1>저장하지 않은 글이 있습니다</h1>
    <section className="desk-panel backup-panel">
      {newer && <p role="alert">서버에 더 최신 수정본이 있습니다. 복구한 초안은 최신 수정본을 덮어쓸 수 없습니다.</p>}
      {article && !backup.baseUpdatedAt && <p role="alert">이전 백업의 서버 버전을 확인할 수 없어 덮어쓰기가 제한됩니다.</p>}
      <div className="backup-times">
        <span className="backup-local">로컬 백업 <time dateTime={backup.savedAt}>{formatTime(backup.savedAt)}</time>
          <b>{backup.title.trim() || "제목 없는 초안"}</b></span>
        {newer && <span>편집 시작 당시 서버 수정 <time dateTime={backup.baseUpdatedAt}>{formatTime(backup.baseUpdatedAt)}</time></span>}
        {article && <span>서버 수정 <time dateTime={article.updated_at}>{formatTime(article.updated_at)}</time>
          <b>{article.title.trim() || "제목 없는 초안"}</b></span>}
      </div>
      <p>이 브라우저에 남은 내용을 복구하시겠습니까? 버리면 로컬 초안이 삭제됩니다.</p>
      <div className="studio-buttons">
        <button className="desk-action" onClick={() => setRestore(true)}>로컬 임시저장 복구</button>
        <button className="desk-action danger" onClick={() => { removeDraft(storageKey); setBackup(null); }}>버리기</button>
      </div>
    </section>
  </main>;
  return <EditorForm reporter={reporter} article={article} storageKey={storageKey}
    initial={restore ? backup : initialFields(article, reporter)} restored={restore} />;
}

export default function StudioEditor() {
  const { reporter } = useAuth();
  const { id } = useParams();
  return <LoadEditor key={draftKey(reporter.id, id)} reporter={reporter} id={id} />;
}
