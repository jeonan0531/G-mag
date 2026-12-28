import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const sampleQuery = "gmag_articles?select=id,title,legacy_directory,cover_image_url" +
  "&status=eq.published&order=published_at.desc,id.desc&limit=5";

// thresholds는 이벤트별로 필요한 경계값만 덮어쓴다. 예: { "admin.auth_failed": { critical: 3 } }
const rules = [
  ["admin.auth_missing", "인증 없는 관리자 요청", { warn: 20 }],
  ["admin.auth_failed", "관리자 인증 실패", { warn: 2, critical: 5 }],
  ["admin.origin_blocked", "허용되지 않은 출처 차단", { warn: 3 }],
  ["admin.error", "관리자 요청 처리 오류", { warn: 3 }],
  ["reporter.admin_created", "운영진 계정 생성", { critical: 1 }],
  ["reporter.role_changed", "기자 권한 변경", { critical: 1 }],
  ["reporter.auth_user_changed", "기존 로그인 계정 교체 또는 해제", { critical: 1 }],
  ["article.published_deleted", "발행 기사 삭제", { warn: 1, critical: 3 }],
];

// 동일한 이벤트명에 정상 작업과 보안 위험이 섞이므로 DB의 심각도별 건수를 사용한다.
const criticalRules = [
  ["admin.forbidden", "비관리자 접근 차단"],
  ["reporter.deleted", "운영진 계정 삭제"],
  ["reporter.auth_user_linked", "운영진 로그인 계정 연결"],
];

function securityAlerts(summary, thresholds) {
  const alerts = [];
  const { by_event: events, by_severity: severity, critical_by_event: criticalEvents = {} } = summary.audit_counts;
  for (const [code, label, defaults] of rules) {
    const count = events[code];
    const { warn, critical } = { ...defaults, ...thresholds[code] };
    if (count >= critical || count >= warn) {
      alerts.push({ severity: count >= critical ? "critical" : "warn", code, message: `${label} ${count}건` });
    }
  }
  for (const [code, label] of criticalRules) {
    const count = criticalEvents[code] ?? 0;
    if (count >= 1) {
      alerts.push({ severity: "critical", code, message: `${label} ${count}건` });
    } else if (code === "admin.forbidden" && events[code] >= 1) {
      alerts.push({ severity: "warn", code, message: `운영진 접근 제한 ${events[code]}건` });
    }
  }
  if (severity.critical > 0 && !alerts.some(a => a.severity === "critical")) {
    alerts.push({ severity: "critical", code: "audit.critical", message: `심각한 감사 이벤트 ${severity.critical}건` });
  }
  if (summary.auth_events?.source_available === false) {
    alerts.push({ severity: "warn", code: "AUTH_LOG_UNAVAILABLE", message: "Supabase Auth 감사 로그를 읽을 수 없습니다." });
  }
  return alerts;
}

function runCommand(command, args, options) {
  // Windows의 npm.cmd는 셸이 필요하다. 명령과 인자는 아래 고정 목록에서만 전달한다.
  if (process.platform === "win32") {
    return runFile("cmd.exe", ["/d", "/c", command, ...args], options);
  }
  return runFile(command, args, options);
}

async function auditDependencies(appDir, timeoutMs, runCommandImpl) {
  try {
    let output;
    try {
      output = await runCommandImpl("npm", ["audit", "--package-lock-only", "--omit=dev", "--json"], {
        cwd: appDir, timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
      });
    } catch (error) {
      // 취약점이 있으면 npm은 유효한 JSON을 출력한 뒤에도 코드 1로 종료한다.
      if (error?.code !== 1 || !error.stdout) throw error;
      output = error;
    }
    const data = JSON.parse(output.stdout ?? output);
    const { critical, high, moderate } = data.metadata.vulnerabilities;
    if (data.error || ![critical, high, moderate].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new Error();
    }
    const summary = `Critical ${critical}건 · High ${high}건 · Moderate ${moderate}건`;
    return { critical, high, moderate, summary };
  } catch {
    const auditError = "npm audit 결과를 확인할 수 없습니다.";
    return { auditError, summary: auditError };
  }
}

async function request(url, options, fetchImpl, summary = false) {
  let status;
  try {
    const response = await fetchImpl(url, { ...options, redirect: "error" });
    status = response.status;
    if (summary && status === 404) {
      await response.body?.cancel();
      return null;
    }
    const data = await response.json();
    if (summary && data?.code === "PGRST202") return null;
    if (!response.ok) throw new Error();
    if (summary) {
      if (!data?.audit_counts?.by_event || !data.audit_counts.by_severity) throw new Error();
    } else if (!Array.isArray(data)) {
      throw new Error();
    }
    return data;
  } catch {
    const label = summary ? "보안 집계" : "발행 기사";
    const http = Number.isInteger(status) ? ` (HTTP ${status})` : "";
    throw new Error(`Supabase ${label} 조회 실패${http}`);
  }
}

export async function runSecurityCheck({
  supabaseUrl, serviceRoleKey, windowHours = 24, thresholds = {}, runNpmAudit = true,
  appDir = "g-mag", timeoutMs = 15000, fetchImpl = fetch, runCommandImpl = runCommand,
}) {
  const url = URL.parse(supabaseUrl);
  const local = url?.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || (url.protocol !== "https:" && !local) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash || !serviceRoleKey?.trim()) {
    throw new Error("Supabase 프로젝트 주소와 서비스 키를 확인하세요.");
  }
  const now = new Date();
  const since = new Date(now.getTime() - windowHours * 3600000);
  if (!Number.isFinite(windowHours) || windowHours <= 0 || !Number.isFinite(since.getTime())) {
    throw new Error("점검 시간은 양수로 지정하세요.");
  }
  const base = url.origin + "/rest/v1/";
  const headers = { apikey: serviceRoleKey, Authorization: "Bearer " + serviceRoleKey };
  const summary = await request(base + "rpc/gmag_security_summary", {
    method: "POST", signal: AbortSignal.timeout(timeoutMs),
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ p_since: since.toISOString() }),
  }, fetchImpl, true);
  const migrationReady = summary !== null;
  const alerts = migrationReady ? securityAlerts(summary, thresholds) : [{
    severity: "warn", code: "migration.missing", message: "002_gmag_audit_logs.sql 적용 여부와 RPC 등록 상태를 확인하세요.",
  }];

  let sampleArticles = [];
  try {
    const articles = await request(base + sampleQuery, {
      method: "GET", headers, signal: AbortSignal.timeout(timeoutMs),
    }, fetchImpl);
    sampleArticles = articles.map(article => ({
      ...article,
      path: "/post/" + String(article.legacy_directory || article.id).split("/").map(encodeURIComponent).join("/"),
    }));
  } catch {
    alerts.push({ severity: "warn", code: "articles.unavailable", message: "발행 기사 표본을 조회하지 못했습니다." });
  }
  // 빌드 도구도 포함되는 의존성 점검은 주간 보고용으로만 수집한다.
  const npmAudit = runNpmAudit ? await auditDependencies(appDir, timeoutMs, runCommandImpl) : null;
  return {
    ok: !alerts.some(a => a.severity === "critical"), checkedAt: now.toISOString(),
    windowHours, migrationReady, summary, sampleArticles, npmAudit, alerts,
  };
}
