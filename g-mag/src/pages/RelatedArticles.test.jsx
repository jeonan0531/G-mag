import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RelatedArticles from "./RelatedArticles";
import reporters from "./reporters";
import { CATEGORIES } from "../articleMeta";
import { trackEvent } from "../analytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn(), trackPageView: jest.fn() }));

const renderFor = (props) => render(<MemoryRouter><RelatedArticles {...props} /></MemoryRouter>);
const bundesliga = reporters.find(post => post.reporter === "이지혁" && post.id === 2);

beforeEach(() => trackEvent.mockClear());

const cards = () => screen.getAllByRole("listitem").map(item => within(item).getByRole("link"));

test("tags link to a search and up to three related articles follow, series partner first", () => {
  renderFor({ post: bundesliga });
  expect(screen.getByRole("link", { name: "#축구" }).getAttribute("href")).toBe(`/postlist?q=${encodeURIComponent("축구")}`);
  expect(screen.getByRole("heading", { level: 2, name: "이어서 읽기" })).toBeTruthy();
  expect(cards().length).toBeLessThanOrEqual(3);
  expect(within(cards()[0]).getByRole("heading", { level: 3 }).textContent).toBe("분데스리가 그리고 대한민국 2");
  expect(cards()[0].querySelector(".category-badge")).toBeTruthy();
  expect(cards()[0].querySelector("img")).toBeTruthy();
});

test("tags with reserved characters stay one search word in the address", () => {
  const post = { reporter: "A", id: 1, date: "2024-01-01", title: "A1", category: "life", tags: ["R&B 음악"] };
  renderFor({ post, posts: [post] });
  const url = new URL(screen.getByRole("link", { name: "#R&B 음악" }).href);
  expect(url.searchParams.get("q")).toBe("R&B 음악");
});

test("clicking a related card reports from, to and position", () => {
  renderFor({ post: bundesliga });
  fireEvent.click(cards()[0]);
  expect(trackEvent).toHaveBeenCalledTimes(1);
  expect(trackEvent).toHaveBeenCalledWith("related_article_click",
    { from_article: "이지혁/2", to_article: "이지혁/3", position: 1 });
});

test("an article that shares no tags keeps its tags but hides the related section", () => {
  const lonely = { reporter: "A", id: 1, date: "2024-01-01", title: "A1" };
  const other = { reporter: "B", id: 1, date: "2024-01-02", title: "B1" };
  const data = { categories: CATEGORIES, series: [], articles: {
    "A/1": { category: "life", tags: ["혼자"] }, "B/1": { category: "life", tags: ["다른"] } } };
  renderFor({ post: lonely, posts: [lonely, other], data });
  expect(screen.getByText("#혼자")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "이어서 읽기" })).toBeNull();
});

test("an article without metadata renders nothing", () => {
  const { container } = renderFor({ post: { reporter: "없음", id: 1, date: "2024-01-01", title: "x" } });
  expect(container.innerHTML).toBe("");
});
