const originalEnv = process.env;

beforeEach(() => {
  jest.resetModules();
  process.env = {
    ...originalEnv,
    NODE_ENV: "production",
    REACT_APP_GA_MEASUREMENT_ID: "G-TEST123",
    REACT_APP_GA_HOSTNAME: window.location.hostname,
  };
});

afterEach(() => {
  process.env = originalEnv;
  localStorage.clear();
  jest.restoreAllMocks();
  delete window.gtag;
  delete window.dataLayer;
  delete document.referrer;
  document.querySelectorAll('script[src*="googletagmanager.com"]').forEach(
    (script) => script.remove()
  );
});

test.each([
  ["development", { NODE_ENV: "development" }],
  ["localhost with production settings", { REACT_APP_GA_HOSTNAME: "g-mag.netlify.app" }],
  ["a different hostname", { REACT_APP_GA_HOSTNAME: "another-site.netlify.app" }],
  ["missing measurement ID", { REACT_APP_GA_MEASUREMENT_ID: "" }],
  ["a GTM container ID", { REACT_APP_GA_MEASUREMENT_ID: "GTM-TEST123" }],
])("does not load a tag or queue events for %s", (_, overrides) => {
  Object.assign(process.env, overrides);
  const { trackPageView } = require("./analytics");

  trackPageView({ pagePath: "/", pageTitle: "German Magazine" });

  expect(window.dataLayer).toBeUndefined();
  expect(document.querySelector('script[src*="googletagmanager.com"]')).toBeNull();
});

test("loads one tag and queues one view despite repeated calls before the tag loads", () => {
  const { trackPageView } = require("./analytics");
  const page = { pagePath: "/", pageTitle: "German Magazine" };

  trackPageView(page);
  trackPageView(page);

  const commands = window.dataLayer.map((command) => Array.from(command));
  expect(commands).toEqual([
    ["js", expect.any(Date)],
    ["config", "G-TEST123", { send_page_view: false }],
    ["event", "page_view", {
      send_to: "G-TEST123",
      page_location: window.location.origin + "/",
      page_title: "German Magazine",
      page_referrer: document.referrer,
    }],
  ]);
  const scripts = document.querySelectorAll('script[src*="googletagmanager.com"]');
  expect(scripts).toHaveLength(1);
  expect(scripts[0].src).toBe("https://www.googletagmanager.com/gtag/js?id=G-TEST123");
  expect(scripts[0].async).toBe(true);
});

test("preserves campaign parameters and updates referrers, including return visits", () => {
  Object.defineProperty(document, "referrer", {
    configurable: true,
    value: "https://www.google.com/",
  });
  const { trackPageView } = require("./analytics");
  const landingPath = "/?utm_source=instagram&utm_medium=social";
  const articlePath = "/post/" + encodeURIComponent("이주현") + "/3";

  trackPageView({ pagePath: landingPath, pageTitle: "German Magazine" });
  trackPageView({ pagePath: articlePath, pageTitle: "기사 제목" });
  trackPageView({ pagePath: landingPath, pageTitle: "German Magazine" });

  const views = window.dataLayer.filter((command) => command[0] === "event");
  expect(views).toHaveLength(3);
  expect(views[0][2].page_location).toBe(window.location.origin + landingPath);
  expect(views[0][2].page_referrer).toBe("https://www.google.com/");
  expect(views[1][2].page_referrer).toBe(views[0][2].page_location);
  expect(views[2][2].page_referrer).toBe(views[1][2].page_location);
});

describe("per-device opt-out", () => {
  const home = { pagePath: "/", pageTitle: "German Magazine" };
  const visit = (pagePath) => {
    jest.resetModules();
    require("./analytics").trackPageView({ ...home, pagePath });
  };
  const tagScript = () => document.querySelector('script[src*="googletagmanager.com"]');

  // jest.resetModules() clears call records of global mocks, so keep our own.
  let alerts;

  beforeEach(() => {
    alerts = [];
    jest.spyOn(window, "alert").mockImplementation((message) => alerts.push(message));
  });

  test("?ga=off confirms and does not load the tag or queue events", () => {
    visit("/?ga=off");

    expect(alerts).toEqual(["이 기기는 방문 집계에서 제외됩니다."]);
    expect(window.dataLayer).toBeUndefined();
    expect(tagScript()).toBeNull();
  });

  test("the device stays excluded on later visits without the parameter", () => {
    visit("/?ga=off");
    visit("/postlist?utm_source=instagram");

    expect(alerts).toHaveLength(1);
    expect(window.dataLayer).toBeUndefined();
    expect(tagScript()).toBeNull();
  });

  test("?ga=on confirms and resumes measurement on this and later visits", () => {
    visit("/?ga=off");
    visit("/?ga=on");

    expect(alerts).toEqual([
      "이 기기는 방문 집계에서 제외됩니다.",
      "이 기기를 다시 방문 집계에 포함합니다.",
    ]);
    expect(tagScript()).not.toBeNull();

    visit("/");
    expect(window.dataLayer.filter((command) => command[0] === "event")).toHaveLength(2);
  });

  test("reports failure and keeps measuring when the choice cannot be saved", () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    visit("/?ga=off");

    expect(alerts).toEqual(["이 브라우저에는 집계 설정을 저장할 수 없습니다."]);
    expect(tagScript()).not.toBeNull();
  });

  test("measures normally without an alert when storage cannot be read", () => {
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    visit("/");

    expect(alerts).toEqual([]);
    expect(tagScript()).not.toBeNull();
  });

  test("ignores the parameter outside the production site", () => {
    process.env.REACT_APP_GA_HOSTNAME = "g-mag.netlify.app";

    visit("/?ga=off");

    expect(alerts).toEqual([]);
    expect(localStorage).toHaveLength(0);
  });
});

describe("trackEvent", () => {
  const events = (name) => (window.dataLayer || []).filter((command) => command[0] === "event" && command[1] === name);

  test("queues a named event with its parameters for the measurement ID", () => {
    const { trackEvent } = require("./analytics");

    trackEvent("category_select", { category_id: "arts", page_type: "home" });

    expect(events("category_select").map((command) => Array.from(command))).toEqual([
      ["event", "category_select", { send_to: "G-TEST123", category_id: "arts", page_type: "home" }],
    ]);
  });

  test.each([
    ["development", { NODE_ENV: "development" }],
    ["a different hostname", { REACT_APP_GA_HOSTNAME: "another-site.netlify.app" }],
    ["missing measurement ID", { REACT_APP_GA_MEASUREMENT_ID: "" }],
  ])("does not queue events for %s", (_, overrides) => {
    Object.assign(process.env, overrides);
    const { trackEvent } = require("./analytics");

    trackEvent("category_select", { category_id: "arts", page_type: "home" });

    expect(window.dataLayer).toBeUndefined();
  });

  test("does not queue events on an opted-out device", () => {
    localStorage.setItem("gmag-ga-opt-out", "1");
    const { trackEvent } = require("./analytics");

    trackEvent("related_article_click", { from_article: "a", to_article: "b", position: 1 });

    expect(window.dataLayer).toBeUndefined();
  });
});

test("trackEvent does not re-apply a ?ga= choice from the address bar", () => {
  const alerts = [];
  jest.spyOn(window, "alert").mockImplementation((message) => alerts.push(message));
  window.history.pushState({}, "", "/?ga=off");
  try {
    const { trackEvent } = require("./analytics");
    trackEvent("category_select", { category_id: "arts", page_type: "home" });
    trackEvent("category_select", { category_id: "life", page_type: "home" });
    expect(alerts).toEqual([]);
  } finally {
    window.history.pushState({}, "", "/");
  }
});
