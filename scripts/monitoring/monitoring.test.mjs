import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { mkdtemp, rmdir, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGoogleJwt, fetchGa4Report, fetchGoogleAccessToken, parseServiceAccount } from "./ga4.mjs";
import { DEFAULT_PUBLIC_PATHS, runSiteHealthCheck } from "./healthCheck.mjs";
import { buildSmokeMessage, parseSmokeArgs, runSmokeTest } from "./smoke-test.mjs";
import { escapeHtml, sendTelegramDocument, sendTelegramMessage, splitTelegramMessage } from "./telegram.mjs";

const telegram = { botToken: "123456:TEST_secret-token", chatId: "-1001234567890" };

test("HTML 첨부는 파일 경로를 제거하고 캡션을 태그가 닫힌 1024자 이내로 전송한다", async () => {
  let call;
  const result = await sendTelegramDocument({
    ...telegram, filename: "../tmp\\주간.html", content: "<b>기사</b>", caption: "<b>" + "가".repeat(1500) + "</b>",
    fetchImpl: async (url, init) => {
      call = { url, ...init };
      return Response.json({ ok: true, result: { message_id: 42 } });
    },
  });
  assert.deepEqual(result, { ok: true, messageId: 42 });
  assert.ok(call.url.endsWith("/sendDocument"));
  assert.equal(call.method, "POST");
  assert.equal(call.redirect, "error");
  assert.ok(call.signal instanceof AbortSignal);
  assert.ok(call.body instanceof FormData);
  assert.equal(call.body.get("chat_id"), telegram.chatId);
  assert.equal(call.body.get("parse_mode"), "HTML");
  const file = call.body.get("document");
  assert.equal(file.name, "주간.html");
  assert.equal(file.type, "text/html; charset=utf-8");
  assert.equal(await file.text(), "<b>기사</b>");
  assert.ok(call.body.get("caption").length <= 1024);
  assert.match(call.body.get("caption"), /^<b>가+<\/b>$/);
});

test("파일명과 첨부 전송 오류는 봇 토큰을 포함하지 않는다", async () => {
  const config = { ...telegram, filename: "test.html", content: "sample" };
  const safe = error => !error.stack.includes(telegram.botToken) && /텔레그램/.test(error.message);
  for (const filename of ["", "..", "../", "bad\nfile"]) {
    await assert.rejects(sendTelegramDocument({ ...config, filename, fetchImpl: assert.fail }), safe);
  }
  for (const fetchImpl of [
    async url => { throw new Error(url); },
    async url => new Response(url, { status: 403 }),
    async url => Response.json({ ok: false, description: url }),
    async url => new Response(url),
  ]) await assert.rejects(sendTelegramDocument({ ...config, fetchImpl }), safe);
});

test("텔레그램 HTML을 이스케이프하고 줄과 이모지를 보존해 분할한다", () => {
  assert.equal(escapeHtml("A & <B>"), "A &amp; &lt;B&gt;");
  assert.deepEqual(splitTelegramMessage("ab\n1234", 4), ["ab", "1234"]);
  assert.deepEqual(splitTelegramMessage("123😀45", 4), ["123", "😀45"]);
  assert.throws(() => splitTelegramMessage("abc", 0));
});

test("음수 그룹 ID로 4000자 초과 메시지를 순서대로 전송한다", async () => {
  const calls = [];
  const text = "가".repeat(4000) + "\n끝";
  const result = await sendTelegramMessage({
    ...telegram, text,
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      return Response.json({ ok: true, result: { message_id: calls.length } });
    },
  });
  assert.deepEqual(result, { ok: true, chunksSent: 2, messageIds: [1, 2] });
  assert.deepEqual(calls.map(({ body }) => JSON.parse(body).text), ["가".repeat(4000), "끝"]);
  for (const call of calls) {
    assert.equal(call.url, "https://api.telegram.org/bot" + telegram.botToken + "/sendMessage");
    assert.equal(call.method, "POST");
    assert.ok(call.signal instanceof AbortSignal);
    const body = JSON.parse(call.body);
    assert.equal(body.chat_id, telegram.chatId);
    assert.equal(body.parse_mode, "HTML");
    assert.equal(body.link_preview_options.is_disabled, true);
  }
});

test("텔레그램 설정과 API 오류에서 토큰을 노출하지 않는다", async () => {
  const options = { ...telegram, text: "알림" };
  for (const fetchImpl of [
    async (url) => { throw new Error(url); },
    async (url) => new Response(url, { status: 403 }),
    async (url) => Response.json({ ok: false, description: url }),
    async (url) => new Response(url),
  ]) {
    await assert.rejects(sendTelegramMessage({ ...options, fetchImpl }), (error) =>
      !error.stack.includes(telegram.botToken) && /텔레그램/.test(error.message));
  }
  for (const invalid of [{ botToken: "" }, { botToken: "123:x/y" }, { chatId: "abc" }]) {
    await assert.rejects(sendTelegramMessage({ ...options, ...invalid, fetchImpl: assert.fail }), /설정/);
  }
});

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const serviceAccount = {
  client_email: "test@example.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  token_uri: "https://oauth2.googleapis.com/token",
};
const serviceAccountJson = JSON.stringify(serviceAccount);
const decode = (value) => JSON.parse(Buffer.from(value, "base64url"));

test("JSON과 base64에서 서비스 계정과 리터럴 개행을 복원하고 잘못된 키는 거부한다", () => {
  const escaped = serviceAccountJson.replaceAll("\\n", "\\\\n");
  for (const raw of [serviceAccountJson, escaped, Buffer.from(escaped).toString("base64")]) {
    const account = parseServiceAccount(raw);
    assert.equal(account.client_email, serviceAccount.client_email);
    assert.ok(account.private_key === serviceAccount.private_key);
  }
  for (const raw of ["{secret", "{}", '{"client_email":"a@b.c","private_key":"secret"}']) {
    assert.throws(() => parseServiceAccount(raw), (error) => !error.stack.includes("secret"));
  }
});

test("Google JWT의 클레임과 RSA-SHA256 서명이 유효하다", () => {
  const jwt = createGoogleJwt({
    clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key,
    scope: "read", tokenUri: serviceAccount.token_uri, nowSeconds: 1000,
  });
  const [header, payload, signature] = jwt.split(".");
  assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(decode(payload), {
    iss: "test@example.com", scope: "read", aud: serviceAccount.token_uri, iat: 1000, exp: 4600,
  });
  const verifier = createVerify("RSA-SHA256").update(header + "." + payload);
  assert.ok(verifier.verify(publicKey, signature, "base64url"));
});

test("읽기 전용 JWT를 Google OAuth 토큰으로 교환한다", async () => {
  let request;
  const token = await fetchGoogleAccessToken({
    serviceAccount,
    fetchImpl: async (url, options) => {
      request = { url, ...options };
      return Response.json({ access_token: "test-access" });
    },
  });
  assert.equal(token, "test-access");
  assert.equal(request.url, serviceAccount.token_uri);
  assert.equal(request.method, "POST");
  assert.ok(request.signal instanceof AbortSignal);
  const form = new URLSearchParams(request.body);
  assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  assert.equal(decode(form.get("assertion").split(".")[1]).scope,
    "https://www.googleapis.com/auth/analytics.readonly");
});

test("OAuth HTTP, 네트워크, JSON 오류에서 원문을 폐기한다", async () => {
  for (const fetchImpl of [
    async () => { throw new Error(serviceAccountJson); },
    async () => new Response("secret", { status: 401 }),
    async () => new Response("secret"),
    async () => Response.json({ error: "secret" }),
  ]) {
    await assert.rejects(fetchGoogleAccessToken({ serviceAccount, fetchImpl }), (error) =>
      /OAuth/.test(error.message) && !/secret|BEGIN PRIVATE KEY/.test(error.stack));
  }
});

const gaOptions = { propertyId: "123", serviceAccountJson, startDate: "7daysAgo", endDate: "yesterday" };
const row = (dimensions, metrics) => ({
  dimensionValues: dimensions.map((value) => ({ value })),
  metricValues: metrics.map((value) => ({ value: String(value) })),
});

function mockGoogle(requests, reports) {
  return async (url, options) => {
    requests.push({ url, ...options });
    if (url === serviceAccount.token_uri) return Response.json({ access_token: "test-access" });
    return Response.json({ reports });
  };
}

test("GA4 기간명으로 비교하고 경로를 합친 뒤 전체와 기사 순위를 따로 구한다", async () => {
  const calls = [];
  const reports = [
    { rows: [row(["previous"], [10, 40, 0, 25, 0.5]), row(["current"], [15, 30, 90, 50, 0.75])] },
    { rows: [row(["20261225"], [8, 12, 28])] },
    { rows: [
      ...Array.from({ length: 11 }, (_, i) => row(["/page" + i, "페이지"], [35 - i, 12])),
      row(["/post/2", "두 번째"], [14, 8]),
      row(["/post/1/", "첫 번째"], [11, 5]),
      row(["/post/1", "옛 제목"], [9, 3]),
    ] },
    { rows: [row(["Organic Search", "google"], [12, 10])] },
    { rows: [row(["page_view"], [90]), row(["category_select"], [3])] },
  ];
  const report = await fetchGa4Report({
    ...gaOptions, compareStartDate: "14daysAgo", compareEndDate: "8daysAgo",
    fetchImpl: mockGoogle(calls, reports),
  });
  const request = calls[1];
  assert.equal(request.url, "https://analyticsdata.googleapis.com/v1beta/properties/123:batchRunReports");
  assert.equal(request.headers.Authorization, "Bearer test-access");
  assert.ok(request.signal instanceof AbortSignal);
  const { requests } = JSON.parse(request.body);
  assert.equal(requests.length, 5);
  assert.equal(requests[0].dateRanges[1].startDate, "14daysAgo");
  assert.equal(report.overview.current.activeUsers, 15);
  assert.equal(report.overview.previous.engagementRate, 0.5);
  assert.deepEqual(report.overview.delta, {
    activeUsers: 50, sessions: -25, screenPageViews: null, averageSessionDuration: 100, engagementRate: 50,
  });
  assert.deepEqual(report.daily, [{ date: "20261225", activeUsers: 8, sessions: 12, screenPageViews: 28 }]);
  assert.deepEqual(report.topArticles, [
    { path: "/post/1", title: "첫 번째", views: 20, users: 8 },
    { path: "/post/2", title: "두 번째", views: 14, users: 8 },
  ]);
  assert.equal(report.topPages.length, 10);
  assert.equal(report.topPages[0].path, "/page0");
  assert.deepEqual(report.channels, [{ channel: "Organic Search", source: "google", sessions: 12, users: 10 }]);
  assert.deepEqual(report.events, { category_select: 3, related_article_click: 0, page_view: 90 });
});

test("인코딩된 한글 경로를 병합하고 잘못된 퍼센트 인코딩은 원문을 유지한다", async () => {
  const pages = { rows: [
    row(["/post/%EA%B9%80/1/", "기사"], [5, 3]),
    row(["/post/김/1", "기사"], [4, 2]),
    row(["/post/%EA/2/", "다른 기사"], [1, 1]),
  ] };
  const report = await fetchGa4Report({ ...gaOptions, fetchImpl: mockGoogle([], [{}, {}, pages, {}, {}]) });
  assert.deepEqual(report.topArticles, [
    { path: "/post/김/1", title: "기사", views: 9, users: 5 },
    { path: "/post/%EA/2", title: "다른 기사", views: 1, users: 1 },
  ]);
  assert.deepEqual(report.topPages, report.topArticles);
});

test("GA4 데이터가 없는 기간은 0으로 표시하고 비교를 생략할 수 있다", async () => {
  const report = await fetchGa4Report({ ...gaOptions, fetchImpl: mockGoogle([], [{}, {}, {}, {}, {}]) });
  assert.equal(report.overview.current.sessions, 0);
  assert.equal(report.overview.delta, null);
  assert.deepEqual(report.topPages, []);
});

const absoluteRange = { startDate: "2024-02-28", endDate: "2024-03-01" };
for (const [label, missing] of [
  ["첫날 누락", [0]], ["중간 날 누락", [1]], ["마지막 날 누락", [2]], ["전체 0건", [0, 1, 2]],
]) {
  test(`GA4 ${label} 시 윤일을 포함한 전체 기간을 날짜순으로 채운다`, async () => {
    const dates = ["20240228", "20240229", "20240301"];
    const rows = dates.flatMap((date, i) => missing.includes(i) ? [] : [row([date], [i + 1, 5, 8])]).reverse();
    const report = await fetchGa4Report({
      ...gaOptions, ...absoluteRange, fetchImpl: mockGoogle([], [{}, rows.length ? { rows } : {}, {}, {}, {}]),
    });
    assert.deepEqual(report.daily, dates.map((date, i) => missing.includes(i)
      ? { date, activeUsers: 0, sessions: 0, screenPageViews: 0 }
      : { date, activeUsers: i + 1, sessions: 5, screenPageViews: 8 }));
  });
}

test("GA4 조회 실패 시 액세스 토큰과 서버 응답을 오류에 포함하지 않는다", async () => {
  for (const fail of [
    async () => new Response("test-access", { status: 403 }),
    async () => { throw new Error("Bearer test-access"); },
    async () => Response.json({ reports: ["test-access"] }),
  ]) {
    const fetchImpl = async (url) => url === serviceAccount.token_uri
      ? Response.json({ access_token: "test-access" }) : fail();
    await assert.rejects(fetchGa4Report({ ...gaOptions, ...absoluteRange, fetchImpl }), (error) =>
      /GA4/.test(error.message) && !error.stack.includes("test-access"));
  }
});

const shell = "<div class='app' id='root'></div>";
test("기본 공개 경로와 기사에서 HTTP 200, 비어 있지 않은 SPA 셸을 검사한다", async () => {
  const result = await runSiteHealthCheck({
    sampleArticlePaths: ["/post/1"],
    fetchImpl: async (url, options) => {
      if (options.method !== "GET" || !options.signal) throw new Error();
      switch (new URL(url).pathname) {
        case "/post/1": return new Response("", { status: 404 });
        case "/about": return new Response("", { status: 500 });
        case "/quiz": return new Response("  ");
        case "/memoir": return new Response("<div data-id='root'></div>");
        default: return new Response(shell);
      }
    },
  });
  assert.equal(DEFAULT_PUBLIC_PATHS.length, 7);
  assert.equal(result.ok, false);
  assert.equal(result.summary.total, 8);
  assert.equal(result.summary.failed, 4);
  assert.equal(result.summary.passed, 4);
  assert.ok(result.summary.avgLatencyMs >= 0);
  assert.ok(result.issues.every(({ severity }) => severity === "critical"));
  assert.deepEqual(result.results.map(({ status }) => status), [200, 200, 200, 500, 200, 200, 200, 404]);
});

test("응답 지연은 경고로 분류하고 네트워크 오류는 원문 없이 실패로 기록한다", async () => {
  const slow = await runSiteHealthCheck({
    paths: ["/"], slowThresholdMs: 1,
    fetchImpl: async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(shell);
    },
  });
  assert.ok(slow.ok);
  assert.equal(slow.summary.warnings, 1);
  assert.equal(slow.issues[0].severity, "warn");
  const failed = await runSiteHealthCheck({
    paths: ["/?token=secret"],
    fetchImpl: async () => { throw new Error("secret"); },
  });
  assert.equal(failed.issues[0].severity, "critical");
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
});

test("이미지 HEAD가 405 또는 501이면 Range GET으로 재검사하고 HTML 대체 응답을 거부한다", async () => {
  const calls = [];
  const result = await runSiteHealthCheck({
    paths: [], sampleImageUrls: ["/405", "/501", "/ok", "/broken"],
    fetchImpl: async (url, options) => {
      calls.push(options);
      if (url.endsWith("/broken")) return new Response(null, { headers: { "Content-Type": "text/html" } });
      if (options.method === "GET") {
        return new Response(new Uint8Array([255]), { status: 206, headers: { "Content-Type": "image/jpeg" } });
      }
      return new Response(null, { status: url.endsWith("/ok") ? 200 : Number(url.slice(-3)) });
    },
  });
  assert.equal(result.summary.passed, 3);
  assert.equal(result.summary.failed, 1);
  assert.deepEqual(result.imageResults.map(({ status }) => status), [206, 206, 200, 200]);
  assert.equal(calls.filter(({ method }) => method === "HEAD").length, 4);
  assert.ok(calls.every((call) => call.signal && (call.method === "HEAD" || call.headers.Range === "bytes=0-0")));
});

const env = {
  TELEGRAM_BOT_TOKEN: telegram.botToken, TELEGRAM_CHAT_ID: telegram.chatId,
  GA4_SERVICE_ACCOUNT_JSON: serviceAccountJson,
};

test("정션 또는 심볼릭 링크를 통해 실행해도 CLI 도움말이 표시된다", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "gmag-entry-"));
  const link = join(folder, "monitoring");
  await symlink(import.meta.dirname, link, "junction");
  t.after(async () => {
    await unlink(link);
    await rmdir(folder);
  });
  const output = execFileSync(process.execPath, [join(link, "smoke-test.mjs"), "--help"], { encoding: "utf8" });
  assert.match(output, /G-mag 운영 스모크 테스트/);
});

test("CLI 옵션을 파싱하고 잘못된 일수와 알 수 없는 옵션은 거부한다", () => {
  assert.equal(parseSmokeArgs([]).days, 7);
  const options = parseSmokeArgs(["--days", "14", "--dry-run", "--skip-health", "--skip-ga4", "--skip-telegram"]);
  assert.equal(options.days, 14);
  assert.ok(options.dryRun && options.skipHealth && options.skipGa4 && options.skipTelegram);
  for (const args of [["--days", "0"], ["--days", "1.2"], ["--days"], ["--secret"]]) {
    assert.throws(() => parseSmokeArgs(args), (error) => !error.message.includes("secret"));
  }
});

test("dry-run은 네트워크 없이 설정과 한국어 메시지 예시만 출력한다", async () => {
  const logs = [];
  let calls = 0;
  const code = await runSmokeTest(["--dry-run"], {
    env, log: (line) => logs.push(line), fetchImpl: async () => { calls++; },
  });
  assert.equal(code, 0);
  assert.equal(calls, 0);
  const output = logs.join("\n");
  assert.match(output, /미리보기/);
  assert.match(output, /<b>.*G-mag/);
  assert.match(output, /7일/);
  assert.doesNotMatch(output, /TEST_secret|BEGIN PRIVATE KEY|test@example|1001234567890/);
});

test("텔레그램 요약은 점검 대상과 기사 제목을 HTML로 이스케이프한다", () => {
  const message = buildSmokeMessage({
    days: 3,
    health: {
      ok: false, summary: { total: 2, passed: 1, failed: 1, warnings: 0, avgLatencyMs: 55 },
      issues: [{ severity: "critical", target: "/<post>", message: "A & B" }],
    },
    ga4: {
      overview: {
        current: { activeUsers: 15, sessions: 20, screenPageViews: 33, averageSessionDuration: 5, engagementRate: 0.5 },
        delta: { activeUsers: 50 },
      },
      topArticles: [{ title: "A & <B>", views: 28 }],
    },
  });
  assert.match(message, /실패/);
  assert.match(message, /&lt;post&gt;.*A &amp; B/);
  assert.match(message, /3일/);
  assert.match(message, /\+50%/);
  assert.match(message, /A &amp; &lt;B&gt;.*28/);
});

test("헬스체크 이후 GA4가 실패해도 안전한 텔레그램 알림을 보내고 종료 코드 1을 반환한다", async () => {
  const logs = [];
  const hosts = [];
  const code = await runSmokeTest([], {
    env, log: (line) => logs.push(line),
    fetchImpl: async (url, options) => {
      const host = new URL(url).hostname;
      hosts.push(host);
      if (host === "g-mag.netlify.app") return new Response(shell);
      if (host === "oauth2.googleapis.com") throw new Error(serviceAccountJson);
      logs.push(JSON.parse(options.body).text);
      return Response.json({ ok: true, result: { message_id: 7 } });
    },
  });
  assert.equal(code, 1);
  assert.deepEqual(hosts, [...Array(7).fill("g-mag.netlify.app"), "oauth2.googleapis.com", "api.telegram.org"]);
  assert.match(logs.join("\n"), /GA4.*실패/);
  assert.doesNotMatch(logs.join("\n"), /BEGIN PRIVATE KEY|TEST_secret/);
});

test("선택하지 않은 서비스의 자격 증명은 필요하지 않다", async () => {
  const code = await runSmokeTest(["--skip-ga4", "--skip-telegram"], {
    env: {}, log: () => {}, fetchImpl: async () => new Response(shell),
  });
  assert.equal(code, 0);
});

test("긴 HTML에서도 태그와 이스케이프 문자 중간을 자르지 않는다", async () => {
  const chunks = [];
  const text = "<b>" + "가".repeat(3995) + "&amp;끝</b>";
  await sendTelegramMessage({
    ...telegram, text,
    fetchImpl: async (url, { body }) => {
      chunks.push(JSON.parse(body).text);
      return Response.json({ ok: true, result: { message_id: chunks.length } });
    },
  });
  assert.ok(chunks.every((chunk) => chunk.length <= 4000 && /^<b>.*<\/b>$/.test(chunk)));
  assert.equal(chunks.map((chunk) => chunk.slice(3, -4)).join(""), text.slice(3, -4));
  assert.ok(chunks.at(-1).includes("&amp;"));
  assert.deepEqual(splitTelegramMessage("abc&amp;끝", 6), ["abc", "&amp;끝"]);
});

test("GA4 서버가 페이지 목록을 나눠 주면 다음 응답까지 병합해 순위를 계산한다", async () => {
  const offsets = [];
  const report = await fetchGa4Report({
    ...gaOptions,
    fetchImpl: async (url, options) => {
      if (url === serviceAccount.token_uri) return Response.json({ access_token: "mock" });
      const { requests } = JSON.parse(options.body);
      if (requests.length === 1) {
        offsets.push(requests[0].offset);
        return Response.json({ reports: [{ rows: [row(["/post/1/", "1"], [3, 1])] }] });
      }
      return Response.json({ reports: [{}, {}, {
        rowCount: 3, rows: [row(["/", "홈"], [7, 3]), row(["/post/1", "1"], [5, 2])],
      }, {}, {}] });
    },
  });
  assert.deepEqual(offsets, ["2"]);
  assert.equal(report.topPages[0].path, "/post/1");
  assert.equal(report.topPages[0].views, 8);
});

test("서비스 계정 파일을 읽고 기본 속성과 직전 동기간으로 조회한다", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "gmag-smoke-"));
  const file = join(folder, "ga4-service-account.json");
  t.after(async () => {
    await unlink(file);
    await rmdir(folder);
  });
  await writeFile(file, serviceAccountJson, { mode: 0o600 });
  const calls = [];
  const code = await runSmokeTest(["--skip-health", "--skip-telegram", "--days", "3"], {
    env: { GA4_SERVICE_ACCOUNT_FILE: file }, log: () => {},
    fetchImpl: mockGoogle(calls, [{}, {}, {}, {}, {}]),
  });
  assert.equal(code, 0);
  assert.match(calls[1].url, /properties\/563340664:batchRunReports/);
  const { requests } = JSON.parse(calls[1].body);
  assert.deepEqual(requests[0].dateRanges, [
    { startDate: "3daysAgo", endDate: "yesterday", name: "current" },
    { startDate: "6daysAgo", endDate: "4daysAgo", name: "previous" },
  ]);
});

test("CLI가 정제된 설정 오류와 HTTP 상태를 출력하고 응답 원문과 인증 정보는 숨긴다", async () => {
  const logs = [];
  const code = await runSmokeTest([], {
    env: { ...env, SITE_BASE_URL: "https://user:secret@example.com" },
    log: (line) => logs.push(line),
    fetchImpl: async (url) => {
      if (url === serviceAccount.token_uri) return Response.json({ access_token: "test-access" });
      const status = url.includes("api.telegram.org") ? 401 : 403;
      return new Response(url + serviceAccountJson + "test-access", { status });
    },
  });
  const output = logs.join("\n");
  assert.equal(code, 1);
  assert.match(output, /사이트 점검 실패.*SITE_BASE_URL.*HTTPS/);
  assert.match(output, /GA4 조회 실패.*HTTP 403/);
  assert.match(output, /텔레그램 전송 실패.*HTTP 401/);
  assert.doesNotMatch(output, /secret|test-access|BEGIN PRIVATE KEY|api\.telegram\.org/);
});

test("잘못된 설정과 전송 오류는 종료 코드 1을 반환하고 원문을 출력하지 않는다", async () => {
  const logs = [];
  const log = (line) => logs.push(line);
  for (const settings of [
    { GA4_SERVICE_ACCOUNT_FILE: "invalid-secret-path" },
    { GA4_SERVICE_ACCOUNT_JSON: "{TEST_secret" },
    { TELEGRAM_BOT_TOKEN: telegram.botToken },
  ]) {
    assert.equal(await runSmokeTest(["--dry-run"], { env: settings, log }), 1);
  }
  assert.equal(await runSmokeTest(["--skip-health", "--skip-ga4"], {
    env, log, fetchImpl: async (url) => { throw new Error(url); },
  }), 1);
  assert.doesNotMatch(logs.join("\n"), /secret|TEST_secret|BEGIN PRIVATE KEY/);
});

test("시간 초과를 감지하고 나머지 경로는 계속 검사한다", async () => {
  const result = await runSiteHealthCheck({
    paths: ["/slow", "/"], timeoutMs: 5,
    fetchImpl: async (url, { signal }) => {
      if (url.endsWith("/slow")) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        signal.throwIfAborted();
      }
      return new Response(shell);
    },
  });
  assert.equal(result.summary.passed, 1);
  assert.equal(result.issues[0].code, "TIMEOUT");
});

test("비교 기간을 식별할 수 없는 응답은 0으로 잘못 보고하지 않는다", async () => {
  const reports = [{ rows: [row(["unexpected"], [12, 2, 3, 4, 5])] }, {}, {}, {}, {}];
  await assert.rejects(fetchGa4Report({
    ...gaOptions, compareStartDate: "14daysAgo", compareEndDate: "8daysAgo",
    fetchImpl: mockGoogle([], reports),
  }), /GA4/);
});
