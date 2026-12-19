import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ExchangePage from "./Exchange";
import Interview from "./이군호/1/Content";
import reporters from "./reporters";

const title = "이군호 교수 정년퇴임 기념 인터뷰";
const path = "/exchange/professor-lee";

test("Erfahrungsberichte opens the new interview separately from the article feed", () => {
  render(
    <MemoryRouter initialEntries={["/exchange"]}>
      <Routes>
        <Route path="/exchange" element={<ExchangePage />} />
        <Route path={path} element={<Interview />} />
      </Routes>
    </MemoryRouter>
  );
  const cards = screen.getAllByRole("link").filter(link => link.querySelector("img"));
  expect(cards.map(card => decodeURIComponent(card.getAttribute("href")))).toEqual([
    path, "/post/최장훈/1", "/post/박채은/1",
  ]);
  expect(cards[0].textContent).toContain(title);
  expect(reporters.some(post => post.title === title)).toBe(false);
  fireEvent.click(cards[0]);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
  expect(screen.getByText(/젊은 매거진 · 2026-12-13/)).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: /인터뷰 목록/ }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Erfahrungsberichte");
});

test("the interview preserves the twelve topics, follow-ups, photos and final answer", () => {
  render(<MemoryRouter><Interview /></MemoryRouter>);
  const headings = screen.getAllByRole("heading", { level: 2 });
  const contents = within(screen.getByRole("navigation", { name: "인터뷰 목차" }));
  expect(headings).toHaveLength(12);
  expect(contents.getAllByRole("link", { hidden: true }).map(a => a.hash)).toEqual(
    headings.map(h => "#" + h.id)
  );
  expect(screen.getAllByRole("img")).toHaveLength(8);
  expect(screen.getByText("그렇다면 우리가 책을 읽어야 하는 이유는 무엇일까요?")).toBeTruthy();
  expect(screen.getByText(/그게 제가 생각하는/).textContent).toContain("Ich bin Ich");
  expect(screen.queryByText("이어서 읽기")).toBeNull();
});
