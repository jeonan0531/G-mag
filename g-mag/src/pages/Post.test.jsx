import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import PostPage from "./Post";

test.each(["/post", "/post/4기/박윤아/999", "/post/5기/전우빈/1", "/post/전우빈/999"])("invalid article %s shows a recoverable message", (url) => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(<MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/post" element={<PostPage />} />
    <Route path="/post/:name/:id" element={<PostPage />} />
    <Route path="/post/:cohort/:name/:id" element={<PostPage />} />
  </Routes></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "기사를 찾을 수 없습니다" })).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe("/postlist");
  scroll.mockRestore();
});

test("tags and related reading appear only after the article body has loaded", async () => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(<MemoryRouter initialEntries={["/post/이지혁/2"]}><Routes>
    <Route path="/post/:name/:id" element={<PostPage />} />
  </Routes></MemoryRouter>);
  expect(screen.getByRole("status")).toBeTruthy();
  expect(screen.queryByText("#축구")).toBeNull();
  expect(await screen.findByRole("heading", { name: "이어서 읽기" })).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("button", { name: "기사 링크 복사" })).toBeTruthy();
  const next = screen.getByRole("link", { name: /다음 편/ });
  expect(decodeURIComponent(next.pathname)).toBe("/post/이지혁/3");
  expect(next.compareDocumentPosition(screen.getByText("#축구")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  scroll.mockRestore();
});

test("the new reporter's first article opens with its title and tags", async () => {
  render(<MemoryRouter initialEntries={["/post/4기/박윤아/1"]}><Routes>
    <Route path="/post/:cohort/:name/:id" element={<PostPage />} />
  </Routes></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "대학 서열이 없는 국가" })).toBeTruthy();
  expect(await screen.findByText(/전에 독일인 친구를 사귄 적이 있다/)).toBeTruthy();
  expect(screen.getByText("#독일대학")).toBeTruthy();
});
