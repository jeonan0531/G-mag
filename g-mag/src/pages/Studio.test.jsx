import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../lib/supabase";
import { compressImage, uploadImage } from "../lib/imageUpload";
import { draftKey, todayKst } from "../lib/articleDraft";
import Studio from "./Studio";
import StudioEditor from "./StudioEditor";

jest.mock("../contexts/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { from: jest.fn() } }));
jest.mock("../lib/imageUpload", () => ({ compressImage: jest.fn(), uploadImage: jest.fn() }));

const reporter = { id: "writer", name: "전우빈", username: "writer", role: "reporter", cohorts: ["기존", "4기"] };
const empty = { title: "", status: "draft", reporter_id: reporter.id, published_at: "2026-11-01",
  updated_at: "2026-11-01T00:00:00.123456Z", auto_publish_date: true,
  category_id: null, tags: [], cover_image_url: "", content_html: "", content_json: null };
const published = { ...empty, id: 1, title: "기존 기사", category_id: "life", status: "published", tags: ["생활"],
  cover_image_url: "https://example.org/cover.webp", legacy_directory: "전우빈/1",
  content_html: '<p>기사 내용</p><div class="article-embed"><iframe src="https://www.youtube.com/embed/example"></iframe></div>' };
let rows;
const selects = jest.fn();
const writes = jest.fn();

function query(table) {
  let matches = table === "gmag_reporters"
    ? [{ id: "someone", name: "원저자" }]
    : table === "gmag_article_views"
      ? [{ article_id: 1, view_count: 27 }]
      : rows;
  let operation;
  let payload;
  return {
    select(fields) { selects(fields); return this; },
    eq(key, value) { matches = matches.filter(row => String(row[key]) === String(value)); return this; },
    in(key, values) { matches = matches.filter(row => values.includes(row[key])); return this; },
    order() { return this; },
    insert(data) { operation = "insert"; payload = data; return this; },
    update(data) { operation = "update"; payload = data; return this; },
    delete() { operation = "delete"; return this; },
    maybeSingle() {
      if (operation === "update" && matches.length) return this.single();
      return Promise.resolve({ data: matches.length ? { ...matches[0] } : null });
    },
    single() {
      if (operation) writes(operation, payload);
      let row = matches[0];
      if (operation === "insert") {
        row = { ...payload, id: rows.length + 1 };
        rows.push(row);
      } else if (operation === "update") Object.assign(row, payload);
      else if (operation === "delete") rows = rows.filter(item => item !== row);
      if (operation === "insert" || operation === "update") {
        row.updated_at = new Date(Date.UTC(2026, 11, 2, 10, 0, writes.mock.calls.length)).toISOString();
      }
      return Promise.resolve({ data: { ...row } });
    },
    then(resolve) { resolve({ data: [...matches] }); },
  };
}

function open(path) {
  const router = createMemoryRouter([
    { path: "/studio", element: <Studio /> },
    { path: "/studio/write", element: <StudioEditor /> },
    { path: "/studio/edit/:id", element: <StudioEditor /> },
  ], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

const click = name => fireEvent.click(screen.getByRole("button", { name }));
const input = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  useAuth.mockReturnValue({ reporter });
  rows = [{ ...published }, { ...empty, id: 2 }, { ...published, id: 3, title: "다른 기자", reporter_id: "someone" }];
  supabase.from.mockImplementation(query);
  jest.spyOn(window, "confirm").mockReturnValue(true);
  jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  compressImage.mockResolvedValue(new Blob(["webp"]));
  uploadImage.mockResolvedValue("https://example.org/new.webp");
});

afterEach(() => { jest.restoreAllMocks(); });

test("shows a light author-only dashboard, filters statuses, preserves legacy URLs and confirms deletion", async () => {
  open("/studio");
  expect(await screen.findByText("제목 없는 초안")).toBeTruthy();
  expect(selects.mock.calls[0][0]).not.toMatch(/content_/);
  expect(screen.queryByText("다른 기자")).toBeNull();
  expect(screen.getByLabelText("조회수 27").querySelector("svg")).toBeTruthy();
  expect(decodeURIComponent(screen.getByText("보기").pathname)).toBe("/post/전우빈/1");
  click("임시저장 1");
  expect(screen.queryByText("기존 기사")).toBeNull();
  expect(screen.queryByLabelText(/조회수 /)).toBeNull();
  expect(screen.getByText("수정").pathname).toBe("/studio/edit/2");
  click("발행됨 1");
  window.confirm.mockReturnValueOnce(false);
  click("삭제");
  expect(writes).not.toHaveBeenCalled();
  click("삭제");
  expect(await screen.findByText("기사를 삭제했습니다.")).toBeTruthy();
  expect(rows.map(row => row.id)).toEqual([2, 3]);
});

test("saves a completely empty draft and allows opening it again", async () => {
  const router = open("/studio/write");
  await screen.findByLabelText("기사 본문");
  expect(screen.getByLabelText("기수").value).toBe("4기");
  click("임시저장");
  expect(await screen.findByText(/임시저장했습니다\. 2026.*19/)).toBeTruthy();
  expect(router.state.location.pathname).toBe("/studio/edit/4");
  expect(router.state.historyAction).toBe("REPLACE");
  expect(rows[3]).toMatchObject({ status: "draft", reporter_id: reporter.id, title: "", category_id: null,
    tags: [], cover_image_url: "", content_json: { type: "doc" } });
  const body = await screen.findByLabelText("기사 본문");
  input("제목", "이어 쓰기");
  click("임시저장");
  await screen.findByText(/임시저장했습니다/);
  expect(screen.getByLabelText("기사 본문")).toBe(body);
  input("제목", "한 번 더 저장");
  click("임시저장");
  await screen.findByText(/임시저장했습니다/);
  expect(rows).toHaveLength(4);
  expect(rows[3].title).toBe("한 번 더 저장");
});

test("previews and publishes with media, normalized tags and both document formats", async () => {
  open("/studio/write");
  const body = await screen.findByLabelText("기사 본문");
  input("제목", "새 기사");
  input("분야", "arts");
  input(/태그 \(/, "#음 악,음악,");
  input(/태그 \(/, "예술");
  fireEvent.keyDown(screen.getByLabelText(/태그 \(/), { key: "Enter" });
  fireEvent.change(screen.getByLabelText("대표 배경 이미지"), {
    target: { files: [new File(["photo"], "pic.png", { type: "image/png" })] },
  });
  expect(await screen.findByAltText("대표 배경 이미지 미리보기")).toBeTruthy();
  click("발행하기");
  expect(await screen.findByText(/본문에 글이나 이미지/)).toBeTruthy();
  fireEvent.paste(body, { clipboardData: { files: [], getData: type => type === "text/plain" ? "새 본문" : "" } });
  click("미리보기");
  expect(screen.getByRole("heading", { name: "새 기사" })).toBeTruthy();
  expect(within(screen.getByRole("article")).getByText("새 본문")).toBeTruthy();
  expect(screen.getByText("#음악")).toBeTruthy();
  click("편집으로 돌아가기");
  click("발행하기");
  expect(await screen.findByText("기사를 발행했습니다.")).toBeTruthy();
  await screen.findByText("전체 3");
  expect(rows[3]).toMatchObject({ title: "새 기사", status: "published", category_id: "arts", tags: ["음악", "예술"],
    content_html: "<p>새 본문</p>", content_json: { type: "doc" }, cover_image_url: "https://example.org/new.webp" });
});

test("edits legacy HTML with embeds, reloads stored JSON, unpublishes and deletes", async () => {
  const router = open("/studio/edit/1");
  await screen.findByLabelText("기사 본문");
  input("제목", "수정된 제목");
  click("수정 저장");
  expect(await screen.findByText("수정 내용을 저장했습니다.")).toBeTruthy();
  await screen.findByText("전체 2");
  expect(rows[0].content_html).toContain("www.youtube.com/embed/example");
  expect(rows[0].legacy_directory).toBe("전우빈/1");
  expect(writes.mock.calls[0][1].reporter_id).toBeUndefined();
  rows[0].content_html = "<p>무시할 HTML</p>";
  await act(async () => { await router.navigate("/studio/edit/1"); });
  expect(await screen.findByText("기사 내용")).toBeTruthy();
  click("임시저장으로 전환");
  await screen.findByText(/임시저장했습니다/);
  expect(rows[0].status).toBe("draft");
  expect(rows[0].auto_publish_date).toBe(false);
  expect(router.state.location.pathname).toBe("/studio/edit/1");
  await screen.findByLabelText("기사 본문");
  click("삭제");
  expect(await screen.findByText("기사를 삭제했습니다.")).toBeTruthy();
  await screen.findByText("전체 1");
  expect(rows.some(row => row.id === 1)).toBe(false);
});

test("blocks a different reporter even for a publicly readable article and allows an administrator", async () => {
  const router = open("/studio/edit/3");
  expect(await screen.findByText(/수정 권한이 없습니다/)).toBeTruthy();
  expect(screen.queryByLabelText("기사 본문")).toBeNull();
  await act(async () => { await router.navigate("/studio"); });
  useAuth.mockReturnValue({ reporter: { ...reporter, role: "admin" } });
  await act(async () => { await router.navigate("/studio/edit/3"); });
  expect((await screen.findByLabelText("제목")).value).toBe("다른 기자");
  click("미리보기");
  expect(screen.getByText(/원저자 기자/)).toBeTruthy();
});

test("debounces a scoped local backup, warns on unload, recovers after errors and clears only on success", async () => {
  const key = draftKey(reporter.id);
  const router = open("/studio/write");
  const body = await screen.findByLabelText("기사 본문");
  input("제목", "로컬 제목");
  fireEvent.paste(body, { clipboardData: { files: [], getData: type => type === "text/plain" ? "로컬 본문" : "" } });
  expect(localStorage.getItem(key)).toBeNull();
  await screen.findByText("이 브라우저에 임시저장됨");
  expect(JSON.parse(localStorage.getItem(key))).toMatchObject({ savedAt: expect.any(String), baseUpdatedAt: null });
  expect(localStorage.getItem(key)).toContain("로컬 본문");
  expect(localStorage.getItem(draftKey("someone"))).toBeNull();
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await act(async () => { await router.navigate("/studio/edit/2"); });
  expect(await screen.findByText("기사 수정")).toBeTruthy();
  await act(async () => { await router.navigate("/studio/write"); });
  click("로컬 임시저장 복구");
  expect(await screen.findByText("로컬 본문")).toBeTruthy();
  expect(screen.getByLabelText("제목").value).toBe("로컬 제목");
  supabase.from.mockImplementationOnce(() => ({ ...query(), single: async () => ({ error: new Error("Failed to fetch") }) }));
  click("임시저장");
  expect(await screen.findByText(/네트워크 연결/)).toBeTruthy();
  expect(localStorage.getItem(key)).toBeTruthy();
  click("임시저장");
  await screen.findByText(/임시저장했습니다/);
  expect(localStorage.getItem(key)).toBeNull();
});

test("discard restores the server copy", async () => {
  const key = draftKey(reporter.id, 1);
  localStorage.setItem(key, JSON.stringify({ title: "버릴 제목", tags: [] }));
  open("/studio/edit/1");
  fireEvent.click(await screen.findByText("버리기"));
  expect((await screen.findByLabelText("제목")).value).toBe("기존 기사");
  expect(localStorage.getItem(key)).toBeNull();
});

test("a concurrent update from a second computer is never overwritten", async () => {
  const router = open("/studio/edit/1");
  await screen.findByLabelText("기사 본문");
  input("제목", "PC A에서 편집 중");
  Object.assign(rows[0], { title: "PC B에서 먼저 저장", updated_at: "2026-11-01T00:00:00.123457Z" });
  click("수정 저장");
  expect(await screen.findByText("다른 곳에서 먼저 수정되었습니다. 최신 내용을 확인해 주세요.")).toBeTruthy();
  expect(rows[0].title).toBe("PC B에서 먼저 저장");
  expect(screen.getByLabelText("제목").value).toBe("PC A에서 편집 중");
  expect(router.state.location.pathname).toBe("/studio/edit/1");
  await screen.findByText("이 브라우저에 임시저장됨");
  const backup = JSON.parse(localStorage.getItem(draftKey(reporter.id, 1)));
  expect(backup.baseUpdatedAt).toBe(empty.updated_at);
  expect(Date.parse(backup.savedAt)).toBeGreaterThan(0);
});

test("recovering an older backup keeps its own base version and warns before editing", async () => {
  const key = draftKey(reporter.id, 1);
  const backup = { ...published, title: "복구할 내용", baseUpdatedAt: published.updated_at, savedAt: "2026-11-05T00:00:00Z" };
  localStorage.setItem(key, JSON.stringify(backup));
  rows[0].updated_at = "2026-11-03T00:00:00Z";
  open("/studio/edit/1");
  expect(await screen.findByText(/서버에 더 최신 수정본이 있습니다/)).toBeTruthy();
  expect(screen.getByText(/로컬 백업/).textContent).toContain("2026");
  expect(screen.getByText(/편집 시작 당시 서버 수정/).textContent).toContain("2026");
  expect(screen.getByText(/^서버 수정/).textContent).toContain("2026");
  click("로컬 임시저장 복구");
  await screen.findByLabelText("기사 본문");
  click("수정 저장");
  expect(await screen.findByText(/다른 곳에서 먼저 수정/)).toBeTruthy();
  expect(screen.getByText(/새로고침/)).toBeTruthy();
  expect(rows[0].title).toBe("기존 기사");
  expect(JSON.parse(localStorage.getItem(key)).baseUpdatedAt).toBe(published.updated_at);
});

test.each([true, false])("first publication of an older draft respects automatic date = %s", async automatic => {
  rows[0].status = "draft";
  const router = open("/studio/edit/1");
  await screen.findByLabelText("기사 본문");
  if (!automatic) input("발행일", "2026-10-04");
  click("임시저장");
  await screen.findByText(/임시저장했습니다/);
  expect(rows[0].auto_publish_date).toBe(automatic);
  await act(async () => { await router.navigate("/studio"); });
  if (automatic) rows[0].published_at = "2026-01-01";
  await act(async () => { await router.navigate("/studio/edit/1"); });
  await screen.findByLabelText("기사 본문");
  click("발행하기");
  await screen.findByText("전체 2");
  expect(rows[0].published_at).toBe(automatic ? todayKst() : "2026-10-04");
  expect(rows[0].auto_publish_date).toBe(false);
});
