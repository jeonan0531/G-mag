import { useEffect, useRef } from "react";
import { useLocation, useMatch } from "react-router-dom";
import { findArticle } from "../articlePaths";
import { trackPageView } from "../analytics";
import { isPostListCategoryChange } from "../categoryLocation";
import reporters from "../pages/reporters";
import { leeInterview } from "../pages/이군호/1/interview";

const PAGE_TITLES = {
  "/": "German Magazine",
  "/about": "젊은 매거진이란? | German Magazine",
  "/exchange": "Erfahrungsberichte | German Magazine",
  [leeInterview.path]: `${leeInterview.title} | German Magazine`,
  "/memoir": "활동 회고 | German Magazine",
  "/postlist": "전체 기사 | German Magazine",
  "/quiz": "독문벨 준비 | German Magazine",
};

export default function AnalyticsTracker() {
  const { pathname, search } = useLocation();
  const legacyMatch = useMatch("/post/:name/:id");
  const cohortMatch = useMatch("/post/:cohort/:name/:id");
  const postMatch = cohortMatch || legacyMatch;
  const post = postMatch && findArticle(reporters, postMatch.params);
  const pageTitle = post
    ? `${post.title} | German Magazine`
    : PAGE_TITLES[pathname.replace(/\/+$/, "").toLowerCase() || "/"];

  const previousLocation = useRef(null);

  useEffect(() => {
    const previous = previousLocation.current;
    previousLocation.current = { pathname, search };
    if (!pageTitle || isPostListCategoryChange(previous, { pathname, search })) return;

    document.title = pageTitle;
    trackPageView({ pagePath: pathname + search, pageTitle });
  }, [pathname, search, pageTitle]);

  return null;
}
