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

test("a category in the address filters the list and sets the header", () => {
  renderAt(["/postlist?category=society"]);
  expect(cards()).toHaveLength(12);
  expect(pressed("사회·역사")).toBe("true");
  expect(screen.getByText("독일 사회와 역사를 읽다")).toBeTruthy();
});

test.each(["/postlist", "/postlist?category=", "/postlist?category=LIFE", "/postlist?category=foo"])(
  "%s shows every article under 전체", (url) => {
    renderAt([url]);
    expect(cards()).toHaveLength(56);
    expect(pressed("전체")).toBe("true");
  });

test("switching tabs replaces the address entry and reports the selection", async () => {
  const router = renderAt(["/", "/postlist"]);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "생활·문화" })); });
  expect(router.state.location.search).toBe("?category=life");
  expect(router.state.historyAction).toBe("REPLACE");
  expect(cards()).toHaveLength(24);
  expect(trackEvent).toHaveBeenCalledWith("category_select", { category_id: "life", page_type: "postlist" });

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "전체" })); });
  expect(router.state.location.search).toBe("");
  expect(cards()).toHaveLength(56);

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
