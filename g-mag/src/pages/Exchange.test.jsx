import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ExchangePage from "./Exchange";
import LeeInterview from "./이군호/1/Content";
import JangInterview from "./장채홍/1/Content";
import reporters from "./reporters";

const leeTitle = "이군호 교수 정년퇴임 기념 인터뷰";
const leePath = "/exchange/professor-lee";
const jangTitle = "24학번 장채홍 선배의 독일 교환학생 인터뷰";
const jangPath = "/exchange/jang-chaehong";

test("Erfahrungsberichte opens both standalone interviews separately from the article feed", () => {
  render(
    <MemoryRouter initialEntries={["/exchange"]}>
      <Routes>
        <Route path="/exchange" element={<ExchangePage />} />
        <Route path={jangPath} element={<JangInterview />} />
        <Route path={leePath} element={<LeeInterview />} />
      </Routes>
    </MemoryRouter>
  );
  const cards = screen.getAllByRole("link").filter(link => link.querySelector("img"));
  expect(cards.map(card => decodeURIComponent(card.getAttribute("href")))).toEqual([
    jangPath, leePath, "/post/최장훈/1", "/post/박채은/1",
  ]);
  expect(cards[0].textContent).toContain(jangTitle);
  expect(cards[1].textContent).toContain(leeTitle);
  expect(reporters.some(post => post.title === jangTitle || post.title === leeTitle)).toBe(false);

  fireEvent.click(cards[0]);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(jangTitle);
  expect(screen.getByText(/이지민, 안희원 · 2026-12-13/)).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: /인터뷰 목록/ }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Erfahrungsberichte");

  const cardsAfterReturn = screen.getAllByRole("link").filter(link => link.querySelector("img"));
  fireEvent.click(cardsAfterReturn[1]);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(leeTitle);
  expect(screen.getByText(/젊은 매거진 · 2026-12-13/)).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: /인터뷰 목록/ }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Erfahrungsberichte");
});

test("Professor Lee interview preserves the twelve topics, follow-ups, photos and final answer", () => {
  render(<MemoryRouter><LeeInterview /></MemoryRouter>);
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
  expect(screen.getByRole("button", { name: "기사 링크 복사" })).toBeTruthy();
});

test("Jang Chaehong interview preserves all six sections, thirteen questions, photos and credits", () => {
  render(<MemoryRouter><JangInterview /></MemoryRouter>);
  const headings = screen.getAllByRole("heading", { level: 2 });
  const contents = within(screen.getByRole("navigation", { name: "인터뷰 목차" }));
  expect(headings).toHaveLength(6);
  expect(contents.getAllByRole("link", { hidden: true }).map(a => a.hash)).toEqual(
    headings.map(h => "#" + h.id)
  );
  expect(screen.getAllByRole("img")).toHaveLength(9);
  expect(screen.getByText(/2025년 2학기에 한 학기 동안 독일 튀빙겐 대학교에서/)).toBeTruthy();
  expect(screen.getByText(/노르웨이 트롬쇠/)).toBeTruthy();
  expect(screen.getAllByText(/^Q\d+ · 이지민, 안희원$/)).toHaveLength(13);
  expect(screen.getByText(/25학번 이지민, 25학번 안희원/)).toBeTruthy();
  expect(screen.getByText(/24학번 장채홍 선배님/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /충남대학교 국제교류본부/ }).getAttribute("href")).toBe(
    "https://cnuint.cnu.ac.kr/cnuint/index.do"
  );
  expect(screen.queryByText("이어서 읽기")).toBeNull();
  expect(screen.getByRole("button", { name: "기사 링크 복사" })).toBeTruthy();
});
