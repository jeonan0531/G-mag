import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ScrollToTopButton from "./ScrollToTopButton";

const originalMatchMedia = window.matchMedia;
const button = () => screen.queryByRole("button", { name: "맨 위로 이동" });

afterEach(() => {
  window.scrollY = 0;
  window.matchMedia = originalMatchMedia;
  jest.restoreAllMocks();
});

test.each([[true, "auto"], [false, "smooth"]])("at 400px scroll to top respects reduced motion %s", (reduced, behavior) => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  window.matchMedia = query => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" });
  window.scrollY = 399;
  render(<MemoryRouter><ScrollToTopButton /></MemoryRouter>);
  expect(button()).toBeNull();
  window.scrollY = 400;
  fireEvent.scroll(window);
  fireEvent.click(button());
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0, behavior }));
  window.scrollY = 0;
  fireEvent.scroll(window);
  expect(button()).toBeNull();
});

test.each(["/login", "/studio", "/studio/edit/2", "/admin", "/admin/users"])("hidden on %s", path => {
  window.scrollY = 500;
  render(<MemoryRouter initialEntries={[path]}><ScrollToTopButton /></MemoryRouter>);
  expect(button()).toBeNull();
});
