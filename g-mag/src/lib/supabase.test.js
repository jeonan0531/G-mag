const originalEnv = process.env;

beforeEach(() => {
  jest.resetModules();
  process.env = { ...originalEnv };
  delete process.env.REACT_APP_SUPABASE_URL;
  delete process.env.REACT_APP_SUPABASE_ANON_KEY;
});

afterEach(() => {
  jest.dontMock("@supabase/supabase-js");
  process.env = originalEnv;
});

test.each([[undefined, undefined], ["https://example.supabase.co", " "], [undefined, "anon"]])(
  "keeps static mode when URL %p or key %p is missing",
  (url, key) => {
    if (url) process.env.REACT_APP_SUPABASE_URL = url;
    if (key) process.env.REACT_APP_SUPABASE_ANON_KEY = key;
    const { supabase, isSupabaseConfigured } = require("./supabase");
    expect(isSupabaseConfigured).toBe(false);
    expect(supabase).toBeNull();
  }
);

test.each(["not-a-url", "https://", "ftp://example.org"])(
  "keeps static mode when the SDK rejects URL %p at import time",
  (url) => {
    process.env.REACT_APP_SUPABASE_URL = url;
    process.env.REACT_APP_SUPABASE_ANON_KEY = "anon";
    const { supabase, isSupabaseConfigured } = require("./supabase");
    expect(supabase).toBeNull();
    expect(isSupabaseConfigured).toBe(false);
  }
);

test("creates one client with app-specific session storage when configured", () => {
  process.env.REACT_APP_SUPABASE_URL = " https://example.supabase.co ";
  process.env.REACT_APP_SUPABASE_ANON_KEY = " anon ";
  const createClient = jest.fn(() => ({}));
  jest.doMock("@supabase/supabase-js", () => ({ createClient }));
  const { supabase, isSupabaseConfigured } = require("./supabase");
  expect(isSupabaseConfigured).toBe(true);
  expect(createClient).toHaveBeenCalledWith("https://example.supabase.co", "anon", {
    auth: { storageKey: "gmag-auth-token" },
  });
  expect(require("./supabase").supabase).toBe(supabase);
  expect(createClient).toHaveBeenCalledTimes(1);
});
