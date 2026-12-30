import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import AdminRoute from "../components/AdminRoute";
import * as service from "../services/admin";
import { deleteArticle, fetchMyArticles } from "../services/articles";
import Header from "./Header";
import Studio from "./Studio";
import Admin from "./Admin";

jest.mock("../contexts/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../services/admin");
jest.mock("../services/articles", () => ({ deleteArticle: jest.fn(), fetchMyArticles: jest.fn() }));

const chief = { id: "chief", auth_user_id: "a", username: "editor", name: "편집장", role: "admin",
  is_active: true, cohorts: ["기존"], articleCount: 1 };
const writer = { ...chief, id: "writer", auth_user_id: "b", username: "author", name: "기자A", role: "reporter" };
const legacy = { ...writer, id: "legacy", name: "기자B", auth_user_id: null, username: "old-name" };
const post = { id: 2, reporter_id: writer.id, author: writer, title: "독일 여행", status: "published",
  category: { name: "생활·문화" }, published_at: "2026-12-23", legacy_directory: "기자A/2", viewCount: 41 };
const draft = { ...post, id: 3, title: "미발행", reporter_id: chief.id, author: chief, status: "draft", viewCount: 0 };

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.mockReturnValue({ reporter: chief });
  fetchMyArticles.mockResolvedValue([]);
  service.fetchAllReportersForAdmin.mockResolvedValue([chief, writer, legacy]);
  service.fetchAllArticlesForAdmin.mockResolvedValue([post, draft, { ...post, id: 4, title: "베를린" }]);
  service.fetchAllSeriesForAdmin.mockResolvedValue([{ id: -1, title: "기존 연작", articleIds: [2, 4] }]);
  service.invokeAdminAction.mockResolvedValue({ reporter: writer, temporaryPassword: "temp-password" });
  jest.spyOn(window, "confirm").mockReturnValue(true);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: jest.fn().mockResolvedValue() } });
});
afterEach(() => {
  jest.restoreAllMocks();
  delete navigator.clipboard;
});

function openAdmin() {
  render(<MemoryRouter initialEntries={["/admin"]}>
    <Header />
    <Routes>
      <Route path="/admin" element={<AdminRoute />}><Route index element={<Admin />} /></Route>
      <Route path="/login" element={<p>로그인 화면</p>} />
    </Routes>
  </MemoryRouter>);
}

const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const ready = () => waitFor(() => expect(button("기자 관리").disabled).toBe(false));

test.each([null, { ...chief, must_change_password: true }])("requires login and password replacement", async reporter => {
  useAuth.mockReturnValue({ reporter });
  openAdmin();
  expect(await screen.findByText("로그인 화면")).toBeTruthy();
  expect(service.fetchAllReportersForAdmin).not.toHaveBeenCalled();
});

test("ordinary reporters see a studio link only and no admin requests", () => {
  useAuth.mockReturnValue({ reporter: writer });
  openAdmin();
  expect(screen.getByText("운영진 권한이 필요합니다")).toBeTruthy();
  expect(screen.getByText("스튜디오로 돌아가기").pathname).toBe("/studio");
  expect(screen.queryByRole("link", { name: "관리" })).toBeNull();
  expect(service.fetchAllReportersForAdmin).not.toHaveBeenCalled();
});

test("a revoked admin cannot use a stale session to open the dashboard", async () => {
  service.fetchAllReportersForAdmin.mockResolvedValue([{ ...chief, role: "reporter" }]);
  openAdmin();
  expect(await screen.findByText(/운영진 권한을 확인한 후/)).toBeTruthy();
  expect(screen.queryByText("+ 새 기자 발급")).toBeNull();
});

test.each([chief, writer])("studio and header expose management links only to admin", async reporter => {
  useAuth.mockReturnValue({ reporter });
  render(<MemoryRouter><Header /><Studio /></MemoryRouter>);
  await screen.findByText("해당하는 기사가 없습니다.");
  const links = screen.queryAllByRole("link", { name: "관리" });
  expect(links.map(link => link.pathname)).toEqual(reporter === chief ? ["/admin", "/admin"] : []);
});

test("one-time instructions persist across tabs until explicitly dismissed", async () => {
  openAdmin();
  await ready();
  click("+ 새 기자 발급");
  change("아이디", "author");
  change("이름", "기자A");
  change(/기수/, "기존, 4기");
  click("계정 발급");
  await ready();
  await screen.findByText(/지금만 확인/);
  expect(service.invokeAdminAction).toHaveBeenCalledWith("create_reporter", {
    username: "author", name: "기자A", cohorts: ["기존", "4기"], role: "reporter",
  });
  click("전체 기사 관리");
  expect(screen.getByText(/temp-password/)).toBeTruthy();
  click("연작 관리");
  click("안내 문구 복사");
  await screen.findByText("안내 문구를 복사했습니다.");
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringMatching(/https:.*\/login.*author.*temp-password.*첫 로그인/s));
  click("기자 관리");
  expect(button("+ 새 기자 발급").disabled).toBe(true);
  click("닫기");
  expect(button("+ 새 기자 발급").disabled).toBe(false);
  expect(screen.queryByText(/temp-password/)).toBeNull();
});

test("links legacy accounts with URL notice and resets a different account only with confirmation", async () => {
  openAdmin();
  await ready();
  click("계정 연결");
  expect(screen.getByText(/기존 프로필 주소/)).toBeTruthy();
  change("아이디", "author");
  click("계정 연결");
  await ready();
  await screen.findByText(/지금만 확인/);
  expect(service.invokeAdminAction).toHaveBeenCalledWith("link_legacy_reporter", { reporterId: "legacy", username: "author" });
  click("닫기");
  await ready();
  window.confirm.mockReturnValueOnce(false);
  click("비번 초기화");
  expect(service.invokeAdminAction).toHaveBeenCalledTimes(1);
  click("비번 초기화");
  await ready();
  await screen.findByText(/지금만 확인/);
  expect(service.invokeAdminAction).toHaveBeenLastCalledWith("reset_password", { reporterId: "writer" });
});

test("locks own role and active controls while allowing another reporter to be deactivated", async () => {
  openAdmin();
  await ready();
  fireEvent.click(screen.getAllByRole("button", { name: "정보 수정" })[0]);
  expect(screen.getByLabelText("역할").disabled).toBe(true);
  expect(screen.getByLabelText("활성 계정").disabled).toBe(true);
  click("취소");
  fireEvent.click(screen.getAllByRole("button", { name: "정보 수정" })[1]);
  fireEvent.click(screen.getByLabelText("활성 계정"));
  service.invokeAdminAction.mockResolvedValue({ reporter: writer });
  click("정보 저장");
  await ready();
  await screen.findByText("기자 계정에 반영했습니다.");
  expect(service.invokeAdminAction).toHaveBeenCalledWith("update_reporter", expect.objectContaining({
    reporterId: writer.id, is_active: false,
  }));
});

test("only ordinary reporters without articles can be deleted, and only after confirmation", async () => {
  const self = { ...chief, articleCount: 0 };
  const otherAdmin = { ...self, id: "other", auth_user_id: "c", username: "other", name: "부편집장" };
  const empty = { ...legacy, articleCount: 0 };
  const remaining = [self, otherAdmin, writer];
  service.fetchAllReportersForAdmin.mockResolvedValueOnce([...remaining, empty]).mockResolvedValue(remaining);
  service.invokeAdminAction.mockResolvedValue({ reporter: empty });
  openAdmin();
  await ready();
  const row = person => within(screen.getByRole("region", { name: person.name + " 기자" }));
  for (const person of remaining) {
    expect(row(person).queryByRole("button", { name: "삭제" })).toBeNull();
  }
  const remove = row(empty).getByRole("button", { name: "삭제" });
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(remove);
  expect(window.confirm).toHaveBeenCalledWith(
    "기자B (@old-name) 기자 계정을 삭제하시겠습니까?\n작성한 기사가 없는 계정만 삭제되며, 로그인 계정과 프로필은 복구할 수 없습니다.");
  expect(service.invokeAdminAction).not.toHaveBeenCalled();
  fireEvent.click(remove);
  expect(remove.disabled).toBe(true);
  await ready();
  expect(service.invokeAdminAction).toHaveBeenCalledTimes(1);
  expect(service.invokeAdminAction).toHaveBeenCalledWith("delete_reporter", { reporterId: empty.id });
  expect(screen.getByRole("status").textContent).toBe("기자 계정을 삭제했습니다.");
  expect(screen.queryByRole("region", { name: "기자B 기자" })).toBeNull();
});

test("forms and temporary credentials disable deletion of a linked reporter", async () => {
  service.fetchAllReportersForAdmin.mockResolvedValue([chief, { ...writer, articleCount: 0 }]);
  openAdmin();
  await ready();
  click("+ 새 기자 발급");
  expect(button("삭제").disabled).toBe(true);
  click("취소");
  click("비번 초기화");
  await ready();
  expect(button("삭제").disabled).toBe(true);
  click("닫기");
  expect(button("삭제").disabled).toBe(false);
});

test("combines search and filters, preserves URLs and confirms status changes and deletion", async () => {
  openAdmin();
  await ready();
  click("전체 기사 관리");
  change("검색", "여행");
  change("작성 기자", "writer");
  expect(screen.getByText("기사 1편")).toBeTruthy();
  expect(screen.getByLabelText("조회수 41").querySelector("svg")).toBeTruthy();
  expect(decodeURIComponent(screen.getByText("보기").pathname)).toBe("/post/기자A/2");
  expect(screen.getByText("수정").pathname).toBe("/studio/edit/2");
  click("임시저장 전환");
  await ready();
  expect(service.togglePublication).toHaveBeenCalledWith(post);
  change("검색", "편집장");
  change("상태", "draft");
  expect(screen.getByText("기사 0편")).toBeTruthy();
  change("작성 기자", "");
  click("발행");
  await ready();
  expect(service.togglePublication).toHaveBeenCalledWith(draft);
  window.confirm.mockReturnValueOnce(false);
  click("삭제");
  expect(deleteArticle).not.toHaveBeenCalled();
  click("삭제");
  await ready();
  expect(deleteArticle).toHaveBeenCalledWith(3);
});

test("reorders legacy series and creates a series with published posts only", async () => {
  openAdmin();
  await ready();
  click("연작 관리");
  click("연작 수정");
  change("연작 제목", "수정");
  const list = screen.getAllByRole("listitem").find(node => node.textContent.includes("베를린"));
  fireEvent.click(within(list).getByText("위"));
  click("연작 저장");
  await ready();
  expect(service.updateSeries).toHaveBeenCalledWith(-1, "수정", [4, 2], [2, 4]);
  click("+ 새 연작 만들기");
  change("연작 제목", "신규");
  expect(screen.queryByRole("option", { name: /미발행/ })).toBeNull();
  change("발행 기사 추가", "2");
  click("제거");
  expect(button("연작 저장").disabled).toBe(true);
  change("발행 기사 추가", "4");
  click("연작 저장");
  await ready();
  expect(service.createSeries).toHaveBeenCalledWith("신규", [4]);
  click("연작 삭제");
  await ready();
  expect(service.deleteSeries).toHaveBeenCalledWith(-1);
});

test("one status line covers saving, refreshing and the saved notice", async () => {
  openAdmin();
  expect(screen.getByRole("status").textContent).toBe("처리 중…");
  await ready();
  expect(screen.queryByRole("status")).toBeNull();
  click("전체 기사 관리");
  let finish;
  service.fetchAllSeriesForAdmin.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  click("발행");
  await screen.findByText("기사 상태를 변경했습니다.");
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.getByRole("status").textContent).toContain("목록 갱신 중…");
  expect(document.activeElement).toBe(screen.getByRole("status").parentElement);
  finish([]);
  await ready();
  expect(screen.getByRole("status").textContent).toBe("기사 상태를 변경했습니다.");
});

test("account forms take focus and return it to their button on cancel", async () => {
  openAdmin();
  await ready();
  const openers = [
    [() => button("+ 새 기자 발급"), "아이디"], [() => button("계정 연결"), "아이디"],
    [() => screen.getAllByRole("button", { name: "정보 수정" })[1], "이름"],
  ];
  for (const [opener, field] of openers) {
    fireEvent.click(opener());
    expect(document.activeElement).toBe(screen.getByLabelText(field));
    click("취소");
    expect(document.activeElement).toBe(opener());
  }
});

test("series editing keeps focus on the moved article, the next row and the opening button", async () => {
  service.fetchAllArticlesForAdmin.mockResolvedValue([2, 4, 5].map(id => ({ ...post, id, title: "기사" + id })));
  service.fetchAllSeriesForAdmin.mockResolvedValue([{ id: 7, title: "연작", articleIds: [2, 4, 5] }]);
  openAdmin();
  await ready();
  click("연작 관리");
  click("연작 수정");
  expect(document.activeElement).toBe(screen.getByLabelText("연작 제목"));
  const row = title => within(screen.getAllByRole("listitem").find(node => node.textContent.includes(title)));
  const press = (title, name) => fireEvent.click(row(title).getByRole("button", { name }));
  press("기사5", "위");
  expect(document.activeElement).toBe(row("기사5").getByRole("button", { name: "위" }));
  press("기사5", "위");
  expect(document.activeElement).toBe(row("기사5").getByRole("button", { name: "아래" }));
  press("기사5", "제거");
  expect(document.activeElement).toBe(row("기사2").getByRole("button", { name: "제거" }));
  press("기사2", "제거");
  press("기사4", "제거");
  expect(document.activeElement).toBe(screen.getByLabelText("발행 기사 추가"));
  click("취소");
  expect(document.activeElement).toBe(button("연작 수정"));
  click("+ 새 연작 만들기");
  click("취소");
  expect(document.activeElement).toBe(button("+ 새 연작 만들기"));
});
