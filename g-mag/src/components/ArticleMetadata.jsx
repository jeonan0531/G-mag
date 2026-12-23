import { useState } from "react";
import { CATEGORIES } from "../articleMeta";
import { normalizeTags } from "../lib/articleDraft";
import { compressImage, uploadImage } from "../lib/imageUpload";
import { requestError } from "../lib/requestError";

function CoverInput({ label, url, onChange, reporterId, onUploading }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function select(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    setError("");
    setBusy(true);
    onUploading(true);
    try {
      const blob = await compressImage(file, "article");
      onChange(await uploadImage(reporterId, blob, "article"));
    } catch (err) {
      setError(requestError(err));
    } finally {
      setBusy(false);
      onUploading(false);
    }
  }
  return <div className="cover-field">
    <label>{label}
      {url && <img src={url} alt={label + " 미리보기"} />}
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={select} />
    </label>
    {busy && <div role="status">사진 업로드 중…</div>}
    {error && <div role="alert">{error}</div>}
    {url && <button type="button" disabled={busy} onClick={() => onChange("")}>{label} 제거</button>}
  </div>;
}

export default function ArticleMetadata({ value, change, reporterId, onUploading, disabled }) {
  function commitTags(text) {
    change({ tags: normalizeTags([...value.tags, text]), tagInput: "" });
  }
  return <fieldset className="article-fields" disabled={disabled}>
    <label className="article-title-field">제목
      <input value={value.title} onChange={e => change({ title: e.target.value })} placeholder="기사 제목을 입력하세요" />
    </label>
    <div className="article-fields-row">
      <label>분야<select value={value.category_id || ""} onChange={e => change({ category_id: e.target.value || null })}>
        <option value="">분야 선택</option>
        {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label>기수<input value={value.cohort || ""} placeholder="예: 4기" onChange={e => change({ cohort: e.target.value })} /></label>
      <label>발행일<input type="date" value={value.published_at}
        onChange={e => change({ published_at: e.target.value, auto_publish_date: !e.target.value })} /></label>
    </div>
    <div className="article-tag-field">
      <label htmlFor="article-tags">태그 ({value.tags.length}/5)</label>
      <div className="article-chips">
        {value.tags.map(tag => <button type="button" key={tag} aria-label={tag + " 태그 삭제"}
          onClick={() => change({ tags: value.tags.filter(t => t !== tag) })}>#{tag} ×</button>)}
        <input id="article-tags" value={value.tagInput || ""} placeholder="Enter 또는 쉼표로 추가"
          onChange={e => {
            const text = e.target.value;
            if (text.includes(",")) commitTags(text);
            else change({ tagInput: text });
          }}
          onBlur={e => { if (e.target.value) commitTags(e.target.value); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || !["Enter", ","].includes(e.key)) return;
            e.preventDefault();
            commitTags(e.currentTarget.value);
          }} />
      </div>
      {value.tags.length > 5 && <div role="alert">태그는 최대 5개입니다. 불필요한 태그를 삭제해 주세요.</div>}
    </div>
    <div className="cover-fields">
      <CoverInput label="대표 배경 이미지" reporterId={reporterId} url={value.cover_image_url}
        onUploading={onUploading} onChange={url => change({ cover_image_url: url })} />
      <CoverInput label="카드 미리보기 이미지 (선택)" reporterId={reporterId} url={value.thumbnail_image_url}
        onUploading={onUploading} onChange={url => change({ thumbnail_image_url: url || null })} />
    </div>
  </fieldset>;
}
