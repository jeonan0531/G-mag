import { stripSiteTitleSuffix } from "./advisor.mjs";
import { channelTotals, formatIssue, kstDate, reportPeriod, weeklyStatus } from "./reportRuntime.mjs";
import { escapeHtml as html } from "./telegram.mjs";

const number = value => Number.isFinite(value) ? value.toLocaleString("ko-KR") : "—";
const count = value => Number.isFinite(value) ? Math.max(0, value) : 0;
const percent = (part, total) => total > 0 ? Math.min(100, Math.round(count(part) / total * 100)) : 0;
const empty = message => `<p class="empty">${html(message)}</p>`;

function badge(value) {
  if (!Number.isFinite(value)) return '<span class="tag">비교 불가</span>';
  const delta = Number(value.toFixed(1));
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "";
  return `<span class="tag ${direction}">${delta > 0 ? "+" : ""}${delta}%</span>`;
}

function meter(value) {
  return `<span class="track"><span style="width:${value}%"></span></span>`;
}

function kpis(ga4, days) {
  const { current = {}, delta } = ga4?.overview ?? {};
  const comparison = days === 7 ? "전주 대비" : `직전 ${number(days)}일 대비`;
  const cards = [["activeUsers", "활성 사용자", "명"], ["sessions", "세션", "회"], ["screenPageViews", "조회수", "회"]]
    .map(([key, label, unit]) => `<section class="card kpi">
      <h3>${label}</h3><strong>${number(current[key])}<small>${unit}</small></strong>
      <div class="compare">${badge(delta?.[key])} <span>${comparison}</span></div>
    </section>`);
  const seconds = Math.round(current.averageSessionDuration);
  const duration = Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "—";
  const engagement = Number.isFinite(current.engagementRate) ? `${Number((current.engagementRate * 100).toFixed(1))}%` : "—";
  cards.push(`<section class="card kpi"><h3>평균 세션 시간</h3><strong>${duration}<small>분:초</small></strong>
    <div class="compare">참여율 <b>${engagement}</b></div></section>`);
  return cards.join("");
}

function trend(rows = []) {
  if (!rows.length) return empty("일별 데이터가 없습니다.");
  const top = Math.max(1, ...rows.flatMap(row => [count(row.screenPageViews), count(row.activeUsers)]));
  const step = Math.max(1, Math.ceil(top / 4));
  const leftPad = Math.max(0, number(step * 4).length * 15 - 40);
  const slot = 600 / rows.length;
  const width = Math.min(44, slot * 0.57);
  const x = i => 52 + slot * (i + 0.5);
  const y = value => 184 - count(value) / (step * 4) * 156;
  const grid = Array.from({ length: 5 }, (_, i) => `<path d="M52 ${y(step * i)}h600" stroke="#dfe8ea" stroke-dasharray="4 4"/>
    <text x="41" y="${y(step * i) + 5}" text-anchor="end">${number(step * i)}</text>`);
  const bars = rows.map((row, i) => {
    const label = String(row.date ?? "").replace(/^(\d{4})-?(\d{2})-?(\d{2})$/, "$2/$3");
    const pos = y(row.screenPageViews);
    const showDate = i % Math.ceil(rows.length / 7) === 0;
    return `<g><title>${html(label)} · 조회수 ${number(row.screenPageViews)} · 활성 사용자 ${number(row.activeUsers)}</title>
      <rect x="${x(i) - width / 2}" y="${pos}" width="${width}" height="${184 - pos}" rx="3" fill="#a9dfe6"/>
      ${showDate ? `<text x="${x(i)}" y="211" text-anchor="middle">${html(label)}</text>` : ""}</g>`;
  });
  const users = rows.every(row => Number.isFinite(row.activeUsers));
  const points = rows.map((row, i) => `${x(i)},${y(row.activeUsers)}`).join(" ");
  const dots = rows.length <= 31 ? rows.map((row, i) =>
    `<circle cx="${x(i)}" cy="${y(row.activeUsers)}" r="4.5" fill="#0085a1" stroke="white" stroke-width="2"/>`).join("") : "";
  return `<div class="legend"><span>조회수</span>${users ? "<span>활성 사용자</span>" : ""}</div>
    <svg viewBox="${-leftPad} 0 ${688 + leftPad} 224" role="img" aria-label="일별 조회수 막대와 활성 사용자 추이">
    ${grid.join("")}${bars.join("")}
    ${users ? `<polyline fill="none" points="${points}" stroke="#0085a1" stroke-width="3.5" stroke-linejoin="round"/>${dots}` : ""}
    </svg>`;
}

function articles(ga4) {
  const top = ga4?.topArticles?.slice(0, 10) ?? [];
  if (!top.length) return empty("집계된 기사가 없습니다.");
  const total = count(ga4.overview?.current?.screenPageViews);
  return `<table><thead><tr><th>순위</th><th>기사 제목</th><th>조회수</th><th>전체 비중</th></tr></thead>
    <tbody>${top.map((item, i) => {
      const share = percent(item.views, total);
      return `<tr><td>${String(i + 1).padStart(2, "0")}</td>
        <td>${html(stripSiteTitleSuffix(item.title) || "제목 없음")}</td><td>${number(item.views)}</td>
        <td>${total ? `${share}%${meter(share)}` : "—"}</td></tr>`;
    }).join("")}</tbody></table>`;
}

function channels(ga4) {
  const top = channelTotals(ga4);
  if (!top.length) return empty("집계된 유입 채널이 없습니다.");
  return top.map(([channel, sessions]) =>
    `<div class="channel"><div class="pair"><b>${html(channel)}</b><span>${number(sessions)}세션</span></div>
    ${meter(percent(sessions, top[0][1]))}</div>`).join("");
}

function issueList(items = []) {
  if (!items.length) return "";
  return `<ul>${items.map(item => `<li class="${item.severity === "critical" ? "risk" : "warn"}">${formatIssue(item)}</li>`).join("")}</ul>`;
}

function coverage(label, rows) {
  if (!rows?.length) return `<div class="pair">${label}<span>표본 없음</span></div>`;
  const passed = rows.filter(row => row.ok).length;
  return `<div class="pair">${label}<b>${passed}/${rows.length} · ${percent(passed, rows.length)}%</b></div>`;
}

function operations(health, security, pruneFailed) {
  const site = health?.summary;
  const counts = security?.summary?.audit_counts;
  const auth = security?.summary?.auth_events;
  const audit = security?.npmAudit?.summary || "의존성 점검 생략";
  const badges = audit.split(" · ").map(item => /^(Critical|High|Moderate) \d+건$/.test(item)
    ? `<span class="tag">${html(item)}</span>` : html(item));
  return `<section class="card"><h2>사이트 상태</h2>
    ${site ? `<p class="figure">${number(site.passed)} / ${number(site.total)} <small>통과</small></p>
      ${coverage("페이지", health.results)}${coverage("표지 이미지", health.imageResults)}
      <div class="pair">평균 응답시간<b>${number(site.avgLatencyMs)} ms</b></div>`
      : empty(health ? "사이트 점검 실패" : "사이트 점검 생략")}
    ${issueList(health?.issues)}</section>
    <section class="card"><h2>보안 감사</h2>
    ${counts ? `<p class="figure">${number(counts.total)} <small>감사 기록</small></p>
      <div class="pair">로그인 성공<b>${auth?.source_available ? number(auth.login_success) : "집계 불가"}</b></div>
      <div class="pair">주의 / 심각<b>${number(counts.by_severity?.warn)} / ${number(counts.by_severity?.critical)}</b></div>`
      : empty(security ? "감사 집계 불가" : "보안 점검 생략")}
    <p class="note">Auth 감사 로그 · 비밀번호 로그인 실패 집계 미지원</p>
    ${issueList(security?.alerts)}
    ${pruneFailed ? '<p class="warn">감사 로그 보관 정리 실패</p>' : ""}</section>
    <section class="card dependencies"><h2>npm audit <small>참고</small></h2>
      <p>${badges.join(" ")}</p>
      <p class="note">빌드 도구를 포함한 잠금 파일 기준입니다. 일간 침입 경보와 별도로 검토하세요.</p></section>`;
}

function notes(insights) {
  const source = insights?.source === "gemini" ? "Gemini" : insights?.fallback ? "규칙 기반 · AI 대체" : "규칙 기반";
  const columns = [["urgent", "급히 볼 것"], ["highlights", "주요 변화"], ["improvements", "개선 제안"]];
  return `<section class="card insights"><div class="pair"><h2>편집국 노트</h2><span class="tag">${source}</span></div>
    <div class="three">${columns.map(([field, title]) => {
      const items = insights?.[field] ?? [];
      return `<div><h3>${title}</h3>${items.length
        ? `<ul>${items.map(item => `<li>${html(item)}</li>`).join("")}</ul>`
        : empty(field === "urgent" ? "긴급 제안이 없습니다." : "등록된 항목이 없습니다.")}</div>`;
    }).join("")}</div></section>`;
}

const styles = `
*{box-sizing:border-box}
:root{--ink:#112f39;--teal:#0085a1;--muted:#516c75;--border:#d9e4e6;--gap:20px}
body{margin:0;background:#f2f6f6;color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums;word-break:break-word;overflow-wrap:anywhere}
main{max-width:1216px;margin:auto;padding:30px 36px 48px}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(31px,4vw,46px);line-height:1.2;letter-spacing:-.06em}
h2{font-size:20px;letter-spacing:-.045em}
h3{font-size:15px;color:var(--muted);letter-spacing:-.02em}
small,.note,.empty,footer,time{font-size:13px;color:var(--muted);font-weight:400}
small{margin-left:4px}
.note,.empty{margin-top:12px}
.pair,.mast,.heading,.compare,.legend{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.mast{border-bottom:2px solid var(--ink);padding-bottom:14px}
.brand{font:italic bold 36px/1 Georgia,serif;letter-spacing:-2px;color:var(--teal)}
.brand span{display:inline-block;font:700 11px/1.2 Arial,sans-serif;letter-spacing:2px;margin-left:16px;color:var(--ink)}
.heading{padding:28px 0 26px}
.period{padding:6px 12px;background:#e2ebee;color:#315562;font-weight:600;font-size:14px;border-radius:6px;margin-right:auto;margin-left:12px}
.tag,.state{display:inline-flex;align-items:center;border-radius:30px;font-weight:700;font-size:13px;padding:3px 10px;background:#edf1f2;color:var(--muted)}
.state{padding:6px 14px;border:1px solid currentColor}
.state:before{content:"";height:7px;width:7px;border-radius:50%;background:currentColor;margin-right:7px}
.up,.healthy{color:#006b60;background:#def4ee}
.down,.critical{color:#ac3c30;background:#ffece8}
.caution{background:#fff3db;color:#8c5903}
.kpis,.two,.three{display:grid;gap:var(--gap);margin-bottom:var(--gap)}
.kpis{grid-template-columns:repeat(4,minmax(0,1fr))}
.two{grid-template-columns:minmax(0,1.85fr) minmax(0,1fr)}
.three{grid-template-columns:repeat(3,minmax(0,1fr))}
.card{min-width:0;background:white;border:1px solid var(--border);border-radius:14px;padding:23px 25px;box-shadow:0 3px 7px #1a465003}
.kpi{border-top:3px solid var(--teal);padding-top:18px}
.kpi strong,.figure{display:block;font-size:36px;line-height:1.25;letter-spacing:-1.5px;margin:10px 0 12px}
.figure{font-size:29px;font-weight:700}
strong small,.figure small{font-size:14px;letter-spacing:0}
.compare{justify-content:flex-start;color:var(--muted);font-size:13px;min-height:26px}
.compare b{color:var(--teal);font-size:16px}
.legend{justify-content:flex-end;color:var(--muted);font-size:13px;gap:17px;margin:-25px 0 17px}
.legend span:before{content:"";display:inline-block;background:#a9dfe6;width:10px;height:10px;margin-right:6px;border-radius:2px}
.legend span+span:before{background:var(--teal);border-radius:50%}
svg{display:block;width:100%;height:auto}
svg text{fill:#516c75;font-size:16px}
.track{height:7px;display:block;background:#edf3f4;border-radius:7px;margin-top:7px}
.track span{display:block;height:100%;border-radius:inherit;background:var(--teal)}
.channel{margin-top:16px}
.channel .pair{font-size:14px}
.channel span{color:var(--muted)}
table{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:13px;text-align:left}
th,td{border-bottom:1px solid #e8eef0;padding:11px 0}
td:nth-child(2),li,.note{word-break:keep-all;text-wrap:pretty}
td:nth-child(2){text-wrap:balance}
th{font-size:12px;color:var(--muted);font-weight:500}
th:first-child{width:10%}
td:first-child{font-weight:700;color:var(--teal)}
th:nth-child(3){width:max(15%,6em)}
th:last-child{width:24%}
th:nth-child(n+3),td:nth-child(n+3){text-align:right}
td:nth-child(3){font-weight:700;white-space:nowrap}
td:last-child{font-size:12px;padding-left:20px;color:var(--muted)}
tr:last-child td{border:0}
td .track{height:5px;margin-top:2px}
.events{display:flex;flex-direction:column;gap:14px}
.event{flex:1;border-radius:10px;background:#e6f5f7;padding:20px;color:#00677c;font-weight:600}
.event:last-child{background:#f6f2eb;color:#795435}
.event strong{display:block;font-size:34px}
.card>.pair:not(:first-child){padding:6px 0;border-top:1px solid #e8eef0;font-size:14px}
.dependencies{background:#f9fbfb}
.dependencies p:first-of-type{margin-top:18px;display:flex;flex-wrap:wrap;gap:7px}
.dependencies .tag{white-space:nowrap;color:var(--ink);background:#e2ebee}
ul{margin:10px 0 0;padding-left:18px}
li+li{margin-top:7px}
.risk{color:#aa332b}
.warn{color:#885607}
.insights{background:#103540;color:white;border:0;padding:26px 28px}
.insights .three{margin:18px 0 0;border-top:1px solid #42707b;padding-top:20px;gap:30px}
.insights h3{color:#83d8e6}
.insights .tag{background:#24515d;color:#e9fcff}
.insights .empty{color:#c3d6dc}
footer{margin-top:18px;text-align:right;letter-spacing:1px}
@media(min-width:941px) and (max-width:1100px){
  svg text{font-size:19px}
}
@media(max-width:940px){
  .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  .two,.three{grid-template-columns:minmax(0,1fr)}
  .events{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .events h2{grid-column:1/-1}
}
@media(max-width:600px){
  :root{--gap:12px}
  main{padding:18px 14px 24px}
  .mast{gap:10px}
  .brand{font-size:30px}
  .brand span{font-size:9px;margin-left:9px}
  time{font-size:11px}
  .heading{padding:20px 0 16px}
  .period{order:3;margin:4px 0 0;font-size:13px}
  .card{padding:17px 15px;border-radius:11px}
  .kpi{padding:14px}
  .kpi strong,.event strong{font-size:27px}
  .compare,.compare .tag{font-size:11px;gap:4px}
  .tag{padding:3px 7px}
  .legend{margin:6px 0 10px;font-size:12px;justify-content:flex-start}
  svg text{font-size:25px}
  .event{padding:14px}
  th{font-size:11px}
  td{font-size:13px}
  td:last-child{padding-left:10px}
  .insights .three{gap:20px}
}
@media print{.card{break-inside:avoid}body{print-color-adjust:exact}main{padding:0}}
`;

export function buildWeeklyHtmlReport({
  ga4, health, security, insights, days = 7, generatedAt = new Date(), periodLabel, pruneFailed = false,
}) {
  const time = new Date(generatedAt).toLocaleTimeString("sv-SE", {
    timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit",
  });
  const { level, tone } = weeklyStatus({ ga4, health, security, pruneFailed });
  const partial = tone === "healthy" && (!ga4?.overview || !health?.summary || !security?.summary);
  const period = periodLabel || reportPeriod(generatedAt, days);
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>G-mag 주간 리포트 · ${html(period)}</title>
<style>${styles}</style>
</head>
<body><main>
<header>
  <div class="mast"><div class="brand">G-mag<span>GERMAN MAGAZINE</span></div>
  <time>${html(kstDate(generatedAt))} ${html(time)} KST 생성</time></div>
  <div class="heading"><h1>주간 리포트</h1><span class="period">${html(period)}</span>
    <span class="state ${partial ? "caution" : tone}">${partial ? "일부 집계" : level}</span></div>
</header>
${ga4?.overview ? "" : empty(ga4?.failed ? "GA4 조회 실패" : "GA4 조회 생략")}
<div class="kpis">${kpis(ga4, days)}</div>
<div class="two">
  <section class="card"><h2>일별 추이</h2>${trend(ga4?.daily)}</section>
  <section class="card"><h2>유입 채널</h2>${channels(ga4)}<p class="note">상위 유입 소스 10개 기준</p></section>
  <section class="card"><h2>인기 기사</h2>${articles(ga4)}</section>
  <section class="card events"><h2>독자 탐색</h2>
    <div class="event">분야 선택<strong>${number(ga4?.events?.category_select)}<small>회</small></strong></div>
    <div class="event">이어서 읽기<strong>${number(ga4?.events?.related_article_click)}<small>회</small></strong></div>
  </section>
</div>
<div class="three">${operations(health, security, pruneFailed)}</div>
${notes(insights)}
<footer>G-mag · WEEKLY REPORT</footer>
</main></body></html>`;
}
