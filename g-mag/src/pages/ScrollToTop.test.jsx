import { act, render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import ScrollToTop from "./ScrollToTop";

test("navigation resets both axes after the destination renders, without smooth scrolling", async () => {
  const originalRestoration = window.history.scrollRestoration;
  document.documentElement.style.scrollBehavior = "smooth";
  const observations = [];
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(options => {
    observations.push({ options, behavior: document.documentElement.style.scrollBehavior,
      destination: document.querySelector("main")?.textContent });
  });
  const router = createMemoryRouter([{
    path: "/", element: <><ScrollToTop /><Outlet /></>, children: [
      { index: true, element: <main>Home</main> },
      { path: "postlist", element: <main>Latest articles</main> },
    ],
  }]);
  const view = render(<RouterProvider router={router} />);
  try {
    expect(window.history.scrollRestoration).toBe("manual");
    await act(async () => { await router.navigate("/postlist"); });
    expect(observations.at(-1)).toEqual({ options: { top: 0, left: 0, behavior: "instant" },
      behavior: "auto", destination: "Latest articles" });
    expect(document.documentElement.style.scrollBehavior).toBe("smooth");
    await act(async () => { await router.navigate(-1); });
    expect(observations.at(-1).destination).toBe("Home");
  } finally {
    view.unmount();
    router.dispose();
    scroll.mockRestore();
    document.documentElement.style.scrollBehavior = "";
  }
  expect(window.history.scrollRestoration).toBe(originalRestoration);
});

test("changing only the article list filters keeps the scroll position", async () => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  const router = createMemoryRouter([{
    path: "/", element: <><ScrollToTop /><Outlet /></>, children: [
      { index: true, element: <main>Home</main> },
      { path: "postlist", element: <main>Articles</main> },
    ],
  }], { initialEntries: ["/postlist"] });
  const view = render(<RouterProvider router={router} />);
  try {
    scroll.mockClear();
    await act(async () => { await router.navigate("/postlist?category=arts", { replace: true }); });
    await act(async () => { await router.navigate("/postlist?category=arts&q=abc&sort=views", { replace: true }); });
    await act(async () => { await router.navigate("/postlist", { replace: true }); });
    expect(scroll).not.toHaveBeenCalled();
    await act(async () => { await router.navigate("/"); });
    expect(scroll).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    router.dispose();
    scroll.mockRestore();
  }
});
