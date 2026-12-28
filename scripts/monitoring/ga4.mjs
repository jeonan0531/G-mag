import { createPrivateKey, createSign } from "node:crypto";

const tokenUrl = "https://oauth2.googleapis.com/token";
const analyticsScope = "https://www.googleapis.com/auth/analytics.readonly";

export function parseServiceAccount(raw) {
  try {
    const text = raw.trim();
    const account = JSON.parse(text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8"));
    const clientEmail = account.client_email.trim();
    const privateKey = account.private_key.replaceAll("\\n", "\n");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail) ||
        createPrivateKey(privateKey).asymmetricKeyType !== "rsa") {
      throw new Error();
    }
    return { ...account, client_email: clientEmail, private_key: privateKey };
  } catch {
    // JSON 파서의 원문 발췌 및 OpenSSL 오류는 외부에 전달하지 않는다.
    throw new Error("GA4 서비스 계정 JSON, 이메일 또는 RSA 개인 키를 확인하세요.");
  }
}

export function createGoogleJwt({
  clientEmail, privateKey, scope = analyticsScope, tokenUri = tokenUrl,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT" });
  const payload = encode({
    iss: clientEmail, scope, aud: tokenUri, iat: nowSeconds, exp: nowSeconds + 3600,
  });
  const input = `${header}.${payload}`;
  try {
    const signature = createSign("RSA-SHA256").update(input).sign(privateKey, "base64url");
    return `${input}.${signature}`;
  } catch {
    throw new Error("Google JWT 서명에 실패했습니다. 개인 키를 확인하세요.");
  }
}

async function postGoogle(url, headers, body, label, timeoutMs, fetchImpl) {
  let status;
  try {
    const response = await fetchImpl(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs), headers, body,
    });
    status = response.status;
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!data || data.error) throw new Error();
    return data;
  } catch {
    const http = Number.isInteger(status) ? ` (HTTP ${status})` : "";
    throw new Error(`${label} 요청 실패${http}`);
  }
}

export async function fetchGoogleAccessToken({
  serviceAccount, scope = analyticsScope, timeoutMs = 15000, fetchImpl = fetch,
}) {
  // 계정 파일의 임의 URL로 서명된 JWT를 전송하지 않는다.
  const assertion = createGoogleJwt({
    clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key, scope,
  });
  const data = await postGoogle(tokenUrl, { "Content-Type": "application/x-www-form-urlencoded" },
    new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    "Google OAuth", timeoutMs, fetchImpl);
  if (typeof data.access_token !== "string" || !data.access_token.trim()) {
    throw new Error("Google OAuth 응답에 액세스 토큰이 없습니다.");
  }
  return data.access_token;
}

const dailyMetrics = ["activeUsers", "sessions", "screenPageViews"];
const overviewMetrics = [...dailyMetrics, "averageSessionDuration", "engagementRate"];
const eventNames = ["category_select", "related_article_click", "page_view"];

function buildRequests(startDate, endDate, compareStartDate, compareEndDate) {
  const range = { startDate, endDate };
  const periods = [{ ...range, name: "current" }];
  if (compareStartDate) {
    periods.push({ startDate: compareStartDate, endDate: compareEndDate, name: "previous" });
  }
  const named = (name) => ({ name });
  const report = (dimensions, metrics, options) => ({
    dateRanges: [range], dimensions: dimensions.map(named), metrics: metrics.map(named), ...options,
  });
  const descending = (metricName) => [{ metric: { metricName }, desc: true }];
  return [
    report([], overviewMetrics, { dateRanges: periods }),
    report(["date"], dailyMetrics, { orderBys: [{ dimension: { dimensionName: "date" } }] }),
    report(["pagePath", "pageTitle"], ["screenPageViews", "activeUsers"], {
      orderBys: descending("screenPageViews"), limit: "10000",
    }),
    report(["sessionDefaultChannelGroup", "sessionSource"], ["sessions", "activeUsers"], {
      orderBys: descending("sessions"), limit: "10",
    }),
    report(["eventName"], ["eventCount"], {
      dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: eventNames } } },
    }),
  ];
}

function metric(row, index) {
  if (!row) return 0;
  const value = Number(row.metricValues[index].value);
  if (!Number.isFinite(value)) throw new Error();
  return value;
}

function values(row, names) {
  return Object.fromEntries(names.map((name, i) => [name, metric(row, i)]));
}

function parseOverview(rows, compare) {
  const periods = new Map();
  for (const row of rows) {
    const name = compare ? row.dimensionValues[0].value : "current";
    if (!["current", "previous"].includes(name) || periods.has(name)) throw new Error();
    periods.set(name, row);
  }
  const current = values(periods.get("current"), overviewMetrics);
  if (!compare) return { current, previous: null, delta: null };
  const previous = values(periods.get("previous"), overviewMetrics);
  // 증감률 단위는 %. 기준값이 0이면 증감률을 정의할 수 없다.
  const delta = {};
  for (const key of overviewMetrics) {
    delta[key] = previous[key] ? (current[key] - previous[key]) * 100 / previous[key] : null;
  }
  return { current, previous, delta };
}

function normalizePath(path) {
  try {
    path = decodeURIComponent(path);
  } catch {
    // 잘못된 퍼센트 인코딩은 원문 경로로 집계한다.
  }
  return path.replace(/\/+$/, "") || "/";
}

function rankPages(rows) {
  const pages = new Map();
  for (const row of rows) {
    const [pathValue, title] = row.dimensionValues;
    const path = normalizePath(pathValue.value);
    // 조회수 내림차순이므로 첫 제목을 유지한다. 사용자 수는 각 행의 합계다.
    const page = pages.get(path) ?? { path, title: title.value, views: 0, users: 0 };
    page.views += metric(row, 0);
    page.users += metric(row, 1);
    pages.set(path, page);
  }
  const ranked = [...pages.values()].sort((a, b) => b.views - a.views);
  return {
    topArticles: ranked.filter(({ path }) => path.startsWith("/post/")).slice(0, 10),
    topPages: ranked.slice(0, 10),
  };
}

function parseDaily(rows, startDate, endDate) {
  const daily = rows.map(row => ({ date: row.dimensionValues[0].value, ...values(row, dailyMetrics) }));
  const absolute = /^\d{4}-\d{2}-\d{2}$/;
  if (!absolute.test(startDate) || !absolute.test(endDate)) return daily;

  // 날짜만 있는 ISO 문자열은 UTC 자정으로 계산해 실행 환경의 시간대 영향을 피한다.
  const first = Date.parse(startDate);
  const last = Date.parse(endDate);
  if (!Number.isFinite(first) || !Number.isFinite(last) || first > last) throw new Error();
  const byDate = new Map(daily.map(row => [row.date, row]));
  const result = [];
  for (let time = first; time <= last; time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
    result.push(byDate.get(date) ?? { date, activeUsers: 0, sessions: 0, screenPageViews: 0 });
  }
  return result;
}

function parseReports([overview, daily, pages, channels, eventRows], compare, startDate, endDate) {
  const events = Object.fromEntries(eventNames.map((name) => [name, 0]));
  for (const row of eventRows) {
    const name = row.dimensionValues[0].value;
    if (eventNames.includes(name)) events[name] = metric(row, 0);
  }
  return {
    overview: parseOverview(overview, compare),
    daily: parseDaily(daily, startDate, endDate),
    ...rankPages(pages),
    channels: channels.map((row) => ({
      channel: row.dimensionValues[0].value, source: row.dimensionValues[1].value,
      sessions: metric(row, 0), users: metric(row, 1),
    })),
    events,
  };
}

export async function fetchGa4Report({
  propertyId, serviceAccountJson, startDate, endDate, compareStartDate, compareEndDate,
  timeoutMs = 15000, fetchImpl = fetch,
}) {
  if (!/^[1-9]\d*$/.test(propertyId)) throw new Error("GA4_PROPERTY_ID에 숫자 ID를 설정하세요.");
  if (!startDate || !endDate || Boolean(compareStartDate) !== Boolean(compareEndDate)) {
    throw new Error("GA4 조회 기간의 시작일과 종료일을 모두 지정하세요.");
  }
  const serviceAccount = parseServiceAccount(serviceAccountJson);
  const token = await fetchGoogleAccessToken({ serviceAccount, timeoutMs, fetchImpl });
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:batchRunReports`;
  async function batch(requests) {
    const data = await postGoogle(url, {
      Authorization: `Bearer ${token}`, "Content-Type": "application/json",
    }, JSON.stringify({ requests }), "GA4", timeoutMs, fetchImpl);
    if (!Array.isArray(data.reports) || data.reports.length !== requests.length ||
        data.reports.some((report) => !report || typeof report !== "object" || Array.isArray(report) ||
          report.error || !Array.isArray(report.rows ?? []))) {
      throw new Error("GA4 응답 형식이 올바르지 않습니다.");
    }
    return data.reports;
  }

  const requests = buildRequests(startDate, endDate, compareStartDate, compareEndDate);
  const reports = await batch(requests);
  const rows = reports.map((report) => report.rows ?? []);
  // 전체 페이지를 받은 뒤 병합해야 전체 순위 밖의 기사도 집계된다.
  const pages = rows[2];
  while (pages.length < reports[2].rowCount) {
    const [next] = await batch([{ ...requests[2], offset: String(pages.length) }]);
    if (!next.rows?.length) throw new Error("GA4 페이지 목록이 불완전합니다.");
    pages.push(...next.rows);
  }
  try {
    return parseReports(rows, Boolean(compareStartDate), startDate, endDate);
  } catch {
    throw new Error("GA4 지표 또는 측정기준을 읽을 수 없습니다.");
  }
}
