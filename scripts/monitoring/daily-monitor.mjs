import { stripSiteTitleSuffix } from "./advisor.mjs";
import { escapeHtml } from "./telegram.mjs";
import {
  change, collectChecks, collectGa4, deliverReport, formatIssue, isEntryPoint, kstDate, parseReportArgs, runCli, siteSummary,
} from "./reportRuntime.mjs";

export function buildDailyBriefMessage({ ga4, health, security, generatedAt, windowHours = 24 }) {
  const issues = [...(health?.issues ?? []), ...(security?.alerts ?? [])];
  if (ga4?.failed) issues.push({ severity: "warn", message: "GA4 조회 실패" });
  const critical = issues.some(issue => issue.severity === "critical");
  const [icon, level] = critical ? ["🚨", "긴급"] : issues.length ? ["⚠️", "주의"] : ["📰", "정상"];
  const lines = [`${icon} <b>G-mag 일일 브리핑 · ${level}</b> (${kstDate(generatedAt, 1)})`];
  if (issues.length) {
    const details = issues.map(issue => `• ${issue.severity === "critical" ? "긴급" : "주의"} | ${formatIssue(issue)}`);
    lines.push(`<blockquote>${details.join("\n")}</blockquote>`);
  }
  lines.push("", siteSummary(health),
    security ? `최근 ${windowHours}시간 보안 경보 ${security.alerts.length}건` : "보안 점검 생략");
  if (ga4?.overview) {
    const { current, delta } = ga4.overview;
    lines.push("", "<b>어제 트래픽 · 전일 대비</b>",
      `방문자 ${current.activeUsers}명${change(delta?.activeUsers)} · 세션 ${current.sessions}회${change(delta?.sessions)}`,
      `조회수 ${current.screenPageViews}회${change(delta?.screenPageViews)}`,
      `분야 선택 ${ga4.events?.category_select ?? 0}회 · 이어서 읽기 ${ga4.events?.related_article_click ?? 0}회`);
    if (ga4.topArticles?.length) lines.push("", "<b>어제 인기 기사</b>");
    for (const [i, article] of (ga4.topArticles ?? []).slice(0, 3).entries()) {
      lines.push(`${i + 1}. ${escapeHtml(stripSiteTitleSuffix(article.title) || "제목 없음")} · ${article.views}회`);
    }
  } else if (!ga4?.failed) {
    lines.push("GA4 조회 생략");
  }
  return lines.join("\n");
}

export { buildDailyBriefMessage as buildDailyAlertMessage };

export async function runDailyMonitor(args, { env = process.env, fetchImpl = fetch, runCommandImpl, log = console.log } = {}) {
  const options = parseReportArgs(args, false);
  if (options.help) {
    log("일일 브리핑 [--dry-run] [--alerts-only] [--force-notify] [--window-hours 24] [--skip-ga4] [--skip-security] [--skip-health] [--skip-telegram]");
    return 0;
  }
  const runtime = { env, fetchImpl, runCommandImpl, log };
  const generatedAt = new Date();
  const [checks, ga4] = await Promise.all([collectChecks(options, runtime), collectGa4(options, runtime, generatedAt)]);
  const failed = checks.failed || Boolean(ga4?.failed);
  const notify = !options.alertsOnly || options.forceNotify || failed || checks.health?.issues.length || checks.security?.alerts.length;
  const text = buildDailyBriefMessage({ ...checks, ga4, generatedAt, windowHours: options.windowHours });
  return deliverReport({ ...checks, failed, text, notify, options }, runtime);
}

if (isEntryPoint(import.meta.url)) await runCli(runDailyMonitor);
