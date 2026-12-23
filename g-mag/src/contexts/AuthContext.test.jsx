import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { AuthProvider } from "./AuthContext";
import ProtectedRoute from "../components/ProtectedRoute";
import AnalyticsTracker from "../components/AnalyticsTracker";
import { trackPageView } from "../analytics";
import Login from "../pages/Login";
import Header from "../pages/Header";
import StudioProfile from "../pages/StudioProfile";
import Studio from "../pages/Studio";
import ReporterProfile from "../pages/ReporterProfile";
import { supabase } from "../lib/supabase";
import { compressImage, uploadImage } from "../lib/imageUpload";
import { fetchReporters, updateMyProfile } from "../services/reporters";

jest.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: jest.fn(),
    auth: {
      getSession: jest.fn(), getUser: jest.fn(), onAuthStateChange: jest.fn(), refreshSession: jest.fn(),
      signInWithPassword: jest.fn(), signOut: jest.fn(), updateUser: jest.fn(),
    },
  },
}));
jest.mock("../lib/imageUpload", () => ({ compressImage: jest.fn(), uploadImage: jest.fn() }));
jest.mock("../analytics", () => ({ trackPageView: jest.fn(), markPrivateNavigation: jest.fn() }));

const user = { id: "auth1" };
const session = { user };
const auth = supabase.auth;
const update = jest.fn();
const unsubscribe = jest.fn();
let row, notify;

function query(table) {
  let rows = {
    gmag_reporters: row ? [row] : [],
    gmag_public_reporters: row ? [row] : [],
    gmag_articles: [
      { id: 10, reporter_id: "r1", status: "published", title: "첫 기사", cover_image_url: "https://a.com/photo.png" },
      { id: 11, reporter_id: "r1", status: "draft", title: "미발행" },
      { id: 12, reporter_id: "r2", status: "published", title: "다른 사람" },
    ],
  }[table];
  let payload;
  return {
    select() { return this; },
    order() { return this; },
    eq(key, value) { rows = rows.filter(item => item[key] === value); return this; },
    update(fields) { update(fields); payload = fields; return this; },
    maybeSingle() { return Promise.resolve({ data: rows[0] || null }); },
    single() {
      if (!rows.length) return Promise.resolve({ error: new Error("No matches") });
      Object.assign(rows[0], payload);
      return Promise.resolve({ data: { ...rows[0] } });
    },
    then(resolve) { resolve({ data: rows }); },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  row = {
    id: "r1", username: "sally", name: "홍길동", auth_user_id: user.id,
    is_active: true, must_change_password: false, role: "reporter",
    cohorts: ["4기"], bio: "안녕하세요", links: {}, avatar_url: null,
  };
  supabase.from.mockImplementation(query);
  auth.onAuthStateChange.mockImplementation(callback => {
    notify = callback;
    return { data: { subscription: { unsubscribe } } };
  });
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.getUser.mockResolvedValue({ data: { user } });
  auth.signInWithPassword.mockImplementation(async () => {
    notify("SIGNED_IN", session);
    return { data: { user, session } };
  });
  auth.signOut.mockImplementation(async () => {
    notify("SIGNED_OUT", null);
    return { error: null };
  });
  auth.updateUser.mockImplementation(async () => {
    notify("USER_UPDATED", session);
    return { data: { user } };
  });
});

function open(path) {
  const router = createMemoryRouter([{
    path: "/", element: <><AnalyticsTracker /><Header /><Outlet /></>,
    children: [
      { path: "login", element: <Login /> },
      { path: "studio", element: <ProtectedRoute />, children: [
        { index: true, element: <Studio /> },
        { path: "profile", element: <StudioProfile /> },
      ] },
      { path: "reporter/:username", element: <ReporterProfile /> },
    ],
  }], { initialEntries: [path] });
  render(<StrictMode><AuthProvider><RouterProvider router={router} /></AuthProvider></StrictMode>);
  return router;
}

const input = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = name => fireEvent.click(screen.getByRole("button", { name }));
async function login(name = " Sally ") {
  await screen.findByLabelText("아이디");
  input("아이디", name);
  input("비밀번호", "temporary");
  await act(async () => { click("로그인"); });
}

test.each(["missing", "inactive", "other"])("rejects %s account on password login", async variant => {
  if (variant === "missing") row = null;
  if (variant === "inactive") row.is_active = false;
  if (variant === "other") row.auth_user_id = "other";
  open("/login");
  await login();
  expect((await screen.findByRole("alert")).textContent).toBe("등록된 젊은 매거진 기자 계정이 아닙니다");
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("스튜디오")).toBeNull();
});

test("rejects an unrelated restored session before displaying protected content", async () => {
  row = null;
  auth.getSession.mockResolvedValue({ data: { session } });
  open("/studio/profile");
  expect(await screen.findByText("등록된 젊은 매거진 기자 계정이 아닙니다")).toBeTruthy();
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("프로필 저장")).toBeNull();
});

test("auth state events require verification and a late success cannot undo sign-out", async () => {
  let finish;
  supabase.from.mockImplementationOnce(table => ({
    ...query(table), maybeSingle: () => new Promise(resolve => { finish = resolve; }),
  }));
  open("/login");
  await screen.findByLabelText("아이디");
  act(() => notify("SIGNED_IN", session));
  await waitFor(() => expect(finish).toBeDefined());
  act(() => notify("SIGNED_OUT", null));
  await act(async () => finish({ data: row }));
  expect(screen.getByLabelText("아이디")).toBeTruthy();
  expect(screen.queryByText("스튜디오")).toBeNull();
});

test.each(["network", "503"])("keeps the same editor and unsaved text after a %s recheck failure", async failure => {
  auth.getSession.mockResolvedValue({ data: { session } });
  const router = open("/studio/profile");
  const bio = await screen.findByLabelText("한 줄 소개");
  input("한 줄 소개", "저장하지 않은 소개");
  supabase.from.mockImplementationOnce(table => ({
    ...query(table),
    maybeSingle: async () => {
      if (failure === "network") throw new TypeError("Failed to fetch");
      return { data: null, error: { message: "Unavailable" }, status: 503 };
    },
  }));
  act(() => notify("SIGNED_IN", session));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/studio/profile");
  expect(screen.getByLabelText("한 줄 소개")).toBe(bio);
  expect(bio.value).toBe("저장하지 않은 소개");
  expect(auth.signOut).not.toHaveBeenCalled();
  act(() => notify("SIGNED_IN", session));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(screen.getByLabelText("한 줄 소개").value).toBe("저장하지 않은 소개");
});

async function recheckExpiredSession(result) {
  auth.getSession.mockResolvedValue({ data: { session } });
  const router = open("/studio/profile");
  const bio = await screen.findByLabelText("한 줄 소개");
  input("한 줄 소개", "작성 중");
  const unauthorized = { status: 401, error: new Error("expired") };
  const lookup = jest.fn().mockResolvedValueOnce(unauthorized)
    .mockResolvedValue(result === "restored" ? { data: { ...row } } : unauthorized);
  if (result === "network") lookup.mockRejectedValue(new TypeError("Failed to fetch"));
  if (result === "503") lookup.mockResolvedValue({ status: 503, error: new Error("Unavailable") });
  supabase.from.mockImplementation(table => ({ ...query(table), maybeSingle: lookup }));
  auth.refreshSession.mockImplementation(async () => {
    if (result === "expired") return { error: new Error("expired") };
    notify("TOKEN_REFRESHED", session);
    return { data: { session } };
  });
  act(() => notify("SIGNED_IN", session));
  return { router, bio, lookup };
}

test("refreshes a 401 once without remounting the studio", async () => {
  const { bio, lookup } = await recheckExpiredSession("restored");
  await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText("한 줄 소개")).toBe(bio);
  expect(bio.value).toBe("작성 중");
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(auth.refreshSession).toHaveBeenCalledTimes(1);
});

test.each(["network", "503"])("preserves unsaved input when recheck after successful refresh fails (%s)", async result => {
  const { bio, lookup } = await recheckExpiredSession(result);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("한 줄 소개")).toBe(bio);
  expect(bio.value).toBe("작성 중");
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(auth.refreshSession).toHaveBeenCalledTimes(1);
});

test.each(["denied", "expired"])("closes the editor after a failed 401 recovery (%s)", async result => {
  const { router, lookup } = await recheckExpiredSession(result);
  await screen.findByLabelText("아이디");
  expect(router.state.location.pathname).toBe("/login");
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledTimes(result === "expired" ? 1 : 2);
  expect(auth.refreshSession).toHaveBeenCalledTimes(1);
});

test("profile errors use a Korean network message", async () => {
  auth.getSession.mockResolvedValue({ data: { session } });
  open("/studio/profile");
  await screen.findByLabelText("한 줄 소개");
  auth.getUser.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  click("프로필 저장");
  expect(await screen.findByText(/네트워크 연결/)).toBeTruthy();
});

test.each(["inactive", "missing", "other"])("closes the editor on confirmed %s membership", async reason => {
  auth.getSession.mockResolvedValue({ data: { session } });
  const router = open("/studio/profile");
  await screen.findByLabelText("한 줄 소개");
  input("한 줄 소개", "편집 중");
  const data = reason === "missing" ? null : {
    ...row, is_active: reason !== "inactive", auth_user_id: reason === "other" ? "other" : user.id,
  };
  supabase.from.mockImplementationOnce(table => ({ ...query(table), maybeSingle: async () => ({ data }) }));
  act(() => notify("SIGNED_IN", session));
  expect(await screen.findByText("등록된 젊은 매거진 기자 계정이 아닙니다")).toBeTruthy();
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText("한 줄 소개")).toBeNull();
  expect(router.state.location.pathname).toBe("/login");
});

test.each([false, true])("a lookup error cannot authorize a new session (switching accounts: %s)", async switching => {
  auth.getSession.mockResolvedValue({ data: { session } });
  if (switching) {
    open("/studio/profile");
    await screen.findByLabelText("한 줄 소개");
  }
  supabase.from.mockImplementationOnce(table => ({
    ...query(table), maybeSingle: async () => ({ error: new Error("offline") }),
  }));
  if (switching) act(() => notify("SIGNED_IN", { user: { id: "auth2" } }));
  else open("/studio/profile");
  expect(await screen.findByText(/기자 계정을 확인하지 못했습니다/)).toBeTruthy();
  expect(screen.queryByLabelText("한 줄 소개")).toBeNull();
});

test("validates issued IDs and blocks the studio until password and DB flag updates succeed", async () => {
  row.must_change_password = true;
  const router = open("/studio/profile");
  await login("invalid@other.com");
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  await login();
  expect(await screen.findByText("새 비밀번호 설정")).toBeTruthy();
  expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "sally@gmag.local", password: "temporary" });
  expect(screen.queryByText("프로필 저장")).toBeNull();
  expect(router.state.location.pathname).toBe("/login");
  input("새 비밀번호", "new-password");
  input("새 비밀번호 확인", "wrong-password");
  click("비밀번호 변경");
  expect(auth.updateUser).not.toHaveBeenCalled();
  input("새 비밀번호 확인", "new-password");
  auth.updateUser.mockResolvedValueOnce({ error: new Error("weak") });
  click("비밀번호 변경");
  expect(await screen.findByText(/비밀번호를 변경하지 못/)).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
  click("비밀번호 변경");
  expect(await screen.findByText("프로필 저장")).toBeTruthy();
  expect(auth.updateUser).toHaveBeenLastCalledWith({ password: "new-password" });
  expect(update).toHaveBeenCalledWith({ must_change_password: false });
  expect(router.state.location.pathname).toBe("/studio/profile");
  expect(trackPageView).not.toHaveBeenCalled();
  click("로그아웃");
  expect(await screen.findByLabelText("아이디")).toBeTruthy();
});

test.each(["response", "network"])("retries only the password flag after a %s failure", async failure => {
  row.must_change_password = true;
  auth.getSession.mockResolvedValue({ data: { session } });
  const router = open("/studio");
  expect(await screen.findByText("새 비밀번호 설정")).toBeTruthy();
  input("새 비밀번호", "another-password");
  input("새 비밀번호 확인", "another-password");
  supabase.from.mockImplementationOnce(table => ({
    ...query(table), single: async () => {
      if (failure === "network") throw new Error("offline");
      return { error: new Error("offline") };
    },
  }));
  click("비밀번호 변경");
  expect(await screen.findByText("비밀번호는 변경되었지만 상태 저장에 실패했습니다. 다시 시도해 주세요.")).toBeTruthy();
  await act(async () => { await router.navigate("/studio/profile"); });
  expect(router.state.location.pathname).toBe("/login");
  expect(screen.queryByText("프로필 저장")).toBeNull();
  expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
  click("상태 저장 다시 시도");
  expect(await screen.findByText("프로필 저장")).toBeTruthy();
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledTimes(2);
  expect(update).toHaveBeenLastCalledWith({ must_change_password: false });
  expect(trackPageView).not.toHaveBeenCalled();
});

test("a pending password flag survives a recheck but cannot carry over to another login", async () => {
  row.must_change_password = true;
  auth.getSession.mockResolvedValue({ data: { session } });
  open("/studio");
  await screen.findByLabelText("새 비밀번호");
  input("새 비밀번호", "test-password");
  input("새 비밀번호 확인", "test-password");
  supabase.from.mockImplementationOnce(table => ({
    ...query(table), single: async () => ({ error: new Error("offline") }),
  }));
  click("비밀번호 변경");
  await screen.findByText("상태 저장 다시 시도");
  const confirmed = jest.fn(async () => ({ data: { ...row } }));
  supabase.from.mockImplementationOnce(table => ({ ...query(table), maybeSingle: confirmed }));
  act(() => notify("SIGNED_IN", session));
  await waitFor(() => expect(confirmed).toHaveBeenCalled());
  expect(screen.getByText("상태 저장 다시 시도")).toBeTruthy();
  click("로그아웃");
  await login();
  expect(await screen.findByLabelText("새 비밀번호")).toBeTruthy();
  expect(screen.queryByText("상태 저장 다시 시도")).toBeNull();
});

test("restores login, previews and removes a photo, validates links, saves and displays the public profile", async () => {
  auth.getSession.mockResolvedValue({ data: { session } });
  row.avatar_url = "https://example.com/old.png";
  URL.createObjectURL = jest.fn(() => "blob:preview");
  URL.revokeObjectURL = jest.fn();
  compressImage.mockResolvedValue(new Blob(["encoded"]));
  uploadImage.mockResolvedValue("https://example.com/new.webp");
  const router = open("/studio");
  fireEvent.click(await screen.findByText("내 프로필 편집"));
  expect(await screen.findByLabelText("한 줄 소개")).toBeTruthy();
  click("사진 제거");
  expect(screen.queryByAltText("")).toBeNull();
  const file = new File(["png"], "x.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("프로필 사진"), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByAltText("").src).toBe("blob:preview"));
  expect(uploadImage).not.toHaveBeenCalled();
  input("한 줄 소개", "문화 기자입니다.");
  input("웹사이트", "http://unsafe.test");
  click("프로필 저장");
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
  expect(uploadImage).not.toHaveBeenCalled();
  input("웹사이트", "https://example.com/");
  input("이메일", "name@example.com");
  click("프로필 저장");
  expect(await screen.findByText(/프로필을 저장했습니다/)).toBeTruthy();
  expect(update).toHaveBeenCalledWith({
    avatar_url: "https://example.com/new.webp", bio: "문화 기자입니다.",
    links: { website: "https://example.com/", email: "mailto:name@example.com" },
  });
  for (const scheme of ["javascript", "data"]) row.links[scheme] = `${scheme}:alert(1)`;
  fireEvent.click(screen.getByText(/공개 프로필 보기/));
  expect(await screen.findByText("문화 기자입니다.")).toBeTruthy();
  expect(screen.getByAltText("").src).toBe("https://example.com/new.webp");
  expect(router.state.location.pathname).toBe("/reporter/sally");
  expect(screen.queryByRole("link", { name: /javascript|data/ })).toBeNull();
  expect(screen.getByRole("link", { name: "웹사이트" }).rel).toBe("noopener noreferrer");
  expect(screen.getByRole("link", { name: "이메일" }).target).toBe("_blank");
  expect(screen.getByText("첫 기사")).toBeTruthy();
  expect(screen.queryByText("미발행")).toBeNull();
  expect(screen.queryByText("다른 사람")).toBeNull();
  await waitFor(() => expect(trackPageView).toHaveBeenCalledTimes(1));
  expect(trackPageView).toHaveBeenCalledWith({ pagePath: "/reporter/sally", pageTitle: "홍길동 기자 | German Magazine" });
  expect((await fetchReporters())[0].articleCount).toBe(1);
});

test("replaces a mixed-case username and tracks only its canonical profile", async () => {
  const router = open("/reporter/SaLLy?from=home#articles");
  expect(await screen.findByText("첫 기사")).toBeTruthy();
  expect(router.state.historyAction).toBe("REPLACE");
  expect(router.state.location).toMatchObject({ pathname: "/reporter/sally", search: "?from=home", hash: "#articles" });
  await waitFor(() => expect(trackPageView).toHaveBeenCalledTimes(1));
  expect(trackPageView).toHaveBeenCalledWith({ pagePath: "/reporter/sally?from=home", pageTitle: "홍길동 기자 | German Magazine" });
});

test("the service allowlists writable fields and checks the authenticated owner", async () => {
  await updateMyProfile("r1", { ...row, username: "other", role: "admin", is_active: false });
  expect(update).toHaveBeenCalledWith({ bio: row.bio, links: {}, avatar_url: null });
  auth.getUser.mockResolvedValue({ data: { user: { id: "other" } } });
  await expect(updateMyProfile("r1", row)).rejects.toThrow();
});

test("keeps a new reporter with zero articles and counts only published work for alumni", async () => {
  supabase.from.mockImplementation(table => {
    if (table !== "gmag_public_reporters") return query(table);
    const profiles = [{ id: "r1", name: "졸업 기자" }, { id: "r3", name: "신입 기자" }];
    return { select: async () => ({ data: profiles }) };
  });
  expect(await fetchReporters()).toEqual([
    { id: "r3", name: "신입 기자", articleCount: 0 },
    { id: "r1", name: "졸업 기자", articleCount: 1 },
  ]);
});
