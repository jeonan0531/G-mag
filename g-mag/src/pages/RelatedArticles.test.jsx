import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RelatedArticles from "./RelatedArticles";
import reporters from "./reporters";
import { CATEGORIES } from "../articleMeta";
import { trackEvent } from "../analytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn(), trackPageView: jest.fn() }));

const renderFor = (props) => render(<MemoryRouter><RelatedArticles {...props} /></MemoryRouter>);
const bundesliga = reporters.find(post => post.reporter === "이지혁" && post.id === 2);

beforeEach(() => trackEvent.mockClear());

test("shows plain-text tags and up to three related articles, series partner first", () => {
  renderFor({ post: bundesliga });
  expect(screen.getByText("#축구")).toBeTruthy();
  expect(screen.getByText("#축구").closest("a, button")).toBeNull();
  expect(screen.getByRole("heading", { name: "이어서 읽기" })).toBeTruthy();
  const cards = screen.getAllByRole("link");
  expect(cards.length).toBeLessThanOrEqual(3);
  expect(cards[0].querySelector(".card-title").textContent).toBe("분데스리가 그리고 대한민국 2");
});

test("clicking a related card reports from, to and position", () => {
  renderFor({ post: bundesliga });
  fireEvent.click(screen.getAllByRole("link")[0]);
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
