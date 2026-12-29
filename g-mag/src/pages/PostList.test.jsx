import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import PostListPage from "./PostList";
import { trackEvent } from "../analytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn(), trackPageView: jest.fn() }));

const cards = () => screen.queryAllByRole("heading", { level: 2 });
const pressed = name => screen.getByRole("button", { name }).getAttribute("aria-pressed");
const renderAt = (entries) => {
  const router = createMemoryRouter([
    { path: "/", element: <main>Home</main> },
    { path: "/postlist", element: <PostListPage /> },
  ], { initialEntries: entries, initialIndex: entries.length - 1 });
  render(<RouterProvider router={router} />);
  return router;
};

beforeEach(() => trackEvent.mockClear());

test("search matches title, tags, reporter and cohort, keeping external parameters on reset", async () => {
  const router = renderAt(["/postlist?utm_source=x&ga=off&fbclid=ref&category=language&q=%20aBItUr%20&sort=views"]);
  const search = screen.getByRole("searchbox", { name: "기사 검색" });
  expect(cards().map(card => card.textContent)).toEqual(["독일의 수능, Abitur"]);
  expect(screen.queryByRole("option", { name: "조회수순" })).toBeNull();
  expect(screen.getByRole("combobox").value).toBe("latest");
  const change = async value => {
    await act(async () => { fireEvent.change(search, { target: { value } }); });
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("q")).toBe(value);
    expect(params.get("category")).toBe("language");
    expect(router.state.historyAction).toBe("REPLACE");
  };
  await change("  #아비투어 ");
  expect(screen.getByText("독일의 수능, Abitur")).toBeTruthy();
  await change("한석");
  expect(cards()).toHaveLength(2);
  await change("4기");
  expect(screen.getByText("독일의 교육과정")).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" })); });
  expect(search.value).toBe("");
  expect(new URLSearchParams(router.state.location.search).has("q")).toBe(false);
  await change("일치하지 않는 단어");
  expect(cards()).toHaveLength(0);
  expect(screen.getByText(/0건/).getAttribute("aria-live")).toBe("polite");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "조건 초기화" })); });
  expect(router.state.location.search).toBe("?utm_source=x&ga=off&fbclid=ref");
  expect(cards()).toHaveLength(64);
});

test.each([
  ["###아비투어 ##대입", "독일의 수능, Abitur"],
  ["한석훈 기자", "독일의 교육과정"],
  ["독일 축제", "미래를 지키는 방법! 독일의 기후 미식 축제"],
  ["독일  문화", "새것보다 오래된 것이 좋다? — 독일의 중고 거래 문화"],
  ["  4기 한석훈 #아비투어 #대입 aBITUR  ", "독일의 수능, Abitur"],
])("search requires all words across article fields for %s", (query, expected) => {
  renderAt(["/postlist?q=" + encodeURIComponent(query)]);
  const titles = cards().map(card => card.textContent);
  expect(titles).toContain(expected);
  expect(titles).not.toContain("옥토버페스트 축제🍻");
});

test("a category in the address filters the list and sets the header", () => {
  renderAt(["/postlist?category=society"]);
  expect(cards()).toHaveLength(13);
  expect(pressed("사회·역사")).toBe("true");
  expect(screen.getByText("독일 사회와 역사를 읽다")).toBeTruthy();
});

test.each(["/postlist", "/postlist?category=", "/postlist?category=LIFE", "/postlist?category=foo"])(
  "%s shows every article under 전체", (url) => {
    renderAt([url]);
    expect(cards()).toHaveLength(64);
    expect(pressed("전체")).toBe("true");
  });

test("switching tabs replaces the address entry and reports the selection", async () => {
  const router = renderAt(["/", "/postlist"]);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "생활·문화" })); });
  expect(router.state.location.search).toBe("?category=life");
  expect(router.state.historyAction).toBe("REPLACE");
  expect(cards()).toHaveLength(26);
  expect(trackEvent).toHaveBeenCalledWith("category_select", { category_id: "life", page_type: "postlist" });

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전체" })); });
  expect(router.state.location.search).toBe("");
  expect(cards()).toHaveLength(64);

  await act(async () => { await router.navigate(-1); });
  expect(router.state.location.pathname).toBe("/");
});

test("switching tabs keeps other query parameters such as campaign tags", async () => {
  const router = renderAt(["/postlist?utm_source=x"]);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "생활·문화" })); });
  expect(new URLSearchParams(router.state.location.search).get("utm_source")).toBe("x");
  expect(new URLSearchParams(router.state.location.search).get("category")).toBe("life");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전체" })); });
  expect(router.state.location.search).toBe("?utm_source=x");
});
