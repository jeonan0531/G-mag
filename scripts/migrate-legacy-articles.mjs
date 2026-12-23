import assert from "node:assert/strict";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { compressAsset, prepareLegacy, requireApp } from "./legacy-content.mjs";

const bucketName = "gmag-article-images";
const usage = `Node 22+, g-mag에서 npm ci 후 저장소 루트에서 실행
  node scripts/migrate-legacy-articles.mjs --dry-run
  node --env-file=.env.scripts.local scripts/migrate-legacy-articles.mjs
  node --env-file=.env.scripts.local scripts/migrate-legacy-articles.mjs --verify
  node --env-file=.env.scripts.local scripts/migrate-legacy-articles.mjs --overwrite

--dry-run  네트워크 없이 전체 본문과 이미지 변환을 검증합니다.
--verify   DB 레코드, 연작 순서, 공개 이미지 URL을 읽기 전용으로 확인합니다.
--overwrite  대상 목록을 출력한 뒤 기존 기사도 원본으로 덮어쓰고 content_json을 비워 재발행합니다.
옵션 없이 실행하면 누락된 기사만 추가합니다. 기존 기사와 초안은 그대로 유지합니다.
이미 연결된 기자 프로필과 로그인 계정은 유지합니다.`;

async function checked(request) {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data;
}

async function forEachBatch(items, run) {
  for (let i = 0; i < items.length; i += 5) {
    await Promise.all(items.slice(i, i + 5).map(run));
  }
}

function memberships(series, articles) {
  const ids = new Map(articles.map(row => [row.legacy_directory, row.id]));
  return series.flatMap(({ id, group }) => group.map((key, index) => {
    assert(ids.has(key), key + " 연작 기사 누락");
    return { series_id: id, article_id: ids.get(key), position: index + 1 };
  }));
}

async function articleRows(client, articles, fields) {
  const keys = new Set(articles.map(row => row.legacy_directory));
  const rows = await checked(client.from("gmag_articles").select(fields).not("legacy_directory", "is", null));
  return rows.filter(row => keys.has(row.legacy_directory));
}

async function compressImages(assets) {
  if (!assets.length) return;
  let before = 0, after = 0;
  await forEachBatch(assets, async asset => {
    asset.data = await compressAsset(asset);
    before += asset.size;
    after += asset.data.length;
  });
  const mb = bytes => (bytes / 1024 / 1024).toFixed(2);
  console.log(`WebP 변환 완료 (최대 1600px, 품질 82): ${mb(before)} → ${mb(after)} MiB`);
}

async function writeLegacy(client, bucket, { assets, reporters, articles, series }, overwrite) {
  const existing = await articleRows(client, articles, "id,legacy_directory");
  const known = new Set(existing.map(row => row.legacy_directory));
  const targets = articles.filter(row => overwrite || !known.has(row.legacy_directory));
  if (overwrite) {
    console.log(`[--overwrite] 덮어쓰기 ${known.size}편, 신규 ${targets.length - known.size}편. content_json 초기화 및 발행 대상`);
    for (const row of targets) {
      console.log(known.has(row.legacy_directory) ? "[덮어쓰기]" : "[추가]", row.legacy_directory, row.title);
    }
  }
  // Finish all local checks before the first remote write. Reuse existing profiles
  // even after an operator has changed their username, cohorts or Auth link.
  const uploads = assets.filter(asset => overwrite || !known.has(asset.directory));
  await compressImages(uploads);
  await checked(client.from("gmag_reporters").upsert(reporters, { onConflict: "id", ignoreDuplicates: true }));
  await forEachBatch(uploads, asset => checked(bucket.upload(asset.key, asset.data, {
    contentType: "image/webp", upsert: true, cacheControl: "31536000",
  })));
  const written = targets.length ? await checked(client.from("gmag_articles")
    .upsert(overwrite ? targets.map(row => ({ ...row, content_json: null })) : targets,
      { onConflict: "legacy_directory", ignoreDuplicates: !overwrite })
    .select("legacy_directory")) : [];
  // RETURNING excludes skipped conflicts. Re-read every ID for series membership.
  const rows = await articleRows(client, articles, "id,legacy_directory");
  assert.equal(rows.length, articles.length, "이관 기사 수 불일치");
  await checked(client.from("gmag_series").upsert(series.map(({ id, title }) => ({ id, title })),
    { onConflict: "id", ignoreDuplicates: !overwrite }));
  await checked(client.from("gmag_series_articles")
    .upsert(memberships(series, rows), { onConflict: "series_id,article_id", ignoreDuplicates: !overwrite }));
  console.log(`기사 저장 ${written.length}편, 기존 유지 ${articles.length - written.length}편`);
  return new Set((overwrite ? targets : written).map(row => row.legacy_directory));
}

async function verifyLegacy(client, { assets, reporters, articles, series }, written = new Set()) {
  const [rows, profiles, groups, members] = await Promise.all([
    articleRows(client, articles, "id,content_json," + Object.keys(articles[0]).join(",")),
    checked(client.from("gmag_reporters").select("id").in("id", reporters.map(r => r.id))),
    checked(client.from("gmag_series").select("id,title").in("id", series.map(s => s.id))),
    checked(client.from("gmag_series_articles").select("series_id,article_id,position")
      .in("series_id", series.map(s => s.id)).order("position")),
  ]);
  assert.equal(rows.length, articles.length, "이관 기사 수 불일치");
  assert.equal(profiles.length, reporters.length, "기자 수 불일치");
  const byDirectory = new Map(rows.map(row => [row.legacy_directory, row]));
  const modified = new Set();
  for (const article of articles) {
    const directory = article.legacy_directory;
    const stored = byDirectory.get(directory);
    assert(stored, directory + " 누락");
    const differences = Object.keys(article).filter(key => !isDeepStrictEqual(stored[key], article[key]));
    if (stored.content_json != null) differences.push("content_json");
    if (differences.length) {
      assert(!written.has(directory), directory + " 저장 결과 불일치 " + differences.join(", "));
      modified.add(directory);
    }
  }
  if (modified.size) console.log(`건너뜀(수정됨) ${modified.size}편: ${[...modified].join(", ")}`);
  assert.equal(groups.length, series.length, "연작 수 불일치");
  const expected = memberships(series, rows);
  for (const { id, title } of series) {
    assert.equal(groups.find(g => g.id === id)?.title, title);
    assert.deepEqual(members.filter(m => m.series_id === id), expected.filter(m => m.series_id === id));
  }
  // Edited posts can point to entirely different images. Check only the
  // original assets of matched posts, never arbitrary URLs from stored HTML.
  const matchedAssets = assets.filter(asset => !modified.has(asset.directory));
  await forEachBatch(matchedAssets, async ({ url }) => {
    const result = await fetch(url, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(15000) });
    assert(result.ok && result.headers.get("content-type")?.startsWith("image/webp"), "이미지 확인 실패 " + url);
  });
  console.log(`DB 검증 완료: 기사 ${rows.length}편, 원본 일치 ${rows.length - modified.size}편, 연작 ${groups.length}개, 공개 WebP ${matchedAssets.length}개`);
}

async function main() {
  const { values: flags } = parseArgs({ options: {
    "dry-run": { type: "boolean" }, verify: { type: "boolean" }, overwrite: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  } });
  if (flags.help) return console.log(usage);
  const dryRun = flags["dry-run"];
  assert([dryRun, flags.verify, flags.overwrite].filter(Boolean).length <= 1,
    "--dry-run, --verify, --overwrite는 따로 실행하세요.");
  process.env.NODE_ENV = "production";
  let client, bucket;
  if (!dryRun) {
    const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
    assert(url && key, "SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 필요합니다.");
    const { createClient } = requireApp("@supabase/supabase-js");
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    bucket = client.storage.from(bucketName);
  }
  const plan = await prepareLegacy(key => dryRun
    ? `https://dry-run.invalid/storage/v1/object/public/${bucketName}/${key}`
    : bucket.getPublicUrl(key).data.publicUrl);
  if (flags.verify) return verifyLegacy(client, plan);
  if (dryRun) {
    await compressImages(plan.assets);
    console.log("[dry-run] 오류 0건, 누락 이미지 0건, 깨진 임베드 0건, 원격 쓰기 0건");
    return;
  }
  const written = await writeLegacy(client, bucket, plan, Boolean(flags.overwrite));
  await verifyLegacy(client, plan, written);
}

main().catch(error => {
  console.error("이관 검증 실패", error.message);
  process.exitCode = 1;
});
