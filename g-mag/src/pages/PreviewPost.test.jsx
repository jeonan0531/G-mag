import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PreviewPost from "./PreviewPost";
import reporters from "./reporters";

const renderCard = props => render(<MemoryRouter><PreviewPost {...props} /></MemoryRouter>);
const early = reporters.find(post => !post.cohort);
const recent = reporters.find(post => post.cohort);

test("every generation gets the same card with its category badge", () => {
  const { container, unmount } = renderCard({ post: early });
  const classes = container.firstChild.firstChild.className;
  expect(container.querySelector(".category-badge")).toBeTruthy();
  unmount();
  const next = renderCard({ post: recent });
  expect(next.container.firstChild.firstChild.className).toBe(classes);
  expect(next.container.querySelector(".category-badge")).toBeTruthy();
});

test("a standalone card without category metadata has no badge", () => {
  const { container } = renderCard({ to: "/exchange/1", title: "인터뷰", meta: "2026-12-01", bgImg: "./이군호/1/" });
  expect(screen.getByRole("heading", { level: 2, name: "인터뷰" })).toBeTruthy();
  expect(screen.getByText("2026-12-01")).toBeTruthy();
  expect(container.querySelector(".category-badge")).toBeNull();
});

test("the heading level can follow the page outline", () => {
  renderCard({ post: recent, heading: "h3" });
  expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(recent.title);
});
