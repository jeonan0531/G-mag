import test from "node:test";
import assert from "node:assert/strict";
import { runSecurityCheck } from "./securityCheck.mjs";

const config = { supabaseUrl: "https://test.supabase.co/", serviceRoleKey: "test-private-key" };
const article = { id: 12, title: "기사", legacy_directory: null, cover_image_url: "https://example.org/test.webp" };

function mockCheck(events = {}, criticalByEvent = {}, articles = [article]) {
  const calls = [];
  const critical = Object.values(criticalByEvent).reduce((sum, count) => sum + count, 0);
  const summary = {
    audit_counts: { by_event: events, critical_by_event: criticalByEvent, by_severity: { critical } },
    auth_events: { source_available: true, failed_login_supported: false },
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, ...options });
    return Response.json(options.method === "POST" ? summary : articles);
  };
  return { calls, summary, options: { ...config, runNpmAudit: false, fetchImpl } };
}

test("지정한 기간의 보안 집계와 최신 발행 기사 5건만 요청한다", async () => {
  const legacy = { ...article, id: 11, legacy_directory: "5/김?#%/1" };
  const { calls, options } = mockCheck({}, {}, [article, legacy]);
  const result = await runSecurityCheck({ ...options, windowHours: 6 });
  assert.equal(result.ok, true);
  assert.equal(result.migrationReady, true);
  assert.deepEqual(result.alerts, []);
  assert.equal(result.npmAudit, null);
  assert.deepEqual(result.sampleArticles, [
    { ...article, path: "/post/12" }, { ...legacy, path: "/post/5/%EA%B9%80%3F%23%25/1" },
  ]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://test.supabase.co/rest/v1/rpc/gmag_security_summary");
  assert.equal(calls[0].method, "POST");
  assert.equal(Date.parse(result.checkedAt) - Date.parse(JSON.parse(calls[0].body).p_since), 21600000);
  assert.equal(calls[1].url, "https://test.supabase.co/rest/v1/gmag_articles?select=id,title,legacy_directory,cover_image_url&status=eq.published&order=published_at.desc,id.desc&limit=5");
  for (const call of calls) {
    assert.equal(call.headers.apikey, config.serviceRoleKey);
    assert.equal(call.headers.Authorization, "Bearer " + config.serviceRoleKey);
    assert.equal(call.redirect, "error");
    assert.ok(call.signal instanceof AbortSignal);
  }
});

test("무인증 스캔, 무효 JWT, 서버 오류와 발행 기사 삭제에만 각 임계치를 적용한다", async () => {
  for (const [event, count, severity] of [
    ["admin.auth_missing", 19, null], ["admin.auth_missing", 20, "warn"], ["admin.auth_failed", 1, null],
    ["admin.auth_failed", 2, "warn"], ["admin.auth_failed", 5, "critical"],
    ["admin.origin_blocked", 3, "warn"], ["reporter.role_changed", 1, "critical"],
    ["admin.error", 2, null], ["admin.error", 3, "warn"],
    ["article.draft_deleted", 30, null], ["article.published_deleted", 1, "warn"],
    ["article.published_deleted", 3, "critical"],
    ["reporter.admin_created", 1, "critical"], ["reporter.auth_user_changed", 1, "critical"],
  ]) {
    const { options } = mockCheck({ [event]: count });
    const result = await runSecurityCheck(options);
    assert.deepEqual(result.alerts.map(a => a.severity), severity ? [severity] : [], event);
    assert.equal(result.ok, severity !== "critical");
    assert.ok(result.alerts.every(a => a.message && a.code));
  }
  const { options } = mockCheck({ "admin.auth_failed": 3 });
  const result = await runSecurityCheck({ ...options, thresholds: { "admin.auth_failed": { critical: 3 } } });
  assert.equal(result.alerts[0].severity, "critical");
});

test("임시 비밀번호 미변경은 경고만, 비관리자 접근과 운영진 삭제·연결은 심각으로 분류한다", async () => {
  const mixed = { "admin.forbidden": 4, "reporter.deleted": 3, "reporter.auth_user_linked": 7 };
  const normal = await runSecurityCheck(mockCheck(mixed).options);
  assert.equal(normal.ok, true);
  assert.deepEqual(normal.alerts.map(a => [a.code, a.severity]), [["admin.forbidden", "warn"]]);
  const critical = { "admin.forbidden": 1, "reporter.deleted": 1, "reporter.auth_user_linked": 1 };
  const blocked = await runSecurityCheck(mockCheck(mixed, critical).options);
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.alerts.map(a => a.code).sort(), Object.keys(critical).sort());
  assert.ok(blocked.alerts.every(a => a.severity === "critical" && a.message.includes("1건")));
  const unknown = await runSecurityCheck(mockCheck({ other: 1 }, { other: 1 }).options);
  assert.equal(unknown.alerts[0].severity, "critical");
});

test("Auth 원본을 읽을 수 없으면 경고하고 지원하지 않는 로그인 실패 수는 사용하지 않는다", async () => {
  const { summary, options } = mockCheck();
  summary.auth_events.login_failed = 50;
  assert.deepEqual((await runSecurityCheck(options)).alerts, []);
  summary.auth_events.source_available = false;
  const result = await runSecurityCheck(options);
  assert.equal(result.ok, true);
  assert.deepEqual(result.alerts.map(a => [a.code, a.severity]), [["AUTH_LOG_UNAVAILABLE", "warn"]]);
});

test("002 미적용 시 안내하고 발행 기사 점검은 계속한다", async () => {
  for (const status of [404, 400]) {
    const result = await runSecurityCheck({
      ...config, runNpmAudit: false,
      fetchImpl: async (url, { method }) => method === "GET" ? Response.json([article])
        : Response.json({ code: status === 400 ? "PGRST202" : "", message: config.serviceRoleKey }, { status }),
    });
    assert.equal(result.migrationReady, false);
    assert.equal(result.alerts[0].severity, "warn");
    assert.match(result.alerts[0].message, /002/);
    assert.deepEqual(result.sampleArticles, [{ ...article, path: "/post/12" }]);
    assert.doesNotMatch(JSON.stringify(result), /test-private-key/);
  }
});

test("HTTP, 응답 파싱, 네트워크 오류에서 키를 노출하지 않는다", async () => {
  for (const fetchImpl of [
    async () => new Response(config.serviceRoleKey, { status: 401 }),
    async () => new Response(config.serviceRoleKey),
    async () => { throw new Error(config.serviceRoleKey); },
  ]) {
    await assert.rejects(runSecurityCheck({ ...config, fetchImpl, runNpmAudit: false }),
      (error) => /Supabase/.test(error.message) && !error.stack.includes(config.serviceRoleKey));
  }
});

test("기사 표본 HTTP·네트워크 실패에도 운영진 생성 경보와 원래 집계를 유지한다", async () => {
  const event = { "reporter.admin_created": 1 };
  const { summary, options } = mockCheck(event, event);
  for (const fail of [
    async () => new Response(config.serviceRoleKey, { status: 500 }),
    async () => { throw new Error(config.serviceRoleKey); },
  ]) {
    const result = await runSecurityCheck({
      ...options, fetchImpl: (url, init) => init.method === "POST" ? options.fetchImpl(url, init) : fail(),
    });
    assert.equal(result.migrationReady, true);
    assert.equal(result.ok, false);
    assert.deepEqual(result.summary, summary);
    assert.deepEqual(result.sampleArticles, []);
    assert.deepEqual(result.alerts.map(a => [a.code, a.severity]), [
      ["reporter.admin_created", "critical"], ["articles.unavailable", "warn"],
    ]);
    assert.doesNotMatch(JSON.stringify(result), /test-private-key/);
  }
});

test("집계와 기사 API가 모두 404여도 마이그레이션 안내를 유지한다", async () => {
  const result = await runSecurityCheck({
    ...config, runNpmAudit: false, fetchImpl: async () => new Response(null, { status: 404 }),
  });
  assert.equal(result.migrationReady, false);
  assert.deepEqual(result.sampleArticles, []);
  assert.match(result.alerts[0].message, /002/);
});

test("일반 npm audit 결과에서 운영 의존성 취약점만 집계한다", async () => {
  const counts = { critical: 0, high: 0, moderate: 3 };
  const result = await runSecurityCheck({
    ...mockCheck().options, runNpmAudit: true,
    runCommandImpl: async () => ({ stdout: JSON.stringify({ metadata: { vulnerabilities: counts } }) }),
  });
  assert.equal(result.npmAudit.moderate, 3);
  assert.match(result.npmAudit.summary, /moderate 3/i);
  assert.deepEqual(result.alerts, []);
});

test("npm audit 취약점은 종료 코드 1이어도 주간 요약으로만 수집한다", async () => {
  const { options } = mockCheck();
  const counts = { critical: 5, high: 44, moderate: 3 };
  let command;
  const result = await runSecurityCheck({
    ...options, runNpmAudit: true,
    runCommandImpl: async (cmd, args, settings) => {
      command = [cmd, args, settings.cwd, settings.timeout];
      const stdout = JSON.stringify({ metadata: { vulnerabilities: { ...counts, low: 4 } } });
      throw Object.assign(new Error("secret"), { code: 1, stdout });
    },
  });
  assert.deepEqual(command, ["npm", ["audit", "--package-lock-only", "--omit=dev", "--json"], "g-mag", 15000]);
  assert.equal(result.npmAudit.critical, 5);
  assert.equal(result.npmAudit.high, 44);
  assert.match(result.npmAudit.summary, /critical 5.*high 44.*moderate 3/i);
  assert.deepEqual(result.alerts, []);
  assert.equal(result.ok, true);
});

test("npm 실행 실패와 오류 JSON은 안전한 auditError로 반환한다", async () => {
  for (const runCommandImpl of [
    async () => { throw new Error(config.serviceRoleKey); },
    async () => ({ stdout: JSON.stringify({ error: config.serviceRoleKey }) }),
  ]) {
    const result = await runSecurityCheck({ ...mockCheck().options, runNpmAudit: true, runCommandImpl });
    assert.ok(result.npmAudit.auditError);
    assert.ok(result.npmAudit.summary);
    assert.deepEqual(result.alerts, []);
    assert.equal(result.ok, true);
    assert.doesNotMatch(JSON.stringify(result), /test-private-key/);
  }
});
