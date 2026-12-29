import { supabase } from "./supabase";
import {
  canTrackArticleView,
  fetchViewCounts,
  formatViewCount,
  normalizeViewCount,
  recordArticleView,
  resetViewedSession,
} from "./articleViews";

jest.mock("./supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { from: jest.fn(), rpc: jest.fn() },
}));

const originalEnv = process.env;
const originalLocation = window.location;

function setRuntime({ nodeEnv = "production", hostname = "g-mag.netlify.app", targetHost = "g-mag.netlify.app" } = {}) {
  process.env = { ...originalEnv, NODE_ENV: nodeEnv, REACT_APP_GA_HOSTNAME: targetHost };
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, hostname },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  resetViewedSession();
  setRuntime();
});

afterAll(() => {
  process.env = originalEnv;
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
});

test("normalizes and formats valid non-negative integer view counts", () => {
  expect(normalizeViewCount(0)).toBe(0);
  expect(normalizeViewCount("42")).toBe(42);
  expect(normalizeViewCount(-1)).toBeNull();
  expect(normalizeViewCount(1.5)).toBeNull();
  expect(normalizeViewCount(null)).toBeNull();
  expect(formatViewCount(0)).toBe("조회 0");
  expect(formatViewCount(1234)).toBe("조회 1,234");
  expect(formatViewCount(null)).toBeNull();
});

test("tracks views only in production on the configured host and ignores GA opt-out", async () => {
  setRuntime({ nodeEnv: "development", hostname: "g-mag.netlify.app" });
  expect(canTrackArticleView()).toBe(false);
  expect(await recordArticleView(81)).toBeNull();

  setRuntime({ nodeEnv: "production", hostname: "deploy-preview-1--g-mag.netlify.app" });
  expect(canTrackArticleView()).toBe(false);
  expect(await recordArticleView(81)).toBeNull();
  expect(supabase.rpc).not.toHaveBeenCalled();

  setRuntime({ nodeEnv: "production", hostname: "g-mag.netlify.app" });
  localStorage.setItem("gmag-ga-opt-out", "1");
  expect(canTrackArticleView()).toBe(true);
  supabase.rpc.mockResolvedValueOnce({ data: 15, error: null });
  expect(await recordArticleView(81)).toBe(15);
  expect(supabase.rpc).toHaveBeenCalledTimes(1);
  expect(supabase.rpc).toHaveBeenCalledWith("gmag_increment_article_view", { p_article_id: 81 });
});

test("deduplicates concurrent and repeat views per session and retries after RPC failure", async () => {
  let resolveRpc;
  supabase.rpc.mockImplementationOnce(() => new Promise(resolve => { resolveRpc = resolve; }));

  const first = recordArticleView(90);
  const second = recordArticleView(90);
  resolveRpc({ data: 7, error: null });
  expect(await Promise.all([first, second])).toEqual([7, 7]);
  expect(supabase.rpc).toHaveBeenCalledTimes(1);

  // Already recorded in this sessionStorage session.
  expect(await recordArticleView(90)).toBeNull();
  expect(supabase.rpc).toHaveBeenCalledTimes(1);

  // Failure unmarks the session key so a later visit can retry.
  supabase.rpc.mockResolvedValueOnce({ data: null, error: new Error("temporary") });
  expect(await recordArticleView(91)).toBeNull();
  supabase.rpc.mockResolvedValueOnce({ data: 3, error: null });
  expect(await recordArticleView(91)).toBe(3);
  expect(supabase.rpc).toHaveBeenCalledTimes(3);
});

test("fetchViewCounts reads counts and degrades gracefully if the table is unavailable", async () => {
  const inMock = jest.fn().mockResolvedValue({ data: [{ article_id: 81, view_count: 12 }], error: null });
  supabase.from.mockReturnValueOnce({ select: () => ({ in: inMock }) });
  const map = await fetchViewCounts([81, 80]);
  expect(map.get(81)).toBe(12);
  expect(map.has(80)).toBe(false);

  const rangeMock = jest.fn().mockResolvedValue({ data: null, error: { code: "PGRST205" } });
  supabase.from.mockReturnValueOnce({ select: () => ({ order: () => ({ range: rangeMock }) }) });
  expect(await fetchViewCounts()).toBeNull();
});

test("fetchViewCounts returns null if the request hangs past the timeout", async () => {
  jest.useFakeTimers();
  try {
    supabase.from.mockReturnValueOnce({
      select: () => ({ order: () => ({ range: () => new Promise(() => {}) }) }),
    });
    const pending = fetchViewCounts();
    jest.advanceTimersByTime(3000);
    expect(await pending).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});
