import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router-dom";
import HomePage from "./Home";
import reporters from "./reporters";
import { getArticleMeta } from "../articleMeta";
import { staticArticles } from "../services/articles";
import { trackEvent } from "../analytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn(), trackPageView: jest.fn() }));

const arts = reporters.filter(post => getArticleMeta(post).category === "arts");
const hero = () => screen.getByRole("region", { name: "대표 기사" });
const heroTitle = () => within(hero()).getByRole("heading", { level: 2 }).textContent;
const latest = () => screen.getByRole("region", { name: /최신 기사$/ });
const latestTitles = () => within(latest()).getAllByRole("heading", { level: 3 }).map(heading => heading.textContent);
const titlesWithout = (posts, title) => posts.filter(post => post.title !== title).slice(0, 3).map(post => post.title);
const tab = name => fireEvent.click(within(screen.getByRole("group", { name: "기사 분야" })).getByRole("button", { name }));
const renderHome = () => render(<MemoryRouter><HomePage /></MemoryRouter>);
const daily = () => screen.getByRole("region", { name: /오늘의 추천 기사$/ });
const links = region => within(region).getAllByRole("link").map(link => link.getAttribute("href"));
const refresh = () => fireEvent.click(within(daily()).getByRole("button", { name: "다른 추천" }));
const setClock = time => { clock ??= jest.spyOn(Date, "now"); clock.mockReturnValue(Date.parse(time)); };
// A different reader: nothing stored, no history.
const asNewReader = () => { sessionStorage.clear(); window.history.replaceState(null, ""); };
let random;
let clock;

beforeEach(() => {
  trackEvent.mockClear();
  sessionStorage.clear();
  window.history.replaceState(null, "");
  random = jest.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  jest.useRealTimers();
  random.mockRestore();
  clock?.mockRestore();
  clock = undefined;
});

test("starts on all: one featured article, the three latest others and the full-list link", () => {
  renderHome();
  expect(heroTitle()).toBe(reporters[0].title);
  expect(latestTitles()).toEqual(reporters.slice(1, 4).map(post => post.title));
  expect(screen.getByRole("link", { name: "더 많은 글이 궁금하다면? →" }).getAttribute("href")).toBe("/postlist");
  expect(screen.getByText("충남대학교 독어독문학과 웹매거진 동아리")).toBeTruthy();
});

test("any published article can be featured, not only recent ones", () => {
  random.mockReturnValue(0.9999);
  renderHome();
  expect(heroTitle()).toBe(reporters[reporters.length - 1].title);
  expect(latestTitles()).toEqual(reporters.slice(0, 3).map(post => post.title));
});

test("the static fallback has no view ranking, summary or reading time", () => {
  renderHome();
  expect(screen.queryByRole("heading", { name: /TOP/ })).toBeNull();
  expect(hero().textContent).not.toContain("분 읽기");
  expect(document.querySelector(".home-hero__lead")).toBeNull();
});

test("home no longer promotes the quiz", () => {
  renderHome();
  expect(screen.queryByText(/독문벨/)).toBeNull();
  expect(screen.getAllByRole("link").some(link => link.pathname === "/quiz")).toBe(false);
});

test("choosing a category features and lists only its articles, with its link and subtitle", () => {
  renderHome();
  tab("문학·예술");
  expect(heroTitle()).toBe(arts[0].title);
  expect(latestTitles()).toEqual(titlesWithout(arts, heroTitle()));
  expect(screen.getByRole("link", { name: "이 분야 기사 더 보기 →" }).getAttribute("href")).toBe("/postlist?category=arts");
  expect(screen.getByText("독일의 문학, 음악, 영화와 예술")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("GermanMagazine");
  expect(trackEvent).toHaveBeenCalledWith("category_select", { category_id: "arts", page_type: "home" });
});

test("shuffling always shows a different article, even when the same random number repeats", () => {
  renderHome();
  for (let round = 0; round < 4; round += 1) {
    const before = heroTitle();
    fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
    expect(heroTitle()).not.toBe(before);
    expect(latestTitles()).toEqual(titlesWithout(reporters, heroTitle()));
  }
});

test("each tab keeps its own featured article for the session, and a new session picks again", () => {
  const { unmount } = renderHome();
  fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
  const all = heroTitle();
  random.mockReturnValue(0.5);
  tab("문학·예술");
  const artsTitle = heroTitle();
  tab("전체");
  expect(heroTitle()).toBe(all);
  unmount();

  random.mockReturnValue(0.9999);
  const second = renderHome();
  expect(heroTitle()).toBe(all);
  tab("문학·예술");
  expect(heroTitle()).toBe(artsTitle);
  second.unmount();

  sessionStorage.clear();
  renderHome();
  expect(heroTitle()).toBe(reporters[reporters.length - 1].title);
});

test("going back from an article restores the tab and its featured article; a fresh visit starts on all", async () => {
  const router = createMemoryRouter([
    { path: "/", element: <HomePage /> }, { path: "*", element: <p>기사</p> },
  ]);
  render(<RouterProvider router={router} />);
  tab("문학·예술");
  const title = heroTitle();
  random.mockReturnValue(0.9999);
  await act(async () => { fireEvent.click(within(hero()).getByRole("link")); });
  expect(router.state.location.pathname).toMatch(/^\/post\//);
  await act(async () => { await router.navigate(-1); });
  expect(screen.getByRole("button", { name: "문학·예술" }).getAttribute("aria-pressed")).toBe("true");
  expect(heroTitle()).toBe(title);

  await act(async () => { await router.navigate("/about"); });
  await act(async () => { await router.navigate("/"); });
  expect(screen.getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("true");
});

const pressedTab = () => screen.getByRole("group", { name: "기사 분야" }).querySelector('[aria-pressed="true"]').textContent;
const openRouter = () => {
  const router = createMemoryRouter([
    { path: "/", element: <HomePage /> }, { path: "*", element: <p>기사</p> },
  ]);
  render(<RouterProvider router={router} />);
  return router;
};
// The router builds its history keys from Math.random too, so each step needs its own value.
let step = 0;
const go = (router, to) => act(async () => {
  step += 1;
  random.mockReturnValue(step / 1000);
  await router.navigate(to);
});
const shuffle = value => {
  random.mockReturnValue(value);
  fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
};

test("every home visit in the history keeps its own tab and featured article, back and forward", async () => {
  const router = openRouter();
  tab("문학·예술");
  shuffle(0.3);
  const first = heroTitle();
  await go(router, "/post/1");
  await go(router, "/");
  expect(pressedTab()).toBe("전체");
  // Changing the same tab on the later visit must not leak into the earlier one.
  tab("문학·예술");
  shuffle(0.8);
  expect(heroTitle()).not.toBe(first);
  tab("생활·문화");
  shuffle(0.6);
  const second = heroTitle();

  await go(router, -1);
  await go(router, -1);
  expect(pressedTab()).toBe("문학·예술");
  expect(heroTitle()).toBe(first);

  await go(router, 2);
  expect(pressedTab()).toBe("생활·문화");
  expect(heroTitle()).toBe(second);
});

test("adjacent home entries restore without leaving the page, and a new one starts on all", async () => {
  const router = openRouter();
  tab("문학·예술");
  const first = heroTitle();
  await go(router, "/");
  expect(pressedTab()).toBe("전체");
  await go(router, -1);
  expect(pressedTab()).toBe("문학·예술");
  expect(heroTitle()).toBe(first);
});

test("a reload keeps the visit, but a separate page load does not reuse it", () => {
  const { unmount } = renderHome();
  tab("문학·예술");
  unmount();
  const reloaded = renderHome();
  expect(pressedTab()).toBe("문학·예술");
  reloaded.unmount();
  // A typed address creates a history entry without router state; its router key is "default" again.
  window.history.pushState(null, "");
  renderHome();
  expect(pressedTab()).toBe("전체");
});

test("the history is written after the render, once, even in strict mode", () => {
  const write = jest.spyOn(window.history, "replaceState");
  const duringRender = [];
  function Probe() {
    const page = HomePage();
    duringRender.push(write.mock.calls.length);
    return page;
  }
  render(<StrictMode><MemoryRouter><Probe /></MemoryRouter></StrictMode>);
  expect(Math.max(...duringRender)).toBe(0);
  expect(write).toHaveBeenCalledTimes(1);
  write.mockRestore();
});

test("only the 30 most recent visits are stored", async () => {
  const router = openRouter();
  for (let visit = 0; visit < 32; visit += 1) await go(router, "/");
  const visits = JSON.parse(sessionStorage.getItem("gmag-home-visits"));
  expect(visits).toHaveLength(30);
  expect(visits[29].entry).toBe(router.state.location.key);
});

test("a damaged or outdated stored pick falls back to a random article", () => {
  sessionStorage.setItem("gmag-home-visits", "{broken");
  const { unmount } = renderHome();
  expect(heroTitle()).toBe(reporters[0].title);
  unmount();
  sessionStorage.setItem("gmag-home-visits", JSON.stringify([{ entry: "x", category: "all", picks: { all: "삭제된/1" } }]));
  renderHome();
  expect(heroTitle()).toBe(reporters[0].title);
});

test("home still works when session storage is blocked", () => {
  const read = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  const write = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  renderHome();
  fireEvent.click(screen.getByRole("button", { name: "다른 기사" }));
  expect(heroTitle()).toBe(reporters[1].title);
  read.mockRestore();
  write.mockRestore();
});

test("the daily recommendations stay the same for every reader until midnight in Korea", () => {
  setClock("2026-12-30T15:00:00Z");
  const morning = renderHome();
  const today = links(daily());
  expect(today).toHaveLength(3);
  morning.unmount();

  asNewReader();
  setClock("2026-12-31T14:59:59Z");
  // Another reader gets another featured article from the same four newest ones.
  random.mockReturnValue(1.5 / reporters.length);
  const night = renderHome();
  expect(heroTitle()).toBe(reporters[1].title);
  expect(links(daily())).toEqual(today);
  night.unmount();

  asNewReader();
  setClock("2026-12-31T15:00:00Z");
  renderHome();
  expect(links(daily())).not.toEqual(today);
});

test("a page left open overnight shows the new day's recommendations when the reader returns", () => {
  setClock("2026-12-31T03:00:00Z");
  const { unmount } = renderHome();
  const today = links(daily());
  refresh();
  setClock("2027-01-01T03:00:00Z");
  fireEvent(document, new Event("visibilitychange"));
  const tomorrow = links(daily());
  expect(tomorrow).not.toEqual(today);
  // The new day starts at its own first three, as for any other reader.
  unmount();
  asNewReader();
  renderHome();
  expect(links(daily())).toEqual(tomorrow);
});

test("the featured, latest and recommended articles never repeat each other", () => {
  for (const value of [0, 0.02, 0.3, 0.6, 0.9999]) {
    asNewReader();
    random.mockReturnValue(value);
    const { unmount } = renderHome();
    for (const name of ["전체", "생활·문화", "문학·예술", "사회·역사", "언어·교육"]) {
      tab(name);
      for (let round = 0; round < 3; round += 1) {
        const shown = [...links(hero()), ...links(latest()), ...links(daily())];
        expect(shown).toHaveLength(7);
        expect(new Set(shown).size).toBe(7);
        refresh();
      }
    }
    unmount();
  }
});

test("a category's recommendations carry its name and come only from that category", () => {
  renderHome();
  expect(screen.getByRole("region", { name: "오늘의 추천 기사" })).toBeTruthy();
  tab("문학·예술");
  const region = screen.getByRole("region", { name: "문학·예술 오늘의 추천 기사" });
  within(region).getAllByRole("heading", { level: 3 }).forEach(({ textContent }) => {
    expect(arts.map(post => post.title)).toContain(textContent);
  });
});

test("asking for other recommendations never repeats the previous three and reaches the whole archive", () => {
  renderHome();
  tab("문학·예술");
  const archive = arts.length - 4;
  const seen = new Set(links(daily()));
  for (let round = 0; round < Math.ceil(archive / 3) + 2; round += 1) {
    const before = links(daily());
    refresh();
    const after = links(daily());
    expect(after).toHaveLength(3);
    expect(after.filter(href => before.includes(href))).toEqual([]);
    after.forEach(href => seen.add(href));
  }
  expect(seen.size).toBe(archive);
});

test("going back restores each tab's recommendations; a fresh visit starts at the daily three", async () => {
  const router = openRouter();
  const today = links(daily());
  refresh();
  const all = links(daily());
  tab("문학·예술");
  refresh();
  refresh();
  const artsLinks = links(daily());
  await act(async () => { fireEvent.click(within(daily()).getAllByRole("link")[0]); });
  expect(router.state.location.pathname).toMatch(/^\/post\//);

  await go(router, -1);
  expect(pressedTab()).toBe("문학·예술");
  expect(links(daily())).toEqual(artsLinks);
  tab("전체");
  expect(links(daily())).toEqual(all);

  await go(router, "/");
  expect(links(daily())).toEqual(today);
});

describe("while the page stays in front", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(Date.parse("2026-12-31T14:59:00Z"));
  });

  test("midnight in Korea brings the new day's recommendations, every night", () => {
    renderHome();
    const shown = [links(daily())];
    act(() => { jest.advanceTimersByTime(59_999); });
    expect(links(daily())).toEqual(shown[0]);
    act(() => { jest.advanceTimersByTime(1); });
    shown.push(links(daily()));
    act(() => { jest.advanceTimersByTime(24 * 60 * 60 * 1000); });
    shown.push(links(daily()));
    expect(new Set(shown.map(String)).size).toBe(3);
  });

  test("leaving the page stops the midnight timer", () => {
    const { unmount } = renderHome();
    expect(jest.getTimerCount()).toBe(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  // A sleeping computer stops timers, so the clock can pass midnight without them.
  test.each([
    ["focus", () => fireEvent.focus(window)],
    ["asking for other recommendations", () => refresh()],
  ])("%s after a missed midnight starts the new day at its first three", (_, wake) => {
    const first = renderHome();
    refresh();
    jest.setSystemTime(Date.parse("2026-12-31T23:00:00Z"));
    wake();
    const shown = links(daily());
    first.unmount();
    asNewReader();
    renderHome();
    expect(shown).toEqual(links(daily()));
  });
});

test("forward and reload bring back the same recommendations in the same order", async () => {
  const router = openRouter();
  await go(router, "/");
  refresh();
  refresh();
  const shown = links(daily());
  await go(router, -1);
  expect(links(daily())).not.toEqual(shown);
  await go(router, 1);
  expect(links(daily())).toEqual(shown);
  cleanup();

  const { unmount } = renderHome();
  refresh();
  const beforeReload = links(daily());
  unmount();
  renderHome();
  expect(links(daily())).toEqual(beforeReload);
});

test("choosing another featured article leaves the recommendations in place", () => {
  setClock("2026-12-31T03:00:00Z");
  renderHome();
  for (let round = 0; round < 8; round += 1) refresh();
  const shown = links(daily());
  for (const value of [0.2, 0.4, 0.6, 0.8]) {
    shuffle(value);
    expect(shown).not.toContain(links(hero())[0]);
    expect(links(daily())).toEqual(shown);
  }
});

describe("when an article is published the same day", () => {
  const added = {
    id: 999, title: "방금 발행된 기사", reporter: "전우빈", date: "2026-12-31", url: "/post/999",
    legacyDirectory: null, category: "arts", tags: [], thumbnailImageUrl: "https://example.org/999.webp",
  };
  afterEach(() => { if (staticArticles[0] === added) staticArticles.shift(); });

  test("a restored visit keeps its recommendations, and other ones still do not repeat them", () => {
    for (let day = 10; day < 20; day += 1) {
      asNewReader();
      setClock(`2026-12-${day}T03:00:00Z`);
      const visit = renderHome();
      for (let round = 0; round < 8; round += 1) refresh();
      const shown = links(daily());
      visit.unmount();

      staticArticles.unshift(added);
      const restored = renderHome();
      expect(links(latest())).toContain(added.url);
      expect(links(daily())).toEqual(shown);
      refresh();
      expect(links(daily()).filter(href => shown.includes(href))).toEqual([]);
      restored.unmount();
      staticArticles.shift();
    }
  });
});
