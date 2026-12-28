import { change, isEntryPoint, loadAccount, reportDates } from "./reportRuntime.mjs";
import { parseArgs } from "node:util";
import { fetchGa4Report, parseServiceAccount } from "./ga4.mjs";
import { DEFAULT_BASE_URL, DEFAULT_PUBLIC_PATHS, runSiteHealthCheck, siteOrigin } from "./healthCheck.mjs";
import { escapeHtml, sendTelegramMessage, validateTelegramConfig } from "./telegram.mjs";

const help = `G-mag 운영 스모크 테스트 (Node.js 22 이상)
  node --env-file=.env.scripts.local scripts/monitoring/smoke-test.mjs [옵션]

  --dry-run        외부 요청 없이 설정을 점검하고 예시 알림을 표시합니다.
  --skip-health    사이트 점검을 생략합니다.
  --skip-ga4       GA4 조회를 생략합니다.
  --skip-telegram  텔레그램 전송을 생략합니다.
  --days <일수>    어제까지의 조회 일수입니다. 기본 7일, 직전 동기간과 비교합니다.
  --help, -h       사용법을 표시합니다.

환경변수는 저장소 루트의 .env.scripts.example을 참고하세요.`;

export function parseSmokeArgs(args) {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        "dry-run": { type: "boolean" },
        "skip-health": { type: "boolean" },
        "skip-ga4": { type: "boolean" },
        "skip-telegram": { type: "boolean" },
        days: { type: "string", default: "7" },
        help: { type: "boolean", short: "h" },
      },
    }));
  } catch {
    throw new Error("옵션 또는 값이 올바르지 않습니다. --help를 확인하세요.");
  }
  const days = Number(values.days);
  if (!/^[1-9]\d*$/.test(values.days) || !Number.isSafeInteger(days * 2)) {
    throw new Error("--days에 양의 정수를 입력하세요.");
  }
  return {
    help: Boolean(values.help), days, dryRun: Boolean(values["dry-run"]),
    skipHealth: Boolean(values["skip-health"]), skipGa4: Boolean(values["skip-ga4"]),
    skipTelegram: Boolean(values["skip-telegram"]),
  };
}

export function buildSmokeMessage({ health, ga4, days }) {
  const lines = ["<b>G-mag 운영 점검</b>"];
  if (health?.summary) {
    const { passed, total, failed, warnings, avgLatencyMs } = health.summary;
    lines.push("", `<b>사이트 · ${health.ok ? (warnings ? "경고" : "정상") : "실패"}</b>`,
      `통과 ${passed}/${total} · 실패 ${failed} · 경고 ${warnings} · 평균 ${avgLatencyMs}ms`);
    for (const issue of health.issues ?? []) {
      const label = issue.severity === "critical" ? "실패" : "경고";
      lines.push(`• ${label} ${escapeHtml(issue.target)} — ${escapeHtml(issue.message)}`);
    }
  } else {
    lines.push("", health ? "사이트 점검 실패" : "사이트 점검 생략");
  }

  if (ga4?.overview) {
    const { current, delta } = ga4.overview;
    const { activeUsers, sessions, screenPageViews, averageSessionDuration, engagementRate } = current;
    lines.push("", `<b>GA4 · 어제까지 ${days}일</b>`,
      `활성 사용자 ${activeUsers}명${change(delta?.activeUsers)}`,
      `세션 ${sessions}회${change(delta?.sessions)}`,
      `조회수 ${screenPageViews}회${change(delta?.screenPageViews)}`,
      `평균 세션 ${Math.round(averageSessionDuration)}초 · 참여율 ${Math.round(engagementRate * 100)}%`);
    if (delta) lines.push(`(직전 ${days}일 대비)`);
    if (ga4.topArticles?.length) {
      lines.push("", "<b>인기 기사</b>");
      for (const [index, article] of ga4.topArticles.slice(0, 3).entries()) {
        lines.push(`${index + 1}. ${escapeHtml(article.title || article.path)} · ${article.views}회`);
      }
    }
  } else {
    lines.push("", ga4 ? "GA4 조회 실패" : "GA4 조회 생략");
  }
  return lines.join("\n");
}

function preview({ skipHealth, skipGa4, days }) {
  const total = DEFAULT_PUBLIC_PATHS.length;
  const health = skipHealth ? null : {
    ok: true, summary: { passed: total, total, warnings: 0, failed: 0, avgLatencyMs: 150 },
  };
  const ga4 = skipGa4 ? null : {
    overview: {
      current: { activeUsers: 120, sessions: 150, screenPageViews: 300, averageSessionDuration: 65, engagementRate: 0.6 },
      delta: { activeUsers: 20, sessions: 10, screenPageViews: -5 },
    },
    topArticles: [{ title: "테스트 기사 & 인터뷰", views: 41 }],
  };
  return buildSmokeMessage({ health, ga4, days });
}

function failureDetail(error) {
  // 모듈이 정제한 진단만 표시하고 예상 밖의 런타임 오류 원문은 숨긴다.
  const message = error?.message;
  if (typeof message === "string" && /^(SITE_BASE_URL|GA4[ _]|Google (OAuth|JWT)|TELEGRAM_|텔레그램 )/.test(message)) {
    return message;
  }
  return "설정과 네트워크 연결을 확인하세요.";
}

export async function runSmokeTest(args, { env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const options = parseSmokeArgs(args);
  if (options.help) {
    log(help);
    return 0;
  }
  const { dryRun, skipHealth, skipGa4, skipTelegram, days } = options;
  let health;
  let ga4;
  let failed = false;
  if (!skipHealth) {
    try {
      const baseUrl = siteOrigin(env.SITE_BASE_URL?.trim() || DEFAULT_BASE_URL);
      if (dryRun) {
        log("사이트 주소 설정 확인");
      } else {
        health = await runSiteHealthCheck({ baseUrl, fetchImpl });
        failed = !health.ok;
        log(`사이트 점검 통과 ${health.summary.passed}/${health.summary.total} · 경고 ${health.summary.warnings}`);
        for (const issue of health.issues) log(`${issue.target} ${issue.message}`);
      }
    } catch (error) {
      health = { ok: false };
      failed = true;
      log(`사이트 점검 실패. ${failureDetail(error)}`);
    }
  }

  if (!skipGa4) {
    try {
      const propertyId = env.GA4_PROPERTY_ID?.trim() || "563340664";
      if (!/^[1-9]\d*$/.test(propertyId)) throw new Error("GA4_PROPERTY_ID에 숫자 ID를 설정하세요.");
      const serviceAccountJson = await loadAccount(env);
      if (dryRun && serviceAccountJson === null) {
        log("GA4 서비스 계정 미설정. 실제 조회에는 JSON 또는 파일이 필요합니다.");
      } else if (dryRun) {
        parseServiceAccount(serviceAccountJson);
        log("GA4 서비스 계정 설정 확인");
      } else {
        ga4 = await fetchGa4Report({
          propertyId, serviceAccountJson, fetchImpl,
          ...reportDates(days),
        });
        log(`GA4 조회 완료 · ${days}일간 조회수 ${ga4.overview.current.screenPageViews}회`);
      }
    } catch (error) {
      ga4 = { ok: false };
      failed = true;
      log(`GA4 조회 실패. ${failureDetail(error)}`);
    }
  }

  if (dryRun && !env.CI && !env.GITHUB_ACTIONS) log("[dry-run] 텔레그램 미리보기 (예시 데이터)\n" + preview(options));
  if (!skipTelegram) {
    const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
    const chatId = env.TELEGRAM_CHAT_ID?.trim();
    try {
      if (dryRun && !botToken && !chatId) {
        log("텔레그램 미설정. 실제 전송에는 봇 토큰과 채팅 ID가 필요합니다.");
      } else if (dryRun) {
        validateTelegramConfig({ botToken, chatId });
        log("텔레그램 설정 확인");
      } else {
        const text = buildSmokeMessage({ health, ga4, days });
        const result = await sendTelegramMessage({ botToken, chatId, text, fetchImpl });
        log(`텔레그램 전송 완료 · ${result.chunksSent}건`);
      }
    } catch (error) {
      failed = true;
      log(`텔레그램 전송 실패. ${failureDetail(error)}`);
    }
  }
  return failed ? 1 : 0;
}

if (isEntryPoint(import.meta.url)) {
  try {
    process.exitCode = await runSmokeTest(process.argv.slice(2));
  } catch {
    console.error("실패. 옵션과 --days 값을 확인하세요. --help로 사용법을 볼 수 있습니다.");
    process.exitCode = 1;
  }
}
