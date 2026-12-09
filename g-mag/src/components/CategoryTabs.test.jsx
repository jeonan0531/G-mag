import { fireEvent, render, screen } from "@testing-library/react";
import CategoryTabs from "./CategoryTabs";
import { categoryHeader } from "../categoryHeader";

test("shows all five tabs in order and marks only the selected one", () => {
  render(<CategoryTabs selected="arts" onSelect={() => {}} />);
  const group = screen.getByRole("group", { name: "기사 분야" });
  const buttons = Array.from(group.querySelectorAll("button"));
  expect(buttons.map(button => button.textContent)).toEqual(["전체", "생활·문화", "문학·예술", "사회·역사", "언어·교육"]);
  expect(buttons.map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false", "false"]);
  expect(buttons.every(button => button.getAttribute("type") === "button")).toBe(true);
});

test("selecting another tab reports its id; re-selecting the current tab does nothing", () => {
  const onSelect = jest.fn();
  render(<CategoryTabs selected="arts" onSelect={onSelect} />);
  fireEvent.click(screen.getByRole("button", { name: "사회·역사" }));
  fireEvent.click(screen.getByRole("button", { name: "문학·예술" }));
  fireEvent.click(screen.getByRole("button", { name: "전체" }));
  expect(onSelect.mock.calls).toEqual([["society"], ["all"]]);
});

test("the header keeps the magazine image and subtitle for all and switches per category", () => {
  expect(categoryHeader("all").subtitle).toBe("충남대학교 독어독문학과 웹메거진 동아리");
  expect(categoryHeader("language").subtitle).toBe("독일어와 독일의 교육, 유학 이야기");
  const urls = ["all", "life", "arts", "society", "language"].map(id => categoryHeader(id).backgroundUrl);
  expect(new Set(urls).size).toBe(5);
  expect(urls.every(Boolean)).toBe(true);
});
