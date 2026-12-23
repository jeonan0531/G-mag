import metadata from "../articleMeta.json";
import { sanitizeHtml } from "./sanitizeHtml";

export function todayKst() {
  return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
}

export function normalizeTags(tags) {
  return [...new Set(tags.flatMap(value => value.split(","))
    .map(tag => tag.replace(/[#\s]/gu, "")).filter(Boolean))];
}

export function validateArticleForPublish(article) {
  if (!article.title?.trim()) throw new Error("제목을 입력해 주세요.");
  if (!metadata.categories.some(item => item.id === article.category_id)) throw new Error("분야를 선택해 주세요.");
  if (!article.cover_image_url?.trim()) throw new Error("대표 배경 이미지를 등록해 주세요.");
  const tags = normalizeTags(article.tags || []);
  if (!tags.length || tags.length > 5) throw new Error("태그를 1~5개 입력해 주세요.");
  const template = document.createElement("template");
  template.innerHTML = sanitizeHtml(article.content_html);
  const body = template.content;
  if (!body.textContent.replace(/[\s\u200B-\u200D\u2060]/g, "") && !body.querySelector("img,iframe")) {
    throw new Error("본문에 글이나 이미지를 추가해 주세요.");
  }
}

export function articleFields(input) {
  const fields = {
    title: input.title?.trim() || "", cohort: input.cohort?.trim() || null,
    status: input.status, published_at: input.published_at || todayKst(),
    auto_publish_date: input.status === "draft" && (input.auto_publish_date ?? !input.published_at),
    category_id: input.category_id || null, tags: normalizeTags(input.tags || []),
    cover_image_url: input.cover_image_url?.trim() || "",
    thumbnail_image_url: input.thumbnail_image_url || null,
    content_html: sanitizeHtml(input.content_html), content_json: input.content_json ?? null,
  };
  if (fields.tags.length > 5) throw new Error("태그는 최대 5개까지 입력할 수 있습니다.");
  if (fields.status === "published") validateArticleForPublish(fields);
  else if (fields.status !== "draft") throw new Error("저장 상태를 확인해 주세요.");
  return fields;
}

export function draftKey(reporterId, articleId) {
  return `gmag-draft:${reporterId}:${articleId || "new"}`;
}

export function removeDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in private browsing. Server saves still work.
  }
}
