import { useEffect, useRef } from "react";
import { useLocation, useMatch } from "react-router-dom";
import useArticles from "../hooks/useArticles";
import useReporters from "../hooks/useReporters";
import { reporterRedirectPath } from "../services/reporters";
import { markPrivateNavigation, trackPageView } from "../analytics";
import { isPostListFilterChange } from "../categoryLocation";
import { leeInterview } from "../pages/이군호/1/interview";
import { jangInterview } from "../pages/장채홍/1/interview";

const PAGE_TITLES = {
  "/": "German Magazine",
  "/about": "젊은 매거진이란? | German Magazine",
  "/exchange": "Erfahrungsberichte | German Magazine",
  [leeInterview.path]: `${leeInterview.title} | German Magazine`,
  [jangInterview.path]: `${jangInterview.title} | German Magazine`,
  "/memoir": "활동 회고 | German Magazine",
  "/postlist": "전체 기사 | German Magazine",
  "/quiz": "독문벨 준비 | German Magazine",
  "/reporters": "젊은 매거진 기자단 | German Magazine",
};

export default function AnalyticsTracker() {
  const { pathname, search } = useLocation();
  const username = useMatch("/reporter/:username")?.params.username;
  const profile = username && !reporterRedirectPath(username) ? username : null;
  const { reporter, loading, error } = useReporters(profile);
  const path = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const privateArea = /^\/(login|studio|admin)(\/|$)/.exec(path)?.[1];
  const legacyMatch = useMatch("/post/:name/:id");
  const cohortMatch = useMatch("/post/:cohort/:name/:id");
  const numericMatch = useMatch("/post/:id");
  const postMatch = cohortMatch || legacyMatch || numericMatch;
  const { post } = useArticles(postMatch && postMatch.params);
  // PostPage replaces numeric aliases before the canonical article is tracked.
  const redirecting = numericMatch && post?.legacyDirectory && pathname !== post.url;
  const pageTitle = reporter ? `${reporter.name} 기자 | German Magazine`
    : post && !redirecting ? `${post.title} | German Magazine` : PAGE_TITLES[path];
  const missingProfile = profile && !reporter && !loading && !error;

  const previousLocation = useRef(null);

  useEffect(() => {
    const previous = previousLocation.current;
    previousLocation.current = { pathname, search, pageTitle };
    if (privateArea) {
      markPrivateNavigation();
      const label = { login: "기자 로그인", studio: "기자 스튜디오", admin: "관리자" }[privateArea];
      const title = path === "/studio/profile" ? "내 프로필 편집" : path === "/studio/write" ? "새 글 쓰기"
        : path.startsWith("/studio/edit/") ? "기사 수정" : label;
      document.title = `${title} | German Magazine`;
      return;
    }
    if (missingProfile || error) {
      document.title = error ? "프로필을 불러오지 못했습니다 | German Magazine" : "기자를 찾을 수 없습니다 | German Magazine";
      return;
    }
    if (previous?.pathname === pathname && previous.search === search && previous.pageTitle === pageTitle) return;
    if (!pageTitle || isPostListFilterChange(previous, { pathname, search })) return;

    document.title = pageTitle;
    let pagePath = pathname + search;
    if (path === "/postlist") {
      const params = new URLSearchParams(search);
      params.delete("q");
      const query = params.toString();
      pagePath = query ? `${pathname}?${query}` : pathname;
    }
    trackPageView({ pagePath, pageTitle });
  }, [pathname, search, pageTitle, privateArea, path, missingProfile, error]);

  return null;
}
