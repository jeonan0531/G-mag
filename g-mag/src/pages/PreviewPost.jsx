import { NavLink } from "react-router-dom";
import { articleDirectory, articleUrl } from "../articlePaths";
import { formatViewCount } from "../lib/articleViews";

function staticImage(directory) {
  try {
    return require(`${directory}미리보기.png`);
  } catch {
    return require(`${directory}배경.png`);
  }
}

// Exchange and Quiz also supply standalone cards without an article model.
export default function PreviewPost({ post, to, title, meta, cohort, bgImg, imageUrl, onClick }) {
  if (post) {
    to = post.url ?? articleUrl(post);
    title = post.title;
    cohort = post.cohort;
    const viewLabel = formatViewCount(post.viewCount);
    meta = <>
      {post.reporter} 기자 / <span className="article-meta-date">{post.date}</span>
      {viewLabel && <>{" "}<span className="article-view-count">· {viewLabel}</span></>}
    </>;
    imageUrl = post.thumbnailImageUrl || post.coverImageUrl;
    if (post.isLegacyStatic !== false) bgImg = `./${articleDirectory(post)}/`;
  }
  return (
    <div className="col-sm-6 col-md-4 col-lg-4 col-xl-4 mb-4">
      <div className={`card ${cohort ? "cohort-card" : ""}`}>
        <NavLink to={to} onClick={onClick}>
          <img alt={title} src={imageUrl || (bgImg && staticImage(bgImg))} className="card-img-top" />
          <div className="card-body">
            <h2 className="card-title">{title}</h2>
            <p className="card-text">{meta}</p>
          </div>
        </NavLink>
      </div>
    </div>
  );
}
