import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fetchGoogleAccessToken, parseServiceAccount } from "./monitoring/ga4.mjs";
import { isEntryPoint, loadAccount } from "./monitoring/reportRuntime.mjs";

const scope = "https://www.googleapis.com/auth/bigquery.readonly";
const day = 86400000;
const help = `GA4 BigQuery 만료 점검과 일별 백업 (Node.js 22+)
  node --env-file=.env.scripts.local scripts/backup-bigquery-ga4.mjs [옵션]

  --help, -h     사용법
  --dry-run      인증, 네트워크, 파일 쓰기 없이 예시와 백업 계획 표시
  --status       events_* 목록과 14일 이내 만료 요약만 조회
  --out <dir>    일별 JSONL, 스키마, manifest.json 저장 (기본 .backups/bigquery)
  --force        이미 저장된 날짜도 다시 내려받기

옵션 없이 실행하면 기본 경로에 백업합니다. GA4_SERVICE_ACCOUNT_JSON 또는
GA4_SERVICE_ACCOUNT_FILE을 설정하세요. BQ_PROJECT_ID와 BQ_DATASET_ID는 선택 사항입니다.`;

// Only fixed diagnostics and validated dates may reach the console.
class BackupError extends Error {}

function options(args) {
  try {
    const { values } = parseArgs({ args, options: {
      help: { type: "boolean", short: "h" }, "dry-run": { type: "boolean" },
      status: { type: "boolean" }, out: { type: "string" }, force: { type: "boolean" },
    } });
    if (values.status && (values.out !== undefined || values.force)) throw Error();
    if (values.out !== undefined && !values.out.trim()) throw Error();
    return { ...values, out: values.out ?? ".backups/bigquery" };
  } catch {
    throw new BackupError("옵션을 확인하세요. --status와 --out 또는 --force는 함께 사용할 수 없습니다. (--help)");
  }
}

function bigQuery(env, fetchImpl) {
  const project = env.BQ_PROJECT_ID?.trim() || "german-magazine";
  const dataset = env.BQ_DATASET_ID?.trim() || "analytics_563340664";
  if (!/^[a-z0-9-]+$/.test(project) || !/^[A-Za-z0-9_]+$/.test(dataset)) {
    throw new BackupError("BQ_PROJECT_ID와 BQ_DATASET_ID를 확인하세요.");
  }
  const base = `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/datasets/${dataset}/tables`;
  let token;
  let refreshAt = 0;
  async function get(suffix, permission, params = {}) {
    if (Date.now() >= refreshAt) {
      try {
        const serviceAccount = parseServiceAccount(await loadAccount(env));
        token = await fetchGoogleAccessToken({ serviceAccount, scope, fetchImpl });
        refreshAt = Date.now() + 50 * 60 * 1000;
      } catch {
        throw new BackupError("Google OAuth 인증 실패. GA4 서비스 계정 JSON 또는 파일 설정을 확인하세요.");
      }
    }
    const url = new URL(base + suffix);
    url.search = new URLSearchParams(params);
    const response = await fetchImpl(url.href, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const disabled = body?.error?.details?.some(d => d.reason === "SERVICE_DISABLED") ||
        body?.error?.errors?.some(e => e.reason === "accessNotConfigured");
      const hint = disabled ? "BigQuery API 활성화 필요" : `bigquery.tables.${permission} 권한 및 프로젝트·데이터세트 확인`;
      throw new BackupError(`BigQuery HTTP ${response.status} · ${hint}`);
    }
    const data = await response.json();
    if (!data || data.error) throw new BackupError("BigQuery 응답을 확인할 수 없습니다.");
    return data;
  }
  return { project, dataset, get };
}

async function* pages(get, suffix, permission, tokenKey) {
  const seen = new Set();
  let pageToken;
  do {
    const page = await get(suffix, permission, pageToken ? { pageToken } : {});
    pageToken = page[tokenKey];
    if (pageToken && (typeof pageToken !== "string" || seen.has(pageToken))) {
      throw new BackupError("BigQuery 페이지 토큰이 올바르지 않습니다.");
    }
    seen.add(pageToken);
    yield page;
  } while (pageToken);
}

function describeTable({ tableReference, expirationTime, type }) {
  const id = tableReference?.tableId;
  if (!id?.startsWith("events_") || (type && type !== "TABLE")) return null;
  const match = /^events_(intraday_)?(\d{4})(\d{2})(\d{2})$/.exec(id);
  const date = match && `${match[2]}-${match[3]}-${match[4]}`;
  const valid = date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
  const expires = expirationTime == null ? null : Number(expirationTime);
  if (expires !== null && !Number.isFinite(new Date(expires).getTime())) {
    throw new BackupError("BigQuery 만료 시각 형식이 올바르지 않습니다.");
  }
  // Custom suffixes may contain identifiers. Only named GA4 date tables are safe to print.
  return { id: valid ? id : "events_[기타]", date: valid ? date : null, daily: Boolean(valid && !match[1]), expires };
}

async function listTables(get) {
  const tables = [];
  for await (const page of pages(get, "", "list", "nextPageToken")) {
    tables.push(...(page.tables ?? []));
  }
  return tables;
}

function report(tables, now, log) {
  const dates = tables.map(t => t.date).filter(Boolean).sort();
  const upcoming = tables.map(t => t.expires).filter(ms => ms !== null && ms >= now).sort((a, b) => a - b);
  const deadline = now + 14 * day;
  const soon = upcoming.filter(ms => ms <= deadline);
  for (const { id, expires } of tables) {
    const expiration = expires == null ? "없음" : new Date(expires).toISOString();
    const warning = expires == null || expires > deadline ? "" : expires < now ? " [만료 경과]" : " [만료 임박]";
    log(`${id} · 만료 ${expiration}${warning}`);
  }
  log(`총 ${tables.length}개 · 가장 오래된 날짜 ${dates[0] ?? "-"} · 최신 날짜 ${dates.at(-1) ?? "-"}`);
  log(`만료 임박 14일 이내 ${soon.length}개 · 가장 빠른 만료 ${upcoming.length ? new Date(upcoming[0]).toISOString() : "없음"}`);
}

// BigQuery encodes records as ordered f/v cells, including nested REPEATED records.
// Keep scalar values as delivered so INT64 and NUMERIC strings retain precision.
function decodeRow(fields, row) {
  if (!Array.isArray(row?.f) || row.f.length !== fields.length) throw new BackupError("스키마와 행의 열 수가 다릅니다.");
  return Object.fromEntries(fields.map((field, index) => {
    const decode = cell => {
      if (!cell || !("v" in cell)) throw new BackupError("행 데이터 형식이 올바르지 않습니다.");
      return cell.v != null && field.fields ? decodeRow(field.fields, cell.v) : cell.v;
    };
    const cell = row.f[index];
    return [field.name, field.mode === "REPEATED" ? cell.v.map(decode) : decode(cell)];
  }));
}

async function writeAtomic(path, write) {
  const temp = `${path}.${randomUUID()}.part`;
  const handle = await open(temp, "wx", 0o600);
  try {
    try {
      await write(handle);
    } finally {
      await handle.close();
    }
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

function writeJson(path, data) {
  return writeAtomic(path, handle => handle.writeFile(JSON.stringify(data, null, 2) + "\n"));
}

async function backupTable(get, { id, expires }, out, force) {
  const file = id + ".jsonl";
  const schemaFile = id + ".schema.json";
  const path = join(out, file);
  const entry = { tableId: id, file, schemaFile, expirationTime: expires };
  if (!force) {
    try {
      const existing = await stat(path);
      if (!existing.isFile()) throw new BackupError("백업 대상 경로가 일반 파일이 아닙니다.");
      return { ...entry, status: "skipped" };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const { schema, numRows } = await get("/" + id, "get");
  if (!Array.isArray(schema?.fields)) throw new BackupError("BigQuery 테이블 스키마가 없습니다.");
  let rows = 0;
  await writeAtomic(path, async handle => {
    let expected = numRows;
    for await (const page of pages(get, "/" + id + "/data", "getData", "pageToken")) {
      expected ??= page.totalRows;
      if (page.totalRows != null && String(expected) !== String(page.totalRows)) {
        throw new BackupError("백업 도중 테이블 행 수가 바뀌었습니다. 다시 실행하세요.");
      }
      const lines = (page.rows ?? []).map(row => JSON.stringify(decodeRow(schema.fields, row)));
      if (lines.length) await handle.writeFile(lines.join("\n") + "\n");
      rows += lines.length;
    }
    if (String(rows) !== String(expected)) throw new BackupError("백업 행 수가 원본과 일치하지 않습니다.");
    await writeJson(join(out, schemaFile), schema);
  });
  return { ...entry, status: "saved", rows };
}

export async function runBackup(args, { env = process.env, log = console.log, fetchImpl = fetch, now = Date.now() } = {}) {
  try {
    const opts = options(args);
    if (opts.help) { log(help); return 0; }
    const dry = opts["dry-run"];
    const { get, project, dataset } = bigQuery(env, fetchImpl);
    if (dry) log("[dry-run] 예시 데이터 · 네트워크 요청과 파일 쓰기 없음");
    const raw = dry ? [55, 30].map(age => ({
      tableReference: { tableId: "events_" + new Date(now - age * day).toISOString().slice(0, 10).replaceAll("-", "") },
      expirationTime: now + (60 - age) * day,
    })) : await listTables(get);
    const tables = raw.map(describeTable).filter(Boolean).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    report(tables, now, log);
    const daily = tables.filter(t => t.daily);
    if (dry) log(`백업 계획 · 일별 JSONL과 스키마 ${daily.length}쌍, manifest.json · 기존 파일 ${opts.force ? "교체" : "건너뜀"}`);
    if (dry || opts.status) return 0;

    await mkdir(opts.out, { recursive: true, mode: 0o700 });
    const entries = [];
    for (const table of daily) {
      const entry = await backupTable(get, table, opts.out, opts.force);
      entries.push(entry);
      log(`${table.id} · ${entry.status === "saved" ? entry.rows + "행 저장" : "기존 파일 건너뜀"}`);
    }
    await writeJson(join(opts.out, "manifest.json"), {
      project, dataset, generatedAt: new Date(now).toISOString(), tables: entries,
    });
    log(`일별 테이블 ${entries.length}개 처리 완료 · manifest.json 저장`);
    return 0;
  } catch (error) {
    log(error instanceof BackupError ? error.message : "BigQuery 요청 또는 백업 실패. 네트워크, 응답 형식과 저장 경로를 확인하세요.");
    return 1;
  }
}

if (isEntryPoint(import.meta.url)) process.exitCode = await runBackup(process.argv.slice(2));
