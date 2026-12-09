import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import PostPage from "./Post";

test.each(["/post", "/post/4기/박윤아/1", "/post/5기/전우빈/1", "/post/전우빈/999"])("invalid article %s shows a recoverable message", (url) => {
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
  scroll.mockRestore();
});
