import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SeriesNav from "./SeriesNav";

const items = ["시작", "중간", "마지막"].map((title, i) => ({
  id: i + 1, key: String(i + 1), title, url: "/post/" + (i + 1), date: "2026-01-01",
}));

test("only multi-part series offer navigation", () => {
  const { rerender } = render(<SeriesNav />);
  expect(screen.queryByRole("navigation")).toBeNull();
  rerender(<SeriesNav seriesInfo={{ items: items.slice(0, 1), index: 0 }} />);
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("series cards follow reading order and the expanded index marks the current article", () => {
  render(<MemoryRouter><SeriesNav seriesInfo={{ title: "독일 여행", items, index: 1 }} /></MemoryRouter>);
  expect(screen.getByText("독일 여행")).toBeTruthy();
  expect(screen.getByText("2 / 3편")).toBeTruthy();
  expect(screen.getByRole("link", { name: /이전 편.*시작/ }).pathname).toBe("/post/1");
  expect(screen.getByRole("link", { name: /다음 편.*마지막/ }).pathname).toBe("/post/3");
  fireEvent.click(screen.getByText("전체 연작 목차"));
  expect(screen.getByRole("link", { current: "page" }).pathname).toBe("/post/2");
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

test.each([[0, "이전 편"], [2, "다음 편"]])("series endpoint %i hides the unavailable direction", (index, label) => {
  render(<MemoryRouter><SeriesNav seriesInfo={{ items, index }} /></MemoryRouter>);
  expect(screen.getByText("연작 기사")).toBeTruthy();
  expect(screen.queryByText(label)).toBeNull();
});
