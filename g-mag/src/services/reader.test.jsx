import { StrictMode } from "react";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, Outlet } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { trackPageView } from "../analytics";
import AnalyticsTracker from "../components/AnalyticsTracker";
import PostPage from "../pages/Post";
import defaultImage from "../assets/배경.png";
import HomePage from "../pages/Home";
import PostListPage from "../pages/PostList";
import { listArticles, readArticleBody } from "./articles";
import { resetViewedSession } from "../lib/articleViews";
import { relatedArticles } from "../articleMeta";

jest.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { from: jest.fn(), rpc: jest.fn() },
}));
jest.mock("../analytics", () => ({ trackEvent: jest.fn(), trackPageView: jest.fn() }));

const rows = [
  [81, "신규 기사", null, "life", ["공통", "희귀"]],
  [80, "기존 기사", "전우빈/1", "arts", ["공통"]],
  [79, "4기 기사", "4기/전우빈/1", "language", ["연작"]],
  [78, "희귀 태그 기사", null, "society", ["공통", "희귀"]],
].map(([id, title, legacy_directory, category_id, tags]) => ({
  id, title, legacy_directory, category_id, tags, reporter_id: "author", status: "published",
  cohort: id === 79 ? "4기" : null, published_at: "2026-12-10",
  cover_image_url: `https://example.org/${id}.webp`,
  thumbnail_image_url: id === 81 ? "https://example.org/small.webp" : null,
  content_html: `<p onclick="bad()">본문 ${id}</p><script>bad()</script>`,
}));

const tables = {
  gmag_articles: [...rows, { ...rows[0], id: 55, status: "draft", title: "비공개" }],
  gmag_public_reporters: [{ id: "author", username: "writer", name: "전우빈" }],
  gmag_series: [{ id: 5, title: "독일 이야기", gmag_series_articles: [
    { article_id: 79, position: 3 }, { article_id: 55, position: 2 }, { article_id: 81, position: 1 },
  ] }],
  gmag_article_views: [
    { article_id: 81, view_count: 12 },
    { article_id: 80, view_count: 25 },
  ],
};

function query(table) {
  let data = tables[table];
  return {
    select() { return this; },
    order() { return this; },
    range(from, to) { data = data.slice(from, to + 1); return this; },
    in(key, values) { data = data.filter(row => values.includes(row[key])); return this; },
    eq(key, value) { data = data.filter(row => String(row[key]) === value); return this; },
    maybeSingle() { return Promise.resolve({ data: data[0] ?? null }); },
    then(resolve) { resolve({ data }); },
  };
}

const originalEnv = process.env;
const originalLocation = window.location;

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  window.history.replaceState(null, "");
  resetViewedSession();
  process.env = { ...originalEnv, NODE_ENV: "production", REACT_APP_GA_HOSTNAME: "g-mag.netlify.app" };
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, hostname: "g-mag.netlify.app" },
  });
  supabase.from.mockImplementation(query);
  supabase.rpc.mockImplementation((name, { p_article_id }) => {
    const existing = tables.gmag_article_views.find(row => row.article_id === p_article_id);
    return Promise.resolve({ data: (existing?.view_count ?? 0) + 1, error: null });
  });
});

// Restored even when a test fails: Jest itself needs Math.random to print the error.
let random;
afterEach(() => random?.mockRestore());

afterAll(() => {
  process.env = originalEnv;
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
});

function open(path) {
  const router = createMemoryRouter([{
    path: "/", element: <><AnalyticsTracker /><Outlet /></>,
    children: [
      { index: true, element: <HomePage /> },
      { path: "postlist", element: <PostListPage /> },
      ...["post/:id", "post/:name/:id", "post/:cohort/:name/:id"].map(route => (
        { path: route, element: <PostPage /> }
      )),
    ],
  }], { initialEntries: [path] });
  render(<StrictMode><RouterProvider router={router} /></StrictMode>);
  return router;
}

test("uses published rows, joins public profiles, orders series before rare tags", async () => {
  const posts = await listArticles();
  expect(posts).toHaveLength(4);
  expect(posts[0]).toMatchObject({ reporterUsername: "writer", url: "/post/81", viewCount: 12, isLegacyStatic: false });
  expect(posts[2].viewCount).toBe(0);
  expect(posts[2].seriesInfo).toEqual({
    title: "독일 이야기", index: 1,
    items: [
      { id: 81, title: "신규 기사", url: "/post/81", key: "81", date: "2026-12-10" },
      { id: 79, title: "4기 기사", url: posts[2].url, key: "4기/전우빈/1", date: "2026-12-10" },
    ],
  });
  expect(relatedArticles(posts[0], posts).map(p => p.id)).toEqual([79, 78, 80]);
});

test("home and list filter DB cards and use thumbnails with cover fallback", async () => {
  const router = open("/");
  expect(screen.getByRole("status")).toBeTruthy();
  expect((await screen.findByAltText("신규 기사")).src).toBe("https://example.org/small.webp");
  expect(screen.getByLabelText("조회수 12").querySelector("svg")).toBeTruthy();
  expect(screen.getByAltText("기존 기사").src).toBe("https://example.org/80.webp");
  expect(screen.getByLabelText("조회수 25")).toBeTruthy();
  expect(screen.queryByText("비공개")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "언어·교육" }));
  expect(screen.getAllByRole("img")).toHaveLength(1);
  expect(screen.getByLabelText("조회수 0")).toBeTruthy();
  await act(async () => { await router.navigate("/postlist?category=life"); });
  expect(await screen.findByAltText("신규 기사")).toBeTruthy();
  expect(screen.getAllByRole("img")).toHaveLength(1);
  expect(screen.getByText("생활·문화", { selector: ".category-badge" })).toBeTruthy();
});

test("the featured summary loads one published body and never a draft", async () => {
  expect(await readArticleBody(81)).toContain("본문 81");
  expect(await readArticleBody(55)).toBeNull();
});

// Every article must behave the same when chosen, so the random pick cannot make this suite flaky.
test.each(rows.map((row, index) => [row.title, index]))("home with %s featured: summary, no repeat and a view ranking", async (title, index) => {
  random = jest.spyOn(Math, "random").mockReturnValue((index + 0.5) / rows.length);
  open("/");
  const hero = await screen.findByRole("region", { name: "대표 기사" });
  expect(within(hero).getByRole("heading", { level: 2 }).textContent).toBe(title);
  expect(await within(hero).findByText("본문 " + rows[index].id)).toBeTruthy();
  expect(hero.textContent).toContain("약 1분 읽기");
  const latest = within(screen.getByRole("region", { name: "최신 기사" })).getAllByRole("heading", { level: 3 });
  expect(latest.map(h => h.textContent)).toEqual(rows.filter(row => row.title !== title).map(row => row.title));
  expect(screen.queryByRole("region", { name: /추천 기사$/ })).toBeNull();

  const top = screen.getByRole("region", { name: "많이 읽힌 기사 TOP 3" });
  expect(within(top).getAllByRole("listitem").map(item => within(item).getByRole("link").textContent))
    .toEqual(["기존 기사", "신규 기사", "4기 기사"]);
  expect(within(top).queryByRole("img")).toBeNull();
  expect(within(top).getByText("조회 25")).toBeTruthy();
  // The ranking repeats counts as text, so each labelled icon still matches once.
  expect(screen.getAllByLabelText("조회수 25")).toHaveLength(1);
});

test("a category with one article shows it once, without a shuffle, latest list or ranking", async () => {
  open("/");
  await screen.findByRole("region", { name: "대표 기사" });
  fireEvent.click(screen.getByRole("button", { name: "언어·교육" }));
  expect(await screen.findByText("본문 79")).toBeTruthy();
  expect(screen.queryByRole("region", { name: /최신 기사$/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "다른 기사" })).toBeNull();
  expect(screen.queryByRole("heading", { name: /TOP/ })).toBeNull();
});

const withTables = changes => supabase.from.mockImplementation(table => {
  const original = tables[table];
  if (!(table in changes)) return query(table);
  tables[table] = changes[table];
  const result = query(table);
  tables[table] = original;
  return result;
});

// One featured and three latest articles come first; only older ones are recommended.
test.each([[4, 0, false], [5, 1, false], [6, 2, false], [7, 3, false], [8, 3, true], [9, 3, true]])(
  "with %i articles home recommends %i older ones", async (total, count, canRefresh) => {
    withTables({ gmag_articles: Array.from({ length: total }, (_, index) => (
      { ...rows[0], id: 100 - index, title: `기사 ${index}` }
    )) });
    open("/");
    await screen.findByRole("region", { name: "대표 기사" });
    const region = screen.queryByRole("region", { name: "오늘의 추천 기사" });
    expect(region ? within(region).getAllByRole("link") : []).toHaveLength(count);
    expect(Boolean(screen.queryByRole("button", { name: "다른 추천" }))).toBe(canRefresh);
    if (!canRefresh) return;
    const shown = () => within(region).getAllByRole("heading", { level: 3 }).map(heading => heading.textContent);
    const before = shown();
    fireEvent.click(screen.getByRole("button", { name: "다른 추천" }));
    // Always three different cards, and every article not shown before comes in.
    expect(new Set(shown()).size).toBe(3);
    expect(new Set([...before, ...shown()]).size).toBe(total - 4);
  });

test("going back after the catalog changed keeps the recommendations still published, in place", async () => {
  random = jest.spyOn(Math, "random").mockReturnValue(0);
  const catalog = Array.from({ length: 20 }, (_, index) => ({ ...rows[0], id: 100 - index, title: `기사 ${index}` }));
  const recommended = () => within(screen.getByRole("region", { name: "오늘의 추천 기사" }))
    .getAllByRole("link").map(link => link.getAttribute("href"));
  withTables({ gmag_articles: catalog });
  const router = open("/");
  await screen.findByRole("region", { name: "오늘의 추천 기사" });
  fireEvent.click(screen.getByRole("button", { name: "다른 추천" }));
  const before = recommended();
  await act(async () => { await router.navigate("/postlist"); });

  // One article is new, and the second recommendation was withdrawn.
  withTables({ gmag_articles: [{ ...rows[0], id: 200, title: "새 기사" }, ...catalog]
    .filter(row => `/post/${row.id}` !== before[1]) });
  random.mockReturnValue(0.5);
  await act(async () => { await router.navigate(-1); });
  await screen.findByRole("region", { name: "오늘의 추천 기사" });
  const after = recommended();
  expect(screen.getByRole("region", { name: "최신 기사" }).textContent).toContain("새 기사");
  expect([after[0], after[2]]).toEqual([before[0], before[2]]);
  expect(after).toHaveLength(3);
  expect(before).not.toContain(after[1]);
});

test("an empty category explains itself and links to the full list", async () => {
  withTables({ gmag_articles: rows.filter(row => row.category_id !== "language") });
  open("/");
  await screen.findByRole("region", { name: "대표 기사" });
  expect(screen.queryByText("아직 등록된 기사가 없습니다.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "언어·교육" }));
  expect(screen.getByText("아직 등록된 기사가 없습니다.")).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
  expect(screen.getByRole("link", { name: "더 많은 글이 궁금하다면? →" }).getAttribute("href")).toBe("/postlist");
});

test("an empty catalog shows the notice only after loading finished", async () => {
  withTables({ gmag_articles: [] });
  open("/");
  expect(screen.queryByText("아직 등록된 기사가 없습니다.")).toBeNull();
  expect(await screen.findByText("아직 등록된 기사가 없습니다.")).toBeTruthy();
});

test("the ranking stays hidden until some article has been read", async () => {
  withTables({ gmag_article_views: rows.map(row => ({ article_id: row.id, view_count: 0 })) });
  open("/");
  await screen.findByRole("region", { name: "대표 기사" });
  expect(await screen.findByText(/^본문/)).toBeTruthy();
  expect(screen.getAllByLabelText("조회수 0")).toHaveLength(4);
  expect(screen.queryByRole("heading", { name: /TOP/ })).toBeNull();
});

const selectedTab = () => screen.getByRole("group", { name: "기사 분야" }).querySelector('[aria-pressed="true"]').textContent;
const featuredTitle = () => document.querySelector(".home-hero h2").textContent;

test("consecutive home addresses are separate visits with their own tab and featured article", async () => {
  random = jest.spyOn(Math, "random").mockReturnValue(0.1);
  const router = open("/?utm_source=qa");
  await screen.findByRole("region", { name: "대표 기사" });
  fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
  const all = featuredTitle();
  fireEvent.click(screen.getByRole("button", { name: "사회·역사" }));
  expect(featuredTitle()).toBe("희귀 태그 기사");

  random.mockReturnValue(0.7);
  await act(async () => { await router.navigate("/"); });
  expect(selectedTab()).toBe("전체");
  fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
  expect(featuredTitle()).not.toBe(all);

  await act(async () => { await router.navigate(-1); });
  expect(router.state.location.search).toBe("?utm_source=qa");
  expect(selectedTab()).toBe("사회·역사");
  expect(featuredTitle()).toBe("희귀 태그 기사");
  fireEvent.click(screen.getByRole("button", { name: "전체" }));
  expect(featuredTitle()).toBe(all);
  expect(await screen.findByText(/^본문/)).toBeTruthy();
});

// Clicks in the same turn as the commit, before React has run that render's passive effects.
function clickOnFirstPaint(selector) {
  return new Promise(resolve => {
    const observer = new MutationObserver(() => {
      const target = document.querySelector(selector);
      if (!target) return;
      observer.disconnect();
      const title = featuredTitle();
      target.click();
      resolve(title);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

test("shuffling the moment the featured article appears is never undone", async () => {
  random = jest.spyOn(Math, "random").mockReturnValue(0);
  const clicked = clickOnFirstPaint(".home-hero button");
  open("/");
  await waitFor(() => expect(document.querySelector(".home-hero")).toBeTruthy());
  expect(await clicked).toBe("신규 기사");
  expect(await screen.findByText("본문 80")).toBeTruthy();
  expect(featuredTitle()).toBe("기존 기사");
});

test("opening the featured article the moment it appears still brings the reader back to it", async () => {
  random = jest.spyOn(Math, "random").mockReturnValue(0);
  const clicked = clickOnFirstPaint(".home-hero h2 a");
  const router = open("/");
  expect(await screen.findByText("본문 81", { selector: "article p" })).toBeTruthy();
  random.mockReturnValue(0.9);
  await act(async () => { await router.navigate(-1); });
  await waitFor(() => expect(document.querySelector(".home-hero")).toBeTruthy());
  expect(featuredTitle()).toBe(await clicked);
});

test("a slow summary of the previous featured article never replaces the current one", async () => {
  const waiting = [];
  supabase.from.mockImplementation(table => ({
    ...query(table), maybeSingle: () => new Promise(resolve => waiting.push(resolve)),
  }));
  random = jest.spyOn(Math, "random").mockReturnValue(0);
  open("/");
  const hero = await screen.findByRole("region", { name: "대표 기사" });
  expect(hero.querySelector(".home-hero__lead").getAttribute("aria-busy")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
  expect(within(hero).getByRole("heading", { level: 2 }).textContent).toBe("기존 기사");
  await waitFor(() => expect(waiting).toHaveLength(2));
  await act(async () => { waiting[1]({ data: { content_html: "<p>새 요약</p>" } }); });
  expect(within(hero).getByText("새 요약")).toBeTruthy();
  await act(async () => { waiting[0]({ data: { content_html: "<p>늦은 요약</p>" } }); });
  expect(within(hero).getByText("새 요약")).toBeTruthy();
  expect(within(hero).queryByText("늦은 요약")).toBeNull();
});

test("a failed summary request leaves the featured article readable", async () => {
  supabase.from.mockImplementation(table => ({
    ...query(table), maybeSingle: () => Promise.reject(new Error("offline")),
  }));
  open("/");
  const hero = await screen.findByRole("region", { name: "대표 기사" });
  await waitFor(() => expect(hero.querySelector(".home-hero__lead")).toBeNull());
  expect(within(hero).getByRole("link")).toBeTruthy();
  expect(hero.textContent).not.toContain("분 읽기");
});

test("view sorting is stable, preserves filters and does not mutate the latest order", async () => {
  const router = open("/postlist?utm_source=x&q=기사");
  await screen.findByText("신규 기사");
  const titles = () => screen.getAllByRole("heading", { level: 2 }).map(h => h.textContent);
  const initial = titles();
  const sort = screen.getByRole("combobox", { name: "기사 정렬" });
  await act(async () => { fireEvent.change(sort, { target: { value: "views" } }); });
  expect(router.state.historyAction).toBe("REPLACE");
  expect(new URLSearchParams(router.state.location.search).get("sort")).toBe("views");
  expect(titles()).toEqual(["기존 기사", "신규 기사", "4기 기사", "희귀 태그 기사"]);
  await act(async () => { fireEvent.change(sort, { target: { value: "latest" } }); });
  expect(titles()).toEqual(initial);
  expect(router.state.location.search).toBe("?utm_source=x&q=%EA%B8%B0%EC%82%AC");
  expect(trackPageView).toHaveBeenCalledTimes(1);
});

test("one page view per loaded DB article across all route shapes, no stale or draft views", async () => {
  const router = open("/post/81");
  expect(screen.getByRole("status")).toBeTruthy();
  expect(screen.getByRole("banner").style.backgroundImage).toContain(defaultImage);
  expect(trackPageView).not.toHaveBeenCalled();
  expect(await screen.findByText("본문 81")).toBeTruthy();
  expect(await screen.findByLabelText("조회수 13")).toBeTruthy();
  expect(supabase.rpc).toHaveBeenCalledTimes(1);
  expect(supabase.rpc).toHaveBeenCalledWith("gmag_increment_article_view", { p_article_id: 81 });
  expect(screen.getByText("본문 81").hasAttribute("onclick")).toBe(false);
  expect(screen.getByRole("article").innerHTML).not.toContain("<script");
  expect(screen.getByRole("banner").style.backgroundImage).toContain("/81.webp");
  expect(screen.getByRole("link", { name: "전우빈 기자" }).getAttribute("href")).toBe("/reporter/writer");
  expect(screen.getByRole("link", { name: "생활·문화" }).getAttribute("href")).toBe("/postlist?category=life");
  expect(screen.getByRole("banner").textContent).toContain("약 1분 읽기");
  expect(document.querySelector(".related-list a").textContent).toContain("4기 기사");
  expect(supabase.from.mock.calls.filter(([table]) => table === "gmag_articles")).toHaveLength(2);
  for (const [index, row] of rows.slice(0, 3).entries()) {
    const path = "/post/" + (row.legacy_directory ?? row.id);
    if (index) await act(async () => { await router.navigate(path); });
    expect(await screen.findByText("본문 " + row.id)).toBeTruthy();
    await waitFor(() => expect(document.title).toBe(row.title + " | German Magazine"));
    expect(trackPageView).toHaveBeenCalledTimes(index + 1);
    expect(trackPageView).toHaveBeenLastCalledWith({ pagePath: path, pageTitle: document.title });
  }
  await act(async () => { await router.navigate("/post/55"); });
  expect(await screen.findByText("기사를 찾을 수 없습니다")).toBeTruthy();
  expect(trackPageView).toHaveBeenCalledTimes(3);
  expect(supabase.rpc).toHaveBeenCalledTimes(3);
  // Revisiting an article in the same browser session does not increment again.
  await act(async () => { await router.navigate("/post/81"); });
  expect(await screen.findByText("본문 81")).toBeTruthy();
  expect(supabase.rpc).toHaveBeenCalledTimes(3);
});

test.each([80, 79])("replaces numeric alias %i and records only the canonical page view", async id => {
  const row = rows.find(item => item.id === id);
  const expectedViews = (tables.gmag_article_views.find(item => item.article_id === id)?.view_count ?? 0) + 1;
  const router = open(`/post/${id}?utm_source=mail#body`);
  await waitFor(() => expect(trackPageView).toHaveBeenCalledTimes(1));
  expect(await screen.findByLabelText(`조회수 ${expectedViews}`)).toBeTruthy();
  expect(supabase.rpc).toHaveBeenCalledTimes(1);
  expect(supabase.rpc).toHaveBeenCalledWith("gmag_increment_article_view", { p_article_id: id });
  expect(router.state.historyAction).toBe("REPLACE");
  expect(decodeURIComponent(router.state.location.pathname)).toBe("/post/" + row.legacy_directory);
  expect(router.state.location.hash).toBe("#body");
  expect(trackPageView).toHaveBeenCalledWith({
    pagePath: router.state.location.pathname + "?utm_source=mail", pageTitle: row.title + " | German Magazine",
  });
});

test("out-of-range numeric article IDs show the missing article page without fetching or tracking", () => {
  open("/post/99999999999999999999");
  expect(screen.getByText("기사를 찾을 수 없습니다")).toBeTruthy();
  expect(supabase.from).not.toHaveBeenCalled();
  expect(trackPageView).not.toHaveBeenCalled();
});

test("a failed DB request shows a recoverable error without static data or a false article view", async () => {
  supabase.from.mockImplementation(table => ({
    ...query(table), maybeSingle: () => Promise.resolve({ error: new Error("unavailable") }),
  }));
  open("/post/전우빈/1");
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1, name: "기사를 불러오지 못했습니다" })).toBeTruthy();
  expect(screen.getByRole("banner").style.backgroundImage).toContain(defaultImage);
  expect(screen.getByRole("link", { name: "전체 기사 목록으로 돌아가기" }).pathname).toBe("/postlist");
  expect(trackPageView).not.toHaveBeenCalled();
  expect(supabase.rpc).not.toHaveBeenCalled();
});

test("missing view table degrades gracefully without blocking article rendering", async () => {
  supabase.from.mockImplementation(table => table === "gmag_article_views"
    ? { select: () => ({ order: () => ({ range: () => Promise.resolve({ data: null, error: { code: "PGRST205" } }) }) }) }
    : query(table));
  open("/post/81");
  expect(await screen.findByText("본문 81")).toBeTruthy();
  expect(screen.queryByLabelText(/조회수 /)).toBeNull();
  expect(supabase.rpc).not.toHaveBeenCalled();
});
