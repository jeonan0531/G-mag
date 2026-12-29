import { Link } from "react-router-dom";

export default function SeriesNav({ seriesInfo }) {
  if (!seriesInfo || seriesInfo.items.length < 2) return null;
  const { title, items, index } = seriesInfo;
  const previous = items[index - 1];
  const next = items[index + 1];

  return (
    <nav className="series-nav" aria-label="연작 탐색">
      <div className="series-nav__heading">
        <h2>{title?.trim() || "연작 기사"}</h2>
        <span>{index + 1} / {items.length}편</span>
      </div>
      <div className="series-nav__links">
        {previous && <Link to={previous.url} rel="prev">
          <span>← 이전 편</span>
          <strong>{previous.title}</strong>
        </Link>}
        {next && <Link to={next.url} rel="next">
          <span>다음 편 →</span>
          <strong>{next.title}</strong>
        </Link>}
      </div>
      <details>
        <summary>전체 연작 목차</summary>
        <ol>
          {items.map((item, position) => (
            <li key={item.key}>
              <Link to={item.url} aria-current={position === index ? "page" : undefined}>{item.title}</Link>
            </li>
          ))}
        </ol>
      </details>
    </nav>
  );
}
