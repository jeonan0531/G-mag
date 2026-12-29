import { normalizeViewCount } from "../lib/articleViews";

export default function ViewCount({ count, separator = false }) {
  const normalized = normalizeViewCount(count);
  if (normalized === null) return null;
  const formatted = normalized.toLocaleString("ko-KR");
  return (
    <span className="article-view-count" aria-label={`조회수 ${formatted}`} title={`조회수 ${formatted}`}>
      {separator && <span className="article-view-sep" aria-hidden="true">·</span>}
      <svg
        className="article-view-icon"
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      <span>{formatted}</span>
    </span>
  );
}
