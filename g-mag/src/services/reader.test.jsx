import { StrictMode } from "react";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, Outlet } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { trackPageView } from "../analytics";
import AnalyticsTracker from "../components/AnalyticsTracker";
import PostPage from "../pages/Post";
import HomePage from "../pages/Home";
import PostListPage from "../pages/PostList";
import { listArticles } from "./articles";
import { relatedArticles } from "../articleMeta";

jest.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { from: jest.fn() } }));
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
  gmag_series: [{ id: 5, gmag_series_articles: [
    { article_id: 79, position: 2 }, { article_id: 81, position: 1 },
  ] }],
};

function query(table) {
  let data = tables[table];
  return {
    select() { return this; },
    order() { return this; },
    eq(key, value) { data = data.filter(row => String(row[key]) === value); return this; },
    maybeSingle() { return Promise.resolve({ data: data[0] ?? null }); },
    then(resolve) { resolve({ data }); },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  supabase.from.mockImplementation(query);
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
  expect(posts[0]).toMatchObject({ reporterUsername: "writer", url: "/post/81", isLegacyStatic: false });
  expect(relatedArticles(posts[0], posts).map(p => p.id)).toEqual([79, 78, 80]);
});

test("home and list filter DB cards and use thumbnails with cover fallback", async () => {
  const router = open("/");
  expect(screen.getByRole("status")).toBeTruthy();
  expect((await screen.findByAltText("신규 기사")).src).toBe("https://example.org/small.webp");
  expect(screen.getByAltText("기존 기사").src).toBe("https://example.org/80.webp");
  expect(screen.queryByText("비공개")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "언어·교육" }));
  expect(screen.getAllByRole("img")).toHaveLength(1);
  await act(async () => { await router.navigate("/postlist?category=life"); });
  expect(await screen.findByAltText("신규 기사")).toBeTruthy();
  expect(screen.getAllByRole("img")).toHaveLength(1);
});

test("one page view per loaded DB article across all route shapes, no stale or draft views", async () => {
  const router = open("/post/81");
  expect(trackPageView).not.toHaveBeenCalled();
  expect((await screen.findByText("본문 81")).hasAttribute("onclick")).toBe(false);
  expect(screen.getByRole("article").innerHTML).not.toContain("<script");
  expect(screen.getByRole("banner").style.backgroundImage).toContain("/81.webp");
  expect(screen.getByRole("link", { name: "전우빈 기자" }).getAttribute("href")).toBe("/reporter/writer");
  expect(document.querySelector(".article-end a").textContent).toContain("4기 기사");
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
});

test.each([80, 79])("replaces numeric alias %i and records only the canonical page view", async id => {
  const row = rows.find(item => item.id === id);
  const router = open(`/post/${id}?utm_source=mail#body`);
  await waitFor(() => expect(trackPageView).toHaveBeenCalledTimes(1));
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
  expect(trackPageView).not.toHaveBeenCalled();
});
