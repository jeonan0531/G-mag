import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import AnalyticsTracker from "../components/AnalyticsTracker";
import { trackPageView } from "../analytics";
import { AuthProvider } from "../contexts/AuthContext";
import ProtectedRoute from "../components/ProtectedRoute";
import { legacyUsername } from "../lib/legacyUsername";
import { fetchReporters } from "../services/reporters";
import Login from "./Login";
import Reporters from "./ReportersPage";
import ReporterProfile from "./ReporterProfile";
import Header from "./Header";

jest.mock("../lib/supabase", () => ({ isSupabaseConfigured: false, supabase: null }));
jest.mock("../analytics", () => ({ trackPageView: jest.fn(), markPrivateNavigation: jest.fn() }));

function open(path) {
  const router = createMemoryRouter([{
    path: "/", element: <><AnalyticsTracker /><Header /><Outlet /></>,
    children: [
      { path: "reporters", element: <Reporters /> },
      { path: "reporter/:username", element: <ReporterProfile /> },
      { path: "login", element: <Login /> },
      { path: "studio/*", element: <ProtectedRoute /> },
      { path: "admin/*", element: <p>Admin</p> },
    ],
  }], { initialEntries: [path] });
  render(<StrictMode><AuthProvider><RouterProvider router={router} /></AuthProvider></StrictMode>);
  return router;
}

test("groups the static 64 articles by 20 reporters, preserves both cohorts and legacy links", async () => {
  const rows = await fetchReporters();
  expect(rows).toHaveLength(20);
  expect(rows.reduce((sum, row) => sum + row.articleCount, 0)).toBe(64);
  const author = rows.find(row => row.name === "전우빈");
  expect(author.cohorts).toEqual(["기존", "4기"]);
  const router = open("/reporters");
  expect(await screen.findByText("20명")).toBeTruthy();
  const banner = screen.getByRole("banner");
  expect(banner.contains(screen.getByRole("heading", { level: 1, name: "젊은 매거진 기자단" }))).toBe(true);
  expect(within(banner).getByText("「젊은(German) 매거진」을 만드는 기자들입니다.")).toBeTruthy();
  expect(screen.getByRole("navigation").classList.contains("desk-nav")).toBe(false);
  expect(document.title).toBe("젊은 매거진 기자단 | German Magazine");
  for (const [label, count] of [["4기", 8], ["이전 기수", 13]]) {
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(screen.getByText(count + "명")).toBeTruthy();
    expect(screen.getByText("전우빈")).toBeTruthy();
  }
  fireEvent.click(screen.getByText("전우빈"));
  expect(await screen.findByRole("heading", { name: "전우빈 기자" })).toBeTruthy();
  expect(screen.getByRole("navigation").classList.contains("desk-nav")).toBe(true);
  expect(router.state.location.pathname).toBe("/reporter/" + legacyUsername("전우빈"));
  const links = within(screen.getByRole("main")).getAllByRole("link");
  expect(links.filter(link => link.pathname.startsWith("/post/"))).toHaveLength(author.articleCount);
  for (const link of links) expect(within(link).queryByRole("link")).toBeNull();
  await waitFor(() => expect(trackPageView).toHaveBeenCalledTimes(2));
  expect(trackPageView).toHaveBeenLastCalledWith({
    pagePath: router.state.location.pathname, pageTitle: "전우빈 기자 | German Magazine",
  });
  await act(async () => { await router.navigate("/reporter/nobody"); });
  expect(await screen.findByText("기자를 찾을 수 없습니다")).toBeTruthy();
  expect(trackPageView).toHaveBeenCalledTimes(2);
});

test("unconfigured studio redirects to a disconnected login and private routes never track", async () => {
  const router = open("/studio/profile");
  expect(await screen.findByText("백엔드가 아직 연결되지 않았습니다")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/login");
  expect(screen.getByText(/프로필에 입력한 이름/)).toBeTruthy();
  expect(screen.queryByLabelText("비밀번호")).toBeNull();
  for (const path of ["/studio", "/studio/new", "/admin", "/admin/users", "/login?from=profile"]) {
    await act(async () => { await router.navigate(path); });
  }
  expect(trackPageView).not.toHaveBeenCalled();
  const toggle = screen.getByRole("button", { name: "메뉴 열기 및 닫기" });
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("link", { name: "Redaktion" }));
  expect(await screen.findByText("20명")).toBeTruthy();
  await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));
});
