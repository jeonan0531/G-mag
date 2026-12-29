import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HomePage from "./Home";
import reporters from "./reporters";
import { getArticleMeta } from "../articleMeta";
import { trackEvent } from "../analytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn(), trackPageView: jest.fn() }));

const cardTitles = () => screen.queryAllByRole("heading", { level: 2 }).map(heading => heading.textContent);
const renderHome = () => render(<MemoryRouter><HomePage /></MemoryRouter>);

beforeEach(() => trackEvent.mockClear());

test("starts on all: latest nine articles, the full-list link and the magazine subtitle", () => {
  renderHome();
  expect(cardTitles()).toEqual(reporters.slice(0, 9).map(post => post.title));
  expect(screen.getByRole("link", { name: "더 많은 글이 궁금하다면? →" }).getAttribute("href")).toBe("/postlist");
  expect(screen.getByText("충남대학교 독어독문학과 웹매거진 동아리")).toBeTruthy();
});

test("home no longer promotes the quiz", () => {
  renderHome();
  expect(screen.queryByText(/독문벨/)).toBeNull();
  expect(screen.getAllByRole("link").some(link => link.pathname === "/quiz")).toBe(false);
});

test("choosing a category shows its latest articles, a category link and its subtitle", () => {
  renderHome();
  fireEvent.click(screen.getByRole("button", { name: "문학·예술" }));
  const titles = cardTitles();
  const arts = reporters.filter(post => getArticleMeta(post).category === "arts");
  expect(titles).toEqual(arts.slice(0, 9).map(post => post.title));
  expect(screen.getByRole("link", { name: "이 분야 기사 더 보기 →" }).getAttribute("href")).toBe("/postlist?category=arts");
  expect(screen.getByText("독일의 문학, 음악, 영화와 예술")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("GermanMagazine");
  expect(trackEvent).toHaveBeenCalledWith("category_select", { category_id: "arts", page_type: "home" });
});

test("switching back to all restores the latest nine articles", () => {
  renderHome();
  fireEvent.click(screen.getByRole("button", { name: "언어·교육" }));
  const language = reporters.filter(post => getArticleMeta(post).category === "language");
  expect(cardTitles()).toEqual(language.slice(0, 9).map(post => post.title));
  fireEvent.click(within(screen.getByRole("group", { name: "기사 분야" })).getByRole("button", { name: "전체" }));
  expect(cardTitles()).toEqual(reporters.slice(0, 9).map(post => post.title));
  expect(trackEvent).toHaveBeenLastCalledWith("category_select", { category_id: "all", page_type: "home" });
});
