import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDailyAlertMessage, buildDailyBriefMessage, runDailyMonitor } from "./daily-monitor.mjs";
import { buildWeeklyReportMessage, runWeeklyReport } from "./weekly-report.mjs";
import { buildWeeklyHtmlReport } from "./weeklyHtmlReport.mjs";
import { reportDates } from "./reportRuntime.mjs";
import {
  buildSanitizedAdvisorInput, generateRuleBasedInsights, generateWeeklyInsights, stripSiteTitleSuffix,
} from "./advisor.mjs";

const geminiApiKey = "private-gemini-key";
const ga4 = {
  overview: {
    current: { activeUsers: 100, sessions: 120, screenPageViews: 150, engagementRate: 0.5, averageSessionDuration: 61 },
    delta: { activeUsers: 10, sessions: 20, screenPageViews: -40 },
  },
  topArticles: [{ title: "공개 기사 <A> & B | German Magazine", path: "/post/private-user/1", views: 12 }],
  channels: [{ channel: "Organic Search", source: "private-user", sessions: 80 }],
  events: { category_select: 5, related_article_click: 2 },
};
const health = {
  summary: { total: 7, passed: 6, failed: 1, warnings: 1, avgLatencyMs: 450 },
  issues: [{ severity: "critical", target: "/post/%EA%B9%80%3C%26%3E/1", message: "HTTP 500" }],
};
const security = {
  migrationReady: false,
  sampleArticles: [{ title: "공개 기사 <A> & B" }],
  summary: {
    recent_alerts: [{ meta: { username: "private-user", title: "비공개 초안", token: "secret-key" } }],
  },
  alerts: [{ severity: "critical", code: "admin.forbidden", message: "접근 차단 <1건>" }],
  npmAudit: { critical: 1, high: 2, moderate: 3, summary: "Critical 1건 · High 2건 · Moderate 3건" },
};
const data = { ga4, health, security };

test("키가 없으면 트래픽·이벤트·장애·감사·의존성에 대한 규칙만 실행한다", async () => {
  let calls = 0;
  const advice = await generateWeeklyInsights({ ...data, fetchImpl: () => { calls++; } });
  assert.equal(calls, 0);
  assert.deepEqual(advice, generateRuleBasedInsights(data));
  assert.equal(advice.source, "rules");
  const text = JSON.stringify(advice);
  for (const pattern of [/급감/, /5회/, /2회/, /지연/, /실패/, /보안/, /002/, /npm audit.*Critical/]) {
    assert.match(text, pattern);
  }
  assert.equal(stripSiteTitleSuffix("기사 — German Magazine"), "기사");
  assert.equal(stripSiteTitleSuffix("German Magazine 시리즈"), "German Magazine 시리즈");
});

test("AI 입력은 크기 제한과 필드 허용 목록을 지키고 식별자·원문·인증 정보를 제외한다", () => {
  const unsafe = ["private-user", "private-user@example.org", "192.0.2.42", "fe80::1", "sb_secret_abcd"];
  const input = buildSanitizedAdvisorInput({
    ...data, ga4: {
      ...ga4, events: { ...ga4.events, secret: "secret-key" },
      topArticles: [...ga4.topArticles, ...unsafe.map(title => ({ title, views: 7 }))],
      channels: [{ channel: "private-user", source: "secret-key", sessions: 4 }],
    },
  });
  const text = JSON.stringify(input);
  assert.match(text, /공개 기사/);
  assert.doesNotMatch(text, /private-user|비공개|secret|192\.0|fe80|recent_alerts|German Magazine/);
  const large = buildSanitizedAdvisorInput({
    ...data, ga4: { ...ga4, topArticles: Array(50).fill({ title: "가".repeat(2000), views: 12 }) },
    security: { ...security, sampleArticles: [{ title: "가".repeat(2000) }] },
  });
  assert.ok(Buffer.byteLength(JSON.stringify(large)) <= 2048);
});

test("Gemini는 헤더로만 인증하고 한국어 응답을 최대 3개, 각 120자로 정리한다", async () => {
  let request;
  const advice = await generateWeeklyInsights({
    ...data, geminiApiKey,
    fetchImpl: async (url, options) => {
      request = { url, ...options };
      const text = JSON.stringify({ highlights: ["가".repeat(140), "나", "다", "라"], urgent: [], improvements: [" 개선 "] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    },
  });
  assert.equal(advice.source, "gemini");
  assert.equal(advice.highlights.length, 3);
  assert.equal(advice.highlights[0].length, 120);
  assert.deepEqual(advice.improvements, ["개선"]);
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
  assert.ok(!("temperature" in JSON.parse(request.body).generationConfig));
  assert.equal(request.headers["x-goog-api-key"], geminiApiKey);
  assert.ok(request.signal instanceof AbortSignal);
  assert.equal(request.redirect, "error");
  assert.doesNotMatch(request.body, /private-gemini-key|private-user|비공개 초안/);
});

test("Gemini HTTP·타임아웃·잘못된 JSON과 키 반사 응답은 원문 없이 규칙으로 폴백한다", async () => {
  for (const fetchImpl of [
    async () => { throw new DOMException(geminiApiKey, "TimeoutError"); },
    async () => new Response(geminiApiKey, { status: 403 }),
    async () => new Response(geminiApiKey),
    async () => Response.json({ candidates: [] }),
    async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      highlights: [geminiApiKey], urgent: [], improvements: [],
    }) }] } }] }),
  ]) {
    const advice = await generateWeeklyInsights({ ...data, geminiApiKey, fetchImpl });
    assert.deepEqual(advice, { ...generateRuleBasedInsights(data), fallback: true });
    assert.ok(!JSON.stringify(advice).includes(geminiApiKey));
  }
});

const env = {
  SUPABASE_URL: "https://test.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "private-service-key",
  TELEGRAM_BOT_TOKEN: "123456:private-bot-token", TELEGRAM_CHAT_ID: "-100000",
  SITE_BASE_URL: "https://site.example", GEMINI_API_KEY: geminiApiKey, GITHUB_ACTIONS: "true",
};
const noLeaks = /private-|비공개|공개 기사|<b>|BEGIN PRIVATE|<채널>|secret-key|Bearer/;
function setup({ events = {}, broken = false, pruneFails = false, missing = false } = {}) {
  const calls = [];
  const logs = [];
  const messages = [];
  const commands = [];
  const summary = {
    ...security.summary, audit_counts: { total: 1, by_event: events, by_severity: { critical: 0 } },
    auth_events: { source_available: true, failed_login_supported: false }, inventory: { active_admins: 2 },
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, ...options });
    const { hostname, pathname } = new URL(url);
    if (pathname.endsWith("gmag_security_summary")) {
      return missing ? new Response(null, { status: 404 }) : Response.json(summary);
    }
    if (pathname.endsWith("gmag_articles")) return Response.json([{
      id: 15, title: "공개 기사 <A> & B", legacy_directory: "private-user/1",
      cover_image_url: "https://image.example/cover.webp?token=secret-key",
    }]);
    if (hostname === "site.example") {
      return new Response('<div id="root"></div>', { status: broken && pathname.startsWith("/post/") ? 500 : 200 });
    }
    if (hostname === "image.example") return new Response(null, { headers: { "Content-Type": "image/webp" } });
    if (hostname === "api.telegram.org") {
      if (pathname.endsWith("/sendDocument")) return Response.json({ ok: true, result: { message_id: 25 } });
      messages.push(JSON.parse(options.body).text);
      return Response.json({ ok: true, result: { message_id: messages.length } });
    }
    if (pathname.endsWith("gmag_prune_audit_logs")) {
      if (pruneFails) throw new Error(env.SUPABASE_SERVICE_ROLE_KEY);
      return Response.json(3);
    }
    if (hostname === "oauth2.googleapis.com") return Response.json({ access_token: "private-access" });
    if (hostname === "analyticsdata.googleapis.com") {
      const { startDate, endDate } = JSON.parse(options.body).requests[1].dateRanges[0];
      const row = (dims, values) => ({
        dimensionValues: dims.map(value => ({ value })), metricValues: values.map(value => ({ value: String(value) })),
      });
      const daily = [row([endDate.replaceAll("-", "")], [50, 60, 105])];
      if (startDate !== endDate) daily.unshift(row([startDate.replaceAll("-", "")], [30, 40, 45]));
      return Response.json({ reports: [
        { rows: [row(["current"], [100, 120, 150, 60, 0.5]), row(["previous"], [90, 100, 250, 65, 0.4])] },
        { rows: daily },
        { rows: [row(["/post/1", ga4.topArticles[0].title], [12, 10])] },
        { rows: [row(["<채널>", "private-user"], [33, 10])] },
        { rows: [row(["category_select"], [5]), row(["related_article_click"], [2])] },
      ] });
    }
    throw new Error("unexpected request");
  };
  const runCommandImpl = async (cmd, args) => {
    commands.push(args);
    return { stdout: JSON.stringify({ metadata: { vulnerabilities: { critical: 5, high: 44, moderate: 3 } } }) };
  };
  return { calls, logs, messages, commands, options: { env, fetchImpl, runCommandImpl, log: s => logs.push(s) } };
}

test("리포트 생성 시각의 한국 날짜를 기준으로 연말을 포함한 연속 두 기간을 조회한다", () => {
  assert.deepEqual(reportDates(7, "2026-01-02T15:00:00Z"), {
    startDate: "2025-12-27", endDate: "2026-01-02",
    compareStartDate: "2025-12-20", compareEndDate: "2025-12-26",
  });
});

test("일일 브리핑은 어제와 그 전날을 비교하고 정상이어도 AI 호출 없이 한 번 전송한다", async () => {
  const { calls, messages, logs, options } = setup();
  const code = await runDailyMonitor([], { ...options, env: { ...env, GA4_SERVICE_ACCOUNT_JSON: accountJson } });
  assert.equal(code, 0);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /^📰 <b>G-mag 일일 브리핑 · 정상<\/b> \(\d{4}-\d{2}-\d{2}\)/);
  assert.match(messages[0], /방문자.*100.*세션.*120.*조회수.*150.*-40%/s);
  assert.match(messages[0], /공개 기사 &lt;A&gt; &amp; B/);
  assert.match(messages[0], /분야 선택.*5회.*이어서 읽기.*2회/);
  assert.doesNotMatch(messages[0], /German Magazine/);
  const ga = calls.find(c => c.url.includes("batchRunReports"));
  const ranges = JSON.parse(ga.body).requests[0].dateRanges;
  assert.match(ranges[0].startDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(ranges[0].startDate, ranges[0].endDate);
  assert.equal(ranges[1].startDate, ranges[1].endDate);
  assert.equal(Date.parse(ranges[0].startDate) - Date.parse(ranges[1].startDate), 86400000);
  assert.ok(messages[0].includes(ranges[0].endDate));
  assert.ok(!calls.some(c => c.url.includes("generateContent")));
  assert.doesNotMatch(logs.join(""), noLeaks);
  assert.match(buildDailyBriefMessage({ generatedAt: "2026-01-01T16:00:00Z" }), /2026-01-01/);
});

test("일간 --alerts-only 정상은 기사와 표지까지 점검하고 npm·텔레그램을 실행하지 않는다", async () => {
  const { calls, logs, messages, commands, options } = setup();
  assert.equal(await runDailyMonitor(["--alerts-only", "--window-hours", "12"], options), 0);
  assert.equal(messages.length, 0);
  assert.equal(commands.length, 0);
  assert.ok(calls.some(call => call.url.endsWith("/post/private-user/1")));
  assert.ok(calls.some(call => call.method === "HEAD" && call.url.includes("image.example")));
  assert.match(logs.join(""), /사이트 9\/9.*보안 경보 0건/);
  assert.doesNotMatch(logs.join(""), noLeaks);
});

test("일간 장애·주의·강제 알림을 구분하고 공개 로그에 메시지나 상세 데이터를 쓰지 않는다", async () => {
  for (const [settings, args, label] of [
    [{ broken: true }, ["--alerts-only"], /^🚨 .*긴급.*\n<blockquote>.*HTTP 500/],
    [{ events: { "admin.auth_failed": 2 } }, ["--alerts-only"], /^⚠️ .*주의.*\n<blockquote>.*인증 실패/],
    [{}, ["--alerts-only", "--force-notify"], /정상/],
  ]) {
    const { logs, messages, options } = setup(settings);
    await runDailyMonitor(args, options);
    assert.equal(messages.length, 1);
    assert.match(messages[0], label);
    assert.doesNotMatch(messages[0], /secret-key|비공개/);
    assert.doesNotMatch(logs.join(""), noLeaks);
  }
});

test("GA4 누락·실패·생략 시에도 사이트와 보안 점검 결과를 전송한다", async () => {
  for (const [args, key, status] of [[[], "", "생략"], [[], "private-invalid", "실패"], [["--skip-ga4"], accountJson, "생략"]]) {
    const { options, calls, messages, logs } = setup();
    await runDailyMonitor(args, { ...options, env: { ...env, GA4_SERVICE_ACCOUNT_JSON: key } });
    assert.equal(messages.length, 1);
    assert.ok(messages[0].includes("GA4 조회 " + status));
    assert.match(messages[0], /사이트 9\/9.*보안 경보 0건/s);
    assert.ok(!calls.some(c => c.url.includes("googleapis.com")));
    assert.doesNotMatch(logs.join(""), noLeaks);
  }
});

test("일간과 주간 알림은 장애 경로를 디코딩 후 이스케이프하고 잘못된 인코딩은 보존한다", () => {
  const issues = [...health.issues, { severity: "warn", target: "/post/%EA/2", message: "지연" }];
  for (const build of [buildDailyAlertMessage, buildWeeklyReportMessage]) {
    const text = build({ health: { ...health, issues } });
    assert.ok(text.includes("/post/김&lt;&amp;&gt;/1 · HTTP 500"));
    assert.ok(text.includes("/post/%EA/2 · 지연"));
    assert.equal(issues[0].target, "/post/%EA%B9%80%3C%26%3E/1");
  }
});

test("주간 상단에 상태와 긴급 경보를 표시하며 npm 취약점은 상태에서 분리한다", () => {
  const clean = { ga4, health: { summary: { failed: 0 }, issues: [] }, security: { alerts: [], npmAudit: security.npmAudit } };
  assert.match(buildWeeklyReportMessage(clean), /^📰 <b>G-mag 주간 리포트 · 정상<\/b>/);
  assert.match(buildWeeklyReportMessage({ ...clean, pruneFailed: true }), /^⚠️ .*주의/);
  assert.match(buildWeeklyReportMessage({ ...clean, security: { alerts: [{ severity: "warn", message: "주의" }] } }), /^⚠️ .*주의/);
  const message = buildWeeklyReportMessage(data);
  assert.match(message, /^🚨 .*긴급.*\n<blockquote>[^<]*HTTP 500[^<]*접근 차단 &lt;1건&gt;<\/blockquote>/);
});

test("주간 본문은 제목 꼬리표를 제거하고 외부 문자열을 이스케이프하며 보안과 npm을 분리한다", () => {
  const text = buildWeeklyReportMessage({
    ...data, days: 7, insights: { source: "gemini", highlights: ["<핵심>"], urgent: [], improvements: ["A & B"] },
  });
  assert.match(text, /7일/);
  assert.match(text, /-40%/);
  assert.match(text, /공개 기사 &lt;A&gt; &amp; B/);
  assert.match(text, /분야 선택.*5회.*이어서 읽기.*2회/);
  assert.match(text, /비밀번호.*실패.*미지원/);
  assert.match(text, /npm audit.*Critical 1건/);
  assert.match(text, /&lt;핵심&gt;/);
  assert.match(text, /접근 차단 &lt;1건&gt;/);
  assert.match(text, /A &amp; B/);
  assert.doesNotMatch(text, /German Magazine|<핵심>|비공개|private-user/);
});

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const accountJson = JSON.stringify({
  client_email: "report@example.org", private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
});

test("주간 Gemini 입력에 인증 정보와 원문 경로가 없고 응답은 텔레그램에만 표시된다", async () => {
  const { options, messages, logs } = setup();
  let prompt;
  const code = await runWeeklyReport(["--skip-prune"], {
    ...options, env: { ...env, GA4_SERVICE_ACCOUNT_JSON: accountJson },
    fetchImpl: async (url, init) => {
      if (!url.includes("generateContent")) return options.fetchImpl(url, init);
      prompt = init.body;
      const text = JSON.stringify({ highlights: ["<AI 코멘트>"], urgent: [], improvements: [] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    },
  });
  assert.equal(code, 0);
  assert.match(prompt, /공개 기사/);
  assert.doesNotMatch(prompt, /private-|secret-key|비공개|BEGIN PRIVATE|example\.org|recent_alerts/);
  assert.match(messages[0], /&lt;AI 코멘트&gt;/);
  assert.match(messages[0], /최근 7일 조회수 <code>▄▁▁▁▁▁█<\/code>/);
  assert.doesNotMatch(logs.join(""), /코멘트/);
  assert.doesNotMatch(logs.join(""), noLeaks);
});

test("주간 집계 기간, 180일 보관 정리, 실패 내성과 비공개 발송을 검증한다", async () => {
  for (const pruneFails of [true, false]) {
    const { calls, messages, commands, logs, options } = setup({ pruneFails });
    const code = await runWeeklyReport(["--days", "14", "--skip-ai"], {
      ...options, env: { ...env, GA4_SERVICE_ACCOUNT_JSON: accountJson },
    });
    assert.equal(code, 0);
    assert.equal(commands.length, 1);
    assert.ok(commands[0].includes("--package-lock-only"));
    const ga = calls.find(c => c.url.includes("batchRunReports"));
    const ranges = JSON.parse(ga.body).requests[0].dateRanges;
    assert.equal(Date.parse(ranges[0].endDate) - Date.parse(ranges[0].startDate), 13 * 86400000);
    assert.equal(Date.parse(ranges[0].startDate) - Date.parse(ranges[1].startDate), 14 * 86400000);
    const prune = calls.find(c => c.url.endsWith("gmag_prune_audit_logs"));
    assert.equal(prune.method, "POST");
    assert.deepEqual(JSON.parse(prune.body), { p_keep_days: 180 });
    assert.equal(prune.headers.apikey, env.SUPABASE_SERVICE_ROLE_KEY);
    assert.equal(prune.redirect, "error");
    assert.ok(prune.signal instanceof AbortSignal);
    assert.ok(!calls.some(c => c.url.includes("generateContent")));
    assert.equal(messages.length, 1);
    assert.match(messages[0], /공개 기사 &lt;A&gt; &amp; B/);
    assert.match(messages[0], /&lt;채널&gt;/);
    assert.match(messages[0], /High 44건/);
    assert.match(messages[0], /<blockquote>/);
    assert.match(messages[0], /최근 14일 조회수 <code>▄▁{12}█<\/code>/);
    const sends = calls.filter(c => c.url.includes("api.telegram.org"));
    assert.equal(sends.length, 2);
    assert.ok(sends[0].url.endsWith("/sendMessage"));
    assert.ok(sends[1].url.endsWith("/sendDocument"));
    assert.equal(sends[1].body.get("chat_id"), JSON.parse(sends[0].body).chat_id);
    const file = sends[1].body.get("document");
    assert.match(file.name, /^gmag-weekly-\d{4}-\d{2}-\d{2}\.html$/);
    const html = await file.text();
    assert.match(html, /<svg/);
    assert.equal(html.match(/<rect /g).length, 14);
    assert.equal(html.match(/<rect [^>]*height="0"/g).length, 12);
    assert.match(html, /<span class="tag">High 44건<\/span>/);
    assert.equal(html.includes("보관 정리 실패"), pruneFails);
    assert.doesNotMatch(html, /private-|비공개|secret-key|recent_alerts/);
    assert.equal(messages[0].match(/High 44건/g).length, 1);
    assert.equal(messages[0].includes("감사 로그 보관 정리 실패"), pruneFails);
    assert.doesNotMatch(messages[0], /private-|비공개|German Magazine/);
    assert.doesNotMatch(logs.join(""), noLeaks);
  }
});

test("주간 --skip-html과 --skip-telegram은 파일을 보내지 않는다", async () => {
  for (const flag of ["--skip-html", "--skip-telegram"]) {
    const { options, calls, messages } = setup();
    assert.equal(await runWeeklyReport([flag, "--skip-ga4", "--skip-ai", "--skip-prune"], options), 0);
    assert.equal(messages.length, flag === "--skip-html" ? 1 : 0);
    assert.ok(!calls.some(c => c.url.endsWith("/sendDocument")));
  }
});

test("주간 HTML 생성 실패는 이미 발송한 요약을 유지하고 오류 원문을 숨긴다", async () => {
  const { options, calls, messages, logs } = setup();
  let sentBeforeRender = false;
  const code = await runWeeklyReport(["--skip-ga4", "--skip-prune", "--skip-ai"], {
    ...options, buildHtml: () => {
      sentBeforeRender = messages.length === 1;
      throw new Error(env.TELEGRAM_BOT_TOKEN);
    },
  });
  assert.equal(sentBeforeRender, true);
  assert.equal(code, 1);
  assert.equal(messages.length, 1);
  assert.ok(!calls.some(c => c.url.endsWith("/sendDocument")));
  assert.match(logs.join(""), /요약 발송 완료 · 첨부 실패/);
  assert.doesNotMatch(logs.join(""), noLeaks);
});

test("주간 전송 오류는 실패를 알리고 요약을 중복 발송하지 않는다", async () => {
  for (const failedMethod of ["sendDocument", "sendMessage"]) {
    const { options, logs } = setup();
    const sent = [];
    const code = await runWeeklyReport(["--skip-ga4", "--skip-security", "--skip-health", "--skip-ai"], {
      ...options, fetchImpl: async (url, init) => {
        const name = url.split("/").at(-1);
        sent.push(name);
        if (name === failedMethod) throw new Error(url);
        return options.fetchImpl(url, init);
      },
    });
    assert.equal(code, 1);
    assert.deepEqual(sent, failedMethod === "sendMessage" ? ["sendMessage"] : ["sendMessage", "sendDocument"]);
    assert.match(logs.join(""), failedMethod === "sendMessage" ? /발송 실패/ : /요약 발송 완료 · 첨부 실패/);
    assert.doesNotMatch(logs.join(""), noLeaks);
  }
});

test("--save-html은 dry-run에서만 예시 파일을 저장하고 외부 호출을 하지 않는다", async t => {
  const dir = await mkdtemp(join(tmpdir(), "gmag-preview-"));
  const file = join(dir, "preview.html");
  t.after(async () => {
    await unlink(file).catch(() => {});
    await rmdir(dir);
  });
  const { options, calls, logs } = setup();
  await assert.rejects(runWeeklyReport(["--save-html", file], options), /dry-run/);
  await assert.rejects(runWeeklyReport(["--dry-run", "--skip-html", "--save-html", file], options), /skip-html/);
  assert.equal(await runWeeklyReport(["--dry-run", "--save-html", file], options), 0);
  await assert.rejects(runWeeklyReport(["--dry-run", "--save-html", file], options), { code: "EEXIST" });
  const html = await readFile(file, "utf8");
  assert.match(html, /<svg/);
  assert.equal(calls.length, 0);
  assert.doesNotMatch(logs.join(""), noLeaks);
});

test("002 미적용 및 --skip-prune은 정리를 호출하지 않는다", async () => {
  for (const missing of [true, false]) {
    const { options, calls, messages } = setup({ missing });
    const args = ["--skip-ga4", "--skip-ai", ...(missing ? [] : ["--skip-prune"])];
    assert.equal(await runWeeklyReport(args, options), 0);
    assert.ok(!calls.some(c => c.url.endsWith("gmag_prune_audit_logs")));
    assert.equal(messages.length, 1);
    assert.doesNotMatch(messages[0], /보관 정리 실패/);
    assert.match(messages[0], /2\. 사이트 상태/);
    assert.match(messages[0], /3\. 급히 볼 것/);
  }
});

test("두 CLI 모두 dry-run은 외부 요청과 npm 실행이 없고 로컬에서만 본문을 표시한다", async () => {
  for (const run of [runDailyMonitor, runWeeklyReport]) {
    for (const local of [true, false]) {
      const { options, logs, calls, commands } = setup();
      assert.equal(await run(["--dry-run"], { ...options, env: local ? {} : env }), 0);
      assert.equal(calls.length + commands.length, 0);
      if (local) assert.match(logs.join(""), /미리보기.*\n.*<b>G-mag/);
      else assert.doesNotMatch(logs.join(""), noLeaks);
    }
  }
});

test("오프라인 주간 HTML은 CSP를 설정하고 모든 외부 문자열을 이스케이프한다", () => {
  const attack = '<script>alert(1)</script>"\'&<img onerror="x">';
  const html = buildWeeklyHtmlReport({
    generatedAt: "2026-12-27T15:23:00Z", periodLabel: attack,
    ga4: {
      ...ga4, daily: [{ date: "20261226", screenPageViews: 22 }, { date: "20261227", screenPageViews: 10 }],
      topArticles: [{ title: attack, views: 12 }], channels: [{ channel: attack, sessions: 3 }],
    },
    health: { ...health, issues: [{ target: attack, message: attack }] },
    security: { ...security, npmAudit: { summary: attack }, alerts: [{ message: attack, severity: "warn" }] },
    insights: { urgent: [attack], improvements: [attack], highlights: [attack], source: "gemini" },
    pruneFailed: true,
  });
  assert.ok(html.includes('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:;">'));
  assert.doesNotMatch(html, /<script|<img|<link|<iframe|@import|recent_alerts|private-user|비공개|secret-key/i);
  assert.ok(html.split("&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;").length >= 10);
  assert.match(html, /<svg[^>]*[\s\S]*<rect/);
  assert.match(html, /2026-12-28 00:23 KST/);
  assert.match(html, /보관 정리 실패/);
  assert.match(html, /비밀번호 로그인 실패/);
});

test("주간 HTML은 증감률이 없을 때 모든 증감 배지를 비교 불가로 표시한다", () => {
  for (const delta of [null, undefined]) {
    const html = buildWeeklyHtmlReport({ ga4: { overview: { ...ga4.overview, delta } } });
    assert.equal(html.match(/비교 불가/g).length, 3);
  }
});

test("주간 HTML에 데이터가 없거나 0이어도 깨진 차트와 숫자를 출력하지 않는다", () => {
  for (const ga4 of [null, { daily: [] }, { daily: [{ date: "20261225", screenPageViews: 0 }] }]) {
    const html = buildWeeklyHtmlReport({ ga4 });
    assert.doesNotMatch(html, /NaN|Infinity|undefined/);
    if (!ga4?.daily.length) assert.match(html, /일별 데이터가 없습니다/);
  }
});

test("잘못된 기간 인수와 발송 실패 시 인증 정보나 원문이 출력되지 않는다", async () => {
  const { options, calls, logs } = setup();
  for (const days of ["0", "-1", "7;echo private-key", "1.1"]) {
    await assert.rejects(runWeeklyReport(["--days", days], options), error => !error.message.includes("private"));
  }
  assert.equal(calls.length, 0);
  assert.equal(await runDailyMonitor(["--force-notify", "--skip-health", "--skip-security"], {
    ...options, fetchImpl: async url => { throw new Error(url); },
  }), 1);
  assert.doesNotMatch(logs.join(""), noLeaks);
});

test("공개 워크플로우는 최소 권한으로 지정 시각에 실행하고 수동 입력을 셸 코드와 분리한다", async () => {
  for (const [name, cron] of [["daily-monitor", "17 0 * * *"], ["weekly-report", "23 0 * * 1"]]) {
    const yaml = await readFile(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), "utf8");
    assert.ok(yaml.includes(`cron: "${cron}"`));
    assert.match(yaml, /permissions:\s+contents: read/);
    assert.match(yaml, /timeout-minutes: 10/);
    assert.match(yaml, /concurrency:/);
    assert.match(yaml, /workflow_dispatch:/);
    assert.match(yaml, /actions\/checkout@v7/);
    assert.match(yaml, /actions\/setup-node@v7/);
    assert.match(yaml, /node-version: "22"/);
    assert.doesNotMatch(yaml, /npm ci|pull_request|contents: write/);
    const [, preflight, shell] = yaml.split("run: |");
    const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID",
      "GA4_SERVICE_ACCOUNT_JSON"];
    const check = preflight.split("      - ")[0];
    for (const key of required) assert.ok(check.includes(key));
    assert.match(check, /exit 1/);
    assert.doesNotMatch(check, /GEMINI_API_KEY|\$\{\{|set -x/);
    assert.ok(shell.includes(`node scripts/monitoring/${name}.mjs`));
    assert.doesNotMatch(shell, /\$\{\{|eval\s/);
    if (name === "weekly-report") {
      assert.match(yaml, /DAYS: \$\{\{ inputs\.days/);
      assert.match(shell, /\$DAYS.*=~/);
      assert.match(shell, /--days "\$DAYS"/);
      assert.match(yaml, /SKIP_AI: \$\{\{ inputs\.skip_ai/);
    } else {
      assert.match(yaml, /FORCE_NOTIFY: \$\{\{ inputs\.force_notify/);
      assert.match(yaml, /ALERTS_ONLY: \$\{\{ inputs\.alerts_only/);
      assert.match(yaml, /GA4_PROPERTY_ID: \$\{\{ vars\.GA4_PROPERTY_ID/);
      assert.match(shell, /--alerts-only/);
      assert.match(shell, /--window-hours 26/);
    }
  }
});
