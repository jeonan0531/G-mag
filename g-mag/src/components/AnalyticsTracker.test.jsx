import React, { StrictMode } from "react";
import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import AnalyticsTracker from "./AnalyticsTracker";
import reporters from "../pages/reporters";
import { articleUrl } from "../articlePaths";
import { legacyUsername } from "../lib/legacyUsername";

function removeAnalyticsScripts() {
  for (const script of Array.from(document.scripts)) {
    if (script.src.includes("googletagmanager.com")) script.remove();
  }
}

test("tracks initial article, navigation and back once each with correct titles in StrictMode", async () => {
  const originalEnv = process.env;
  const originalTitle = document.title;
  process.env = {
    ...originalEnv,
    NODE_ENV: "production",
    REACT_APP_GA_MEASUREMENT_ID: "G-TEST123",
    REACT_APP_GA_HOSTNAME: window.location.hostname,
  };
  const article = reporters.find(post => !post.cohort && post.reporter === "전우빈" && post.id === 1);
  const nextArticle = reporters.find(post => post.cohort === "4기" && post.reporter === "전우빈" && post.id === 1);
  const articlePath = articleUrl(article);
  const nextPath = articleUrl(nextArticle);
  const router = createMemoryRouter(
    [{ path: "*", element: <AnalyticsTracker /> }],
    { initialEntries: [articlePath] }
  );
  const getViews = () => window.dataLayer.filter((command) => command[0] === "event");
  let view;

  try {
    view = render(<StrictMode><RouterProvider router={router} /></StrictMode>);
    expect(getViews()).toHaveLength(1);
    expect(document.title).toBe(`${article.title} | German Magazine`);
    expect(getViews()[0][2].page_title).toBe(document.title);

    await act(async () => { await router.navigate(nextPath); });
    expect(getViews()).toHaveLength(2);
    expect(getViews()[1][2].page_title).toBe(`${nextArticle.title} | German Magazine`);
    expect(getViews()[1][2].page_referrer).toBe(getViews()[0][2].page_location);

    await act(async () => { await router.navigate(-1); });
    expect(getViews()).toHaveLength(3);
    expect(getViews()[2][2].page_location).toBe(getViews()[0][2].page_location);
    expect(getViews()[2][2].page_referrer).toBe(getViews()[1][2].page_location);

    await act(async () => { await router.navigate(articlePath + "#section"); });
    expect(getViews()).toHaveLength(3);

    await act(async () => { await router.navigate("/quiz"); });
    expect(getViews()).toHaveLength(4);
    expect(document.title).toBe("독문벨 준비 | German Magazine");
    expect(getViews()[3][2].page_title).toBe(document.title);

    await act(async () => { await router.navigate("/post/unknown/999"); });
    expect(getViews()).toHaveLength(4);

    await act(async () => { await router.navigate("/exchange"); });
    expect(getViews()[4][2].page_title).toBe("Erfahrungsberichte | German Magazine");
    await act(async () => { await router.navigate("/exchange/professor-lee"); });
    expect(getViews()[5][2].page_title).toBe("이군호 교수 정년퇴임 기념 인터뷰 | German Magazine");
    await act(async () => { await router.navigate("/exchange/professor-lee#q8"); });
    expect(getViews()).toHaveLength(6);
    await act(async () => { await router.navigate("/exchange/jang-chaehong"); });
    expect(getViews()[6][2].page_title).toBe("24학번 장채홍 선배의 독일 교환학생 인터뷰 | German Magazine");
    await act(async () => { await router.navigate("/exchange/jang-chaehong#s4"); });
    expect(getViews()).toHaveLength(7);

    await act(async () => { await router.navigate("/reporters"); });
    expect(getViews()[7][2].page_title).toBe("젊은 매거진 기자단 | German Magazine");
    for (const path of ["/login", "/studio", "/studio/profile", "/studio/write", "/studio/edit/42", "/admin", "/admin/accounts"]) {
      await act(async () => { await router.navigate(path); });
      expect(getViews()).toHaveLength(8);
    }
    const profilePath = "/reporter/" + legacyUsername("전우빈");
    await act(async () => { await router.navigate(profilePath); });
    expect(document.title).toBe("전우빈 기자 | German Magazine");
    expect(getViews()).toHaveLength(9);
    expect(getViews()[8][2]).toMatchObject({
      page_title: document.title, page_location: window.location.origin + profilePath,
      page_referrer: window.location.origin + "/reporters",
    });
    await act(async () => { await router.navigate("/studio/profile"); });
    await act(async () => { await router.navigate(profilePath); });
    expect(getViews()).toHaveLength(10);
    expect(getViews()[9][2].page_location).toBe(window.location.origin + profilePath);
    expect(getViews()[9][2].page_referrer).not.toContain("/studio");
  } finally {
    if (view) view.unmount();
    router.dispose();
    process.env = originalEnv;
    document.title = originalTitle;
    delete window.gtag;
    delete window.dataLayer;
    removeAnalyticsScripts();
  }
});

describe("article list page views", () => {
  const originalEnv = process.env;
  const originalTitle = document.title;
  const views = () => window.dataLayer.filter(command => command[1] === "page_view");
  let router;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "production",
      REACT_APP_GA_MEASUREMENT_ID: "G-TEST123",
      REACT_APP_GA_HOSTNAME: window.location.hostname,
    };
    // The analytics module can still be initialized from an earlier test.
    window.dataLayer = [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
  });

  afterEach(() => {
    router.dispose();
    process.env = originalEnv;
    document.title = originalTitle;
    delete window.gtag;
    delete window.dataLayer;
    removeAnalyticsScripts();
  });

  function open(entry) {
    router = createMemoryRouter([{ path: "*", element: <AnalyticsTracker /> }], { initialEntries: [entry] });
    render(<StrictMode><RouterProvider router={router} /></StrictMode>);
  }

  test.each([
    ["/postlist?q=private", "/postlist"],
    ["/postlist?q=private&utm_source=instagram&category=life&sort=views&q=second&fbclid=ref",
      "/postlist?utm_source=instagram&category=life&sort=views&fbclid=ref"],
  ])("opening %s and returning from an article omit q only from GA4", async (entry, trackedPath) => {
    open(entry);
    await act(async () => { await router.navigate("/post/이지혁/2"); });
    await act(async () => { await router.navigate(-1); });
    const publicUrl = window.location.origin + trackedPath;
    expect(views()).toHaveLength(3);
    expect(views()[0][2].page_location).toBe(publicUrl);
    expect(views()[1][2].page_referrer).toBe(publicUrl);
    expect(views()[2][2].page_location).toBe(publicUrl);
    expect(router.state.location.pathname + router.state.location.search).toBe(entry);
  });

  test("filters preserve the page view while external parameters still trigger tracking", async () => {
    open("/");
    expect(views()).toHaveLength(1);
    await act(async () => { await router.navigate("/postlist?category=life"); });
    expect(views()).toHaveLength(2);
    expect(views()[1][2].page_location).toBe(window.location.origin + "/postlist?category=life");
    await act(async () => { await router.navigate("/postlist?category=arts", { replace: true }); });
    expect(views()).toHaveLength(2);
    for (const query of ["?category=arts&q=abc", "?q=abc&sort=views", "?q=abc", ""]) {
      await act(async () => { await router.navigate("/postlist" + query, { replace: true }); });
      expect(views()).toHaveLength(2);
    }
    await act(async () => { await router.navigate("/postlist?utm_source=x&q=abc"); });
    expect(views()).toHaveLength(3);
    expect(views()[2][2].page_location).toBe(window.location.origin + "/postlist?utm_source=x");
    await act(async () => { await router.navigate("/"); });
    expect(views()).toHaveLength(4);
  });
});
