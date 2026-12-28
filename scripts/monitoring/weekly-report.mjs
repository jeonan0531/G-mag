import { writeFile } from "node:fs/promises";
import { generateWeeklyInsights, stripSiteTitleSuffix } from "./advisor.mjs";
import {
  change, channelTotals, collectChecks, collectGa4, deliverReport, formatIssue, isEntryPoint,
  kstDate, parseReportArgs, reportPeriod, runCli, siteSummary, weeklyStatus,
} from "./reportRuntime.mjs";
import { escapeHtml, sendTelegramDocument } from "./telegram.mjs";
import { buildWeeklyHtmlReport } from "./weeklyHtmlReport.mjs";

async function pruneAuditLogs(env, fetchImpl) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  try {
    const url = new URL("/rest/v1/rpc/gmag_prune_audit_logs", env.SUPABASE_URL);
    const response = await fetchImpl(url.href, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_keep_days: 180 }),
    });
    return response.ok && Number.isSafeInteger(await response.json());
  } catch {
    return false;
  }
}

function miniTrend(rows) {
  const blocks = "▁▂▃▄▅▆▇█";
  const views = rows.map(row => Math.max(0, Number(row.screenPageViews) || 0));
  const max = Math.max(1, ...views);
  return views.map(value => blocks[Math.round(value / max * 7)]).join("");
}

function trafficLines(ga4) {
  if (!ga4?.overview) return [ga4 ? "GA4 조회 실패" : "GA4 조회 생략"];
  const { current, delta } = ga4.overview;
  const list = [
    `활성 사용자 <code>${current.activeUsers}명${change(delta?.activeUsers)}</code> · 세션 <code>${current.sessions}회${change(delta?.sessions)}</code>`,
    `조회수 <code>${current.screenPageViews}회${change(delta?.screenPageViews)}</code> · 평균 세션 ${Math.round(current.averageSessionDuration)}초 · 참여율 ${Math.round(current.engagementRate * 100)}%`,
  ];
  if (ga4.daily?.length) {
    const rows = ga4.daily.slice(-28);
    list.push(`최근 ${rows.length}일 조회수 <code>${miniTrend(rows)}</code>`);
  }
  list.push("", "🏆 <b>2. 인기 기사 TOP 5</b>");
  for (const [index, item] of (ga4.topArticles ?? []).slice(0, 5).entries()) {
    const title = stripSiteTitleSuffix(item.title) || "제목 없음";
    list.push(`${index + 1}. ${escapeHtml(title)} · <code>${item.views}회</code>`);
  }
  if (!ga4.topArticles?.length) list.push("집계된 기사가 없습니다.");
  list.push("", "🧭 <b>3. 유입 채널과 탐색</b>", "<i>상위 유입 소스 10개 기준</i>");
  for (const [channel, sessions] of channelTotals(ga4)) {
    list.push(`• ${escapeHtml(channel)} · <code>${sessions}세션</code>`);
  }
  list.push(`분야 선택 ${ga4.events?.category_select ?? 0}회 · 이어서 읽기 ${ga4.events?.related_article_click ?? 0}회`);
  return list;
}

function auditLines(security, pruneFailed) {
  if (!security) return ["보안 점검 생략"];
  const { summary, alerts = [], npmAudit } = security;
  const lines = [`보안 경보 ${alerts.length}건 · 심각 ${alerts.filter(a => a.severity === "critical").length}건`];
  if (summary?.audit_counts) {
    const { audit_counts: counts, auth_events: auth, inventory } = summary;
    const logins = auth?.source_available && Number.isInteger(auth.login_success) ? auth.login_success + "회" : "집계 불가";
    lines.push(`감사 기록 ${Number(counts.total)}건 · 로그인 성공 ${logins}`);
    if (Number.isInteger(inventory?.active_admins) && Number.isInteger(inventory.published_articles)) {
      lines.push(`활성 운영진 ${inventory.active_admins}명 · 발행 기사 ${inventory.published_articles}편`);
    }
  }
  for (const alert of alerts) {
    if (alert.severity !== "critical") lines.push(`• ${escapeHtml(alert.message)}`);
  }
  lines.push("Auth 감사 로그 · 비밀번호 로그인 실패 집계 미지원");
  if (pruneFailed) lines.push("주의 · 감사 로그 보관 정리 실패. 180일 보관 정책을 확인하세요.");
  if (npmAudit) lines.push("", `<b>참고 · npm audit</b>  ${escapeHtml(npmAudit.summary)}`);
  return lines;
}

export function buildWeeklyReportMessage({ ga4, health, security, insights, days = 7, periodLabel, pruneFailed = false }) {
  const comparison = days === 7 ? "전주" : `직전 ${days}일`;
  const siteSection = ga4?.overview ? 4 : 2;
  const { icon, level, critical } = weeklyStatus({ ga4, health, security, pruneFailed });
  const lines = [`${icon} <b>G-mag 주간 리포트 · ${level}</b>`];
  if (critical.length) {
    lines.push(`<blockquote>${critical.map(issue => "• " + formatIssue(issue)).join("\n")}</blockquote>`);
  }
  lines.push(
    `${escapeHtml(periodLabel || "어제까지")} · ${days}일 · ${comparison} 대비`,
    `<blockquote>${escapeHtml(insights?.highlights?.[0] || siteSummary(health))}</blockquote>`,
    "", "📊 <b>1. 트래픽과 독자</b>", ...trafficLines(ga4),
    "", `🛡️ <b>${siteSection}. 사이트 상태와 보안 감사</b>`, siteSummary(health),
  );
  for (const issue of health?.issues ?? []) {
    if (issue.severity !== "critical") lines.push(`• ${formatIssue(issue)}`);
  }
  lines.push(...auditLines(security, pruneFailed), "", `💡 <b>${siteSection + 1}. 급히 볼 것과 개선 제안</b>`);
  const source = insights?.source === "gemini" ? "Gemini" : insights?.fallback ? "규칙 기반 · AI 대체" : "규칙 기반";
  lines.push(`<i>${source}</i>`);
  if (insights?.urgent?.length) {
    lines.push(`<blockquote>${insights.urgent.map(item => "⚠️ " + escapeHtml(item)).join("\n")}</blockquote>`);
  }
  for (const item of insights?.highlights?.slice(1) ?? []) lines.push(`• 요약 · ${escapeHtml(item)}`);
  for (const item of insights?.improvements ?? []) lines.push(`• 개선 · ${escapeHtml(item)}`);
  return lines.join("\n");
}

export async function runWeeklyReport(args, {
  env = process.env, fetchImpl = fetch, runCommandImpl, log = console.log, buildHtml = buildWeeklyHtmlReport,
} = {}) {
  const options = parseReportArgs(args, true);
  if (options.help) {
    log("주간 리포트 [--dry-run [--save-html 경로]] [--days 7] [--skip-ga4] [--skip-security] [--skip-health] [--skip-ai] [--skip-prune] [--skip-telegram] [--skip-html]");
    return 0;
  }
  const { days, dryRun, skipPrune, skipAi } = options;
  const runtime = { env, fetchImpl, runCommandImpl, log };
  const generatedAt = new Date();
  const ga4 = await collectGa4(options, runtime, generatedAt);
  const checks = await collectChecks(options, runtime);
  const { health, security } = checks;
  // 코멘트 생성과 병행하고 정리 결과를 본문에 반영한다.
  const pruning = !dryRun && !skipPrune && security?.migrationReady ? pruneAuditLogs(env, fetchImpl) : null;
  const insights = await generateWeeklyInsights({
    ga4, health, security, fetchImpl,
    geminiApiKey: dryRun || skipAi ? undefined : env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL?.trim() || undefined,
  });
  const pruneFailed = (await pruning) === false;
  const report = { ga4, health, security, days, insights, pruneFailed, generatedAt, periodLabel: reportPeriod(generatedAt, days) };
  const text = buildWeeklyReportMessage(report);
  if (options.saveHtml) {
    await writeFile(options.saveHtml, buildHtml(report), { encoding: "utf8", flag: "wx", mode: 0o600 });
  }
  // 요약 전송이 끝난 뒤에만 HTML을 만들고, 생성·전송 오류 원문은 공개 로그에 남기지 않는다.
  async function sendDashboard(config) {
    try {
      await sendTelegramDocument({
        ...config, filename: `gmag-weekly-${kstDate(generatedAt)}.html`,
        content: buildHtml(report), caption: "G-mag 주간 대시보드 · " + report.periodLabel,
      });
      return true;
    } catch {
      return false;
    }
  }
  const failed = checks.failed || Boolean(ga4?.failed);
  const sendAttachment = options.skipHtml ? undefined : sendDashboard;
  const code = await deliverReport({ ...checks, failed, text, sendAttachment, notify: true, options }, runtime);
  if (pruneFailed) log("감사 로그 보관 정리 실패 1건");
  return code;
}

if (isEntryPoint(import.meta.url)) await runCli(runWeeklyReport);
