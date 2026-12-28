import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fetchGa4Report } from "./ga4.mjs";
import { DEFAULT_BASE_URL, DEFAULT_PUBLIC_PATHS, runSiteHealthCheck } from "./healthCheck.mjs";
import { runSecurityCheck } from "./securityCheck.mjs";
import { escapeHtml, sendTelegramMessage } from "./telegram.mjs";

export function reportDates(days, generatedAt) {
  // 브리핑과 리포트는 표시 기간과 같은 KST 날짜로 요청한다. 스모크 테스트는 GA4 상대 날짜를 유지한다.
  const date = offset => generatedAt === undefined
    ? (offset === 1 ? "yesterday" : `${offset}daysAgo`)
    : kstDate(generatedAt, offset);
  return {
    startDate: date(days), endDate: date(1),
    compareStartDate: date(2 * days), compareEndDate: date(days + 1),
  };
}

export function kstDate(generatedAt = new Date(), daysAgo = 0) {
  const date = new Date(generatedAt);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
}

export function reportPeriod(generatedAt, days) {
  return `${kstDate(generatedAt, days)} – ${kstDate(generatedAt, 1)}`;
}

function previewGa4(days, generatedAt) {
  const views = [31, 48, 39, 63, 45, 32, 42];
  const daily = Array.from({ length: days }, (_, i) => {
    const screenPageViews = views[i % views.length];
    return {
      date: kstDate(generatedAt, days - i).replaceAll("-", ""), screenPageViews,
      activeUsers: Math.round(screenPageViews * 0.48), sessions: Math.round(screenPageViews * 0.66),
    };
  });
  const total = daily.reduce((sum, row) => sum + row.screenPageViews, 0);
  const titles = ["베를린의 작은 서점", "독일의 일요일은 왜 조용할까?", "기차를 타고 만난 라인강의 도시들",
    "바우하우스에서 배운 디자인", "나의 첫 독일어 수업"];
  return {
    overview: {
      current: { activeUsers: days === 1 ? daily[0].activeUsers : Math.round(total * 0.4),
        sessions: daily.reduce((sum, row) => sum + row.sessions, 0),
        screenPageViews: total, averageSessionDuration: 85, engagementRate: 0.62 },
      delta: { activeUsers: 20, sessions: 10, screenPageViews: -5 },
    },
    daily,
    topArticles: titles.map((title, i) => ({ title, views: Math.round(total * [0.24, 0.18, 0.14, 0.1, 0.08][i]) })),
    channels: ["Organic Search", "Direct", "Referral", "Organic Social"].map((channel, i) =>
      ({ channel, sessions: Math.round(total * [0.28, 0.2, 0.1, 0.06][i]) })),
    events: { category_select: days * 6, related_article_click: days * 4 },
  };
}

export async function collectGa4({ days, dryRun, skipGa4 }, { env, fetchImpl }, generatedAt) {
  if (skipGa4) return null;
  if (dryRun) return previewGa4(days ?? 1, generatedAt);
  try {
    const serviceAccountJson = await loadAccount(env);
    if (!serviceAccountJson && !days) return null;
    return await fetchGa4Report({
      propertyId: env.GA4_PROPERTY_ID?.trim() || "563340664",
      serviceAccountJson, ...reportDates(days ?? 1, generatedAt), fetchImpl,
    });
  } catch {
    return { failed: true };
  }
}

export function change(delta) {
  if (delta === null) return " (비교 불가)";
  if (!Number.isFinite(delta)) return "";
  const percent = Number(delta.toFixed(1));
  return ` (${percent > 0 ? "+" : ""}${percent}%)`;
}

export async function loadAccount(env) {
  if (env.GA4_SERVICE_ACCOUNT_JSON?.trim()) return env.GA4_SERVICE_ACCOUNT_JSON;
  if (!env.GA4_SERVICE_ACCOUNT_FILE?.trim()) return null;
  try {
    return await readFile(env.GA4_SERVICE_ACCOUNT_FILE.trim(), "utf8");
  } catch {
    throw new Error("GA4 서비스 계정 파일을 읽을 수 없습니다.");
  }
}

export function isEntryPoint(moduleUrl, scriptPath = process.argv[1]) {
  if (!scriptPath) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(scriptPath);
  } catch {
    return moduleUrl === pathToFileURL(scriptPath).href;
  }
}

export async function runCli(run) {
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch {
    console.error("모니터링 실행 실패. 옵션과 설정을 확인하세요.");
    process.exitCode = 1;
  }
}

export function parseReportArgs(args, weekly) {
  const period = weekly ? "days" : "window-hours";
  const flags = ["dry-run", "skip-security", "skip-health", "skip-telegram", "skip-ga4", "help",
    ...(weekly ? ["skip-ai", "skip-prune", "skip-html"] : ["force-notify", "alerts-only"])];
  const options = Object.fromEntries(flags.map(flag => [flag, { type: "boolean" }]));
  if (weekly) options["save-html"] = { type: "string" };
  options[period] = { type: "string", default: weekly ? "7" : "24" };
  let values;
  try {
    ({ values } = parseArgs({ args, options }));
  } catch {
    throw new Error("옵션을 확인하세요. --help로 사용법을 볼 수 있습니다.");
  }
  const saveHtml = values["save-html"];
  if (saveHtml !== undefined && (!values["dry-run"] || values["skip-html"] || !saveHtml.trim())) {
    throw new Error("--save-html 경로는 --dry-run에서만 지정하며 --skip-html과 함께 쓸 수 없습니다.");
  }
  const amount = Number(values[period]);
  const limit = weekly ? 365 : 8760;
  if (!/^[1-9]\d*$/.test(values[period]) || amount > limit) {
    throw new Error(`--${period}는 1~${limit} 범위의 정수입니다.`);
  }
  return {
    help: values.help, dryRun: values["dry-run"], skipSecurity: values["skip-security"],
    skipHealth: values["skip-health"], skipTelegram: values["skip-telegram"],
    forceNotify: values["force-notify"], skipGa4: values["skip-ga4"], skipAi: values["skip-ai"],
    alertsOnly: values["alerts-only"], skipHtml: values["skip-html"], saveHtml,
    skipPrune: values["skip-prune"], days: weekly ? amount : undefined, windowHours: weekly ? amount * 24 : amount,
  };
}

export async function collectChecks(options, { env, fetchImpl, runCommandImpl }) {
  const { dryRun, skipSecurity, skipHealth, windowHours, days } = options;
  let health;
  let security;
  let failed = false;
  const supabaseUrl = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!skipSecurity && (dryRun || supabaseUrl || serviceRoleKey || days)) {
    if (dryRun) {
      security = {
        migrationReady: true, alerts: [],
        summary: {
          audit_counts: { total: 4, by_severity: { info: 4, warn: 0, critical: 0 } },
          auth_events: { source_available: true, login_success: 3 },
        },
        npmAudit: days ? { critical: 0, high: 1, moderate: 2, summary: "Critical 0건 · High 1건 · Moderate 2건" } : null,
      };
    } else {
      try {
        security = await runSecurityCheck({
          supabaseUrl, serviceRoleKey, windowHours, runNpmAudit: Boolean(days), fetchImpl, runCommandImpl,
        });
      } catch {
        failed = true;
        security = { alerts: [{ severity: "critical", code: "security.unavailable", message: "보안 집계 조회 실패" }] };
      }
    }
  }
  if (!skipHealth) {
    if (dryRun) {
      const samples = days && security ? 5 : 0;
      const results = Array.from({ length: DEFAULT_PUBLIC_PATHS.length + samples }, () => ({ ok: true }));
      const imageResults = Array.from({ length: samples }, () => ({ ok: true }));
      const total = results.length + imageResults.length;
      health = {
        issues: [], results, imageResults,
        summary: { total, passed: total, failed: 0, warnings: 0, avgLatencyMs: 160 },
      };
    } else {
      const samples = security?.sampleArticles ?? [];
      try {
        health = await runSiteHealthCheck({
          baseUrl: env.SITE_BASE_URL?.trim() || DEFAULT_BASE_URL, fetchImpl,
          sampleArticlePaths: samples.map(article => article.path),
          sampleImageUrls: samples.map(article => article.cover_image_url).filter(Boolean),
        });
      } catch {
        failed = true;
        health = { issues: [{ severity: "critical", target: "사이트", message: "점검 실행 실패" }] };
      }
    }
  }
  return { health, security, failed };
}

export function channelTotals(ga4) {
  const totals = new Map();
  for (const { channel, sessions } of ga4?.channels ?? []) {
    totals.set(channel, (totals.get(channel) ?? 0) + (Number.isFinite(sessions) ? sessions : 0));
  }
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5);
}

export function displayTarget(target) {
  let path = target;
  try {
    path = decodeURIComponent(target);
  } catch {
    // 깨진 퍼센트 인코딩도 원래 점검 경로를 표시한다.
  }
  return path.replace(/[\r\n]/g, " ");
}

export function formatIssue({ target, message }) {
  if (!target) return escapeHtml(message);
  return `${escapeHtml(displayTarget(target))} · ${escapeHtml(message)}`;
}

export function siteSummary(health) {
  const site = health?.summary;
  if (!site) return health ? "사이트 점검 실패" : "사이트 점검 생략";
  return `사이트 ${site.passed}/${site.total} · 지연 ${site.warnings}건 · 평균 ${site.avgLatencyMs}ms`;
}

export function weeklyStatus({ ga4, health, security, pruneFailed }) {
  const issues = [...(health?.issues ?? []), ...(security?.alerts ?? [])];
  const critical = issues.filter(issue => issue.severity === "critical");
  if (health?.summary?.failed && !health.issues?.some(issue => issue.severity === "critical")) {
    critical.unshift({ message: `사이트 점검 ${health.summary.failed}건 실패` });
  }
  if (critical.length) return { critical, level: "긴급", icon: "🚨", tone: "critical" };
  if (issues.length || health?.summary?.warnings || ga4?.failed || pruneFailed || security?.migrationReady === false) {
    return { critical, level: "주의", icon: "⚠️", tone: "caution" };
  }
  return { critical, level: "정상", icon: "📰", tone: "healthy" };
}

export async function deliverReport({ health, security, failed, text, sendAttachment, notify, options }, { env, fetchImpl, log }) {
  let delivery = "생략";
  if (options.dryRun) {
    delivery = "모의 실행";
    if (!env.CI && !env.GITHUB_ACTIONS) log("[dry-run] 예시 미리보기\n" + text);
  } else if (notify && !options.skipTelegram) {
    const config = { botToken: env.TELEGRAM_BOT_TOKEN?.trim(), chatId: env.TELEGRAM_CHAT_ID?.trim(), fetchImpl };
    try {
      await sendTelegramMessage({ ...config, text });
      delivery = "발송 완료";
      if (sendAttachment) {
        const attached = await sendAttachment(config);
        delivery = attached ? "요약·첨부 발송 완료" : "요약 발송 완료 · 첨부 실패";
        if (!attached) failed = true;
      }
    } catch {
      failed = true;
      delivery = "발송 실패";
    }
  }
  // 공개 로그는 수치와 고정 문구만 사용한다. 오류 원문이나 본문을 출력하지 않는다.
  const audit = security ? `보안 경보 ${security.alerts.length}건` : "보안 점검 생략";
  log(`${siteSummary(health)} · ${audit} · 텔레그램 ${delivery}${failed ? " · 실행 오류" : ""}`);
  return failed ? 1 : 0;
}
