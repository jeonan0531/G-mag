import { supabase } from "../lib/supabase";
import { todayKst } from "../lib/articleDraft";
import {
  invokeAdminAction, fetchAllReportersForAdmin, fetchAllArticlesForAdmin, fetchAllSeriesForAdmin,
  createSeries, updateSeries, togglePublication,
} from "./admin";

jest.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { functions: { invoke: jest.fn() }, from: jest.fn() },
}));

function query(data, error = null, count = null) {
  const chain = { data, error, count };
  for (const method of ["select", "order", "range", "eq", "in", "maybeSingle", "single", "update", "upsert", "insert", "delete"]) {
    chain[method] = jest.fn().mockReturnValue(chain);
  }
  supabase.from.mockReturnValueOnce(chain);
  return chain;
}
beforeEach(() => jest.clearAllMocks());

test("invokes only the selected action and surfaces function errors and deployment failures in Korean", async () => {
  const invoke = supabase.functions.invoke;
  invoke.mockResolvedValueOnce({ data: { reporter: { id: 1 } } });
  expect(await invokeAdminAction("update_reporter", { action: "other", name: "변경" })).toEqual({ reporter: { id: 1 } });
  expect(invoke).toHaveBeenCalledWith("gmag-admin", { body: { action: "update_reporter", name: "변경" } });
  invoke.mockResolvedValueOnce({ error: { context: { json: () => ({ error: "사용 중인 아이디입니다." }) } } });
  await expect(invokeAdminAction("create_reporter")).rejects.toThrow("사용 중인 아이디");
  invoke.mockRejectedValueOnce(new Error("Failed to fetch"));
  await expect(invokeAdminAction("create_reporter")).rejects.toThrow(/네트워크.*배포/);
});

test("loads all pages without article content, aggregates counts and respects position", async () => {
  query([{ name: "기자", gmag_articles: [{ count: 3 }] }]);
  expect(await fetchAllReportersForAdmin()).toEqual([{ name: "기자", articleCount: 3 }]);
  const first = query([{ id: 1 }], null, 2);
  const second = query([{ id: 2 }], null, 2);
  query([{ article_id: 1, view_count: 9 }]);
  expect(await fetchAllArticlesForAdmin()).toEqual([
    { id: 1, viewCount: 9 },
    { id: 2, viewCount: 0 },
  ]);
  expect(first.select.mock.calls[0][0]).not.toMatch(/content_/);
  expect(second.range).toHaveBeenCalledWith(1, 500);
  query([{ title: "연작", gmag_series_articles: [{ position: 2, article_id: 3 }, { position: 1, article_id: 4 }] }]);
  expect(await fetchAllSeriesForAdmin()).toEqual([{ title: "연작", articleIds: [4, 3] }]);
});

test("series update only removes snapshot members and keeps concurrent additions in order", async () => {
  query([{ article_id: 7 }, { article_id: 4 }, { article_id: 9 }, { article_id: 8 }]);
  const members = query([]);
  const removed = query([]);
  const series = query({});
  await updateSeries(-2, " 변경 ", [4, 3], [7, 4]);
  expect(members.upsert.mock.calls[0][0]).toEqual([
    { series_id: -2, article_id: 4, position: 1 }, { series_id: -2, article_id: 3, position: 2 },
    { series_id: -2, article_id: 9, position: 3 }, { series_id: -2, article_id: 8, position: 4 },
  ]);
  expect(removed.in).toHaveBeenCalledWith("article_id", [7]);
  expect(series.update).toHaveBeenCalledWith({ title: "변경" });
  await expect(updateSeries(-2, "변경", [3, 3], [7, 4])).rejects.toThrow(/중복/);
});

test("failed membership creation removes the new series and failed update keeps previous members", async () => {
  query({ id: 8 });
  query(null, new Error("failed"));
  const cleanup = query({});
  await expect(createSeries("신규", [1])).rejects.toThrow("failed");
  expect(cleanup.delete).toHaveBeenCalled();
  expect(cleanup.eq).toHaveBeenCalledWith("id", 8);
  query([{ article_id: 4 }]);
  query(null, new Error("failed"));
  await expect(updateSeries(7, "기존", [2], [4])).rejects.toThrow("failed");
  expect(supabase.from).toHaveBeenCalledTimes(5);
});

test("validates drafts before publishing and changes only status/date under the optimistic lock", async () => {
  const post = { id: 4, updated_at: "original", status: "draft" };
  const full = { title: "기사", category_id: "life", cover_image_url: "url", tags: ["기사"], auto_publish_date: true };
  query({ ...full, content_html: "<p></p>" });
  await expect(togglePublication(post)).rejects.toThrow(/본문/);
  query({ ...full, content_html: "<p>내용</p>" });
  const publish = query({ id: 4 });
  await togglePublication(post);
  expect(publish.eq).toHaveBeenCalledWith("updated_at", "original");
  expect(publish.update).toHaveBeenCalledWith({ status: "published", published_at: todayKst(), auto_publish_date: false });
  const unpublish = query(null);
  await expect(togglePublication({ ...post, status: "published" })).rejects.toThrow(/먼저 수정/);
  expect(unpublish.update).toHaveBeenCalledWith({ status: "draft", auto_publish_date: false });
});
