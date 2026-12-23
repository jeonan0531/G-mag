import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import identity from "../g-mag/src/lib/authIdentity.js";

const requireApp = createRequire(new URL("../g-mag/package.json", import.meta.url));
const { normalizeUsername, usernameToEmail } = identity;

const profileNotice = "link-legacy로 아이디를 변경하면 기존 /reporter/:username 프로필 주소도 바뀝니다.";

const help = `G-mag 기자 계정 관리 (Node.js 22 이상)
  node --env-file=.env.scripts.local scripts/manage-reporter.mjs <명령> [옵션]

  create --username <id> --name <이름> --cohorts <기수,기수> [--role reporter|admin] [--password <임시비번>]
  reset-password --username <id> [--password <임시비번>]
  link-legacy --username <id> [--name <기존기자명>] [--legacy-username <기존아이디>] [--password <임시비번>]
  list

  --dry-run  환경변수나 네트워크 없이 입력값만 검증합니다.
  --help     사용법을 표시합니다.

link-legacy는 기존 이름 또는 기존 아이디가 필요합니다. 동명이인은 --legacy-username으로 구분하세요.
두 값을 함께 지정하면 둘 다 일치하는 미연결 기자만 선택합니다.
${profileNotice}

아이디는 영문 또는 숫자로 시작하는 3~32자 영문, 숫자, _, - 조합입니다.
--password 생략 시 임시 비밀번호를 자동 생성해 성공 후 한 번만 표시합니다.
명령 기록에 비밀번호가 남을 수 있으므로 자동 생성을 권장합니다.
환경변수 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY는 .env.scripts.example을 참고하세요.`;

function parseCommand([command, ...args]) {
  const fields = {
    create: ["username", "name", "cohorts", "role", "password"],
    "reset-password": ["username", "password"],
    "link-legacy": ["username", "name", "legacy-username", "password"],
    list: [],
  };
  if (!Object.hasOwn(fields, command)) throw new Error("지원하지 않는 명령입니다. --help를 확인하세요.");
  const options = { "dry-run": { type: "boolean" } };
  for (const key of fields[command]) options[key] = { type: "string" };

  let values;
  try {
    ({ values } = parseArgs({ args, options }));
  } catch {
    throw new Error("옵션 또는 값이 올바르지 않습니다. --help를 확인하세요.");
  }
  const input = { command, dryRun: values["dry-run"] };
  if (command === "list") return input;

  input.username = normalizeUsername(values.username);
  input.email = usernameToEmail(input.username);
  if (values.password !== undefined && !values.password.trim()) {
    throw new Error("빈 비밀번호는 사용할 수 없습니다.");
  }
  input.password = values.password;
  if (values.name !== undefined || command === "create") {
    input.name = values.name?.trim();
    if (!input.name) throw new Error("--name이 필요합니다.");
  }
  if (command === "link-legacy") {
    if (values["legacy-username"] !== undefined) {
      input.legacyUsername = values["legacy-username"].trim();
      if (!input.legacyUsername) throw new Error("--legacy-username에 기존 아이디를 입력하세요.");
    }
    if (!input.name && !input.legacyUsername) {
      throw new Error("--name 또는 --legacy-username이 필요합니다.");
    }
  }
  if (command === "create") {
    input.role = values.role ?? "reporter";
    if (!["reporter", "admin"].includes(input.role)) throw new Error("--role은 reporter 또는 admin입니다.");
    input.cohorts = values.cohorts?.split(",").map((value) => value.trim());
    if (!input.cohorts || input.cohorts.includes("")) throw new Error("--cohorts에 기수를 입력하세요.");
  }
  return input;
}

function adminClient() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error("SUPABASE_URL 및 SUPABASE_SERVICE_ROLE_KEY를 설정하세요.");
  const { createClient } = requireApp("@supabase/supabase-js");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function listReporters(client) {
  const rows = [];
  const pageSize = 100;
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await client.from("gmag_reporters")
      .select("username,name,cohorts,role,is_active,must_change_password,auth_user_id")
      .order("username").range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...data.map(({ auth_user_id, cohorts, ...row }) => ({
      ...row, cohorts: cohorts.join(", "), linked: Boolean(auth_user_id),
    })));
    if (data.length < pageSize) break;
  }
  console.table(rows);
}

async function resetPassword(client, { username, email }, password) {
  const { data: reporter, error } = await client.from("gmag_reporters")
    .select("id,auth_user_id").eq("username", username).maybeSingle();
  if (error) throw error;
  if (!reporter?.auth_user_id) throw new Error("연결된 기자 계정이 없습니다.");

  const admin = client.auth.admin;
  const account = await admin.getUserById(reporter.auth_user_id);
  if (account.error) throw account.error;
  if (account.data.user.email?.toLowerCase() !== email) {
    throw new Error("Auth 이메일과 기자 아이디가 일치하지 않아 중단했습니다.");
  }

  // Fail closed: never issue a temporary password without the change flag.
  const flag = await client.from("gmag_reporters").update({ must_change_password: true })
    .eq("id", reporter.id).eq("username", username).eq("auth_user_id", reporter.auth_user_id)
    .select("id").single();
  if (flag.error) throw flag.error;
  const result = await admin.updateUserById(reporter.auth_user_id, { password });
  if (result.error) {
    throw new Error("Auth 비밀번호 재설정 실패. 변경 필요 플래그는 설정되었습니다. " + result.error.message);
  }
}

async function issueAccount(client, input, password) {
  const { username, email, name, cohorts, role } = input;
  let legacy;
  if (input.command === "link-legacy") {
    const query = client.from("gmag_reporters")
      .select("id,username,name").is("auth_user_id", null);
    if (name) query.eq("name", name);
    if (input.legacyUsername) query.eq("username", input.legacyUsername);
    const { data, error } = await query.limit(2);
    if (error) throw error;
    if (!data.length) throw new Error("입력한 조건에 맞는 미연결 기자가 없습니다.");
    if (data.length > 1) throw new Error("미연결 기자 중 동명이인이 있습니다. list에서 기존 아이디를 확인하고 --legacy-username으로 지정하세요.");
    legacy = data[0];
  }

  const admin = client.auth.admin;
  const { data, error } = await admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const authId = data.user.id;
  const link = { username, auth_user_id: authId, must_change_password: true };
  const reporters = client.from("gmag_reporters");
  const write = legacy
    ? reporters.update(link).eq("id", legacy.id).eq("name", legacy.name)
      .eq("username", legacy.username).is("auth_user_id", null)
    : reporters.insert({ ...link, name, cohorts, role });
  const result = await write.select("id").single();
  if (!result.error) {
    if (legacy && legacy.username !== username) {
      console.log(`프로필 주소 변경 /reporter/${encodeURIComponent(legacy.username)} → /reporter/${username}`);
    }
    return;
  }

  // Auth and PostgREST are separate transactions. Never undo an uncertain commit.
  if (!result.status || result.status >= 500) {
    throw new Error(`기자 등록 결과를 확인할 수 없습니다. Auth 사용자 ${authId}의 연결 상태를 확인하세요.`);
  }
  const cleanup = await admin.deleteUser(authId);
  if (cleanup.error) throw new Error(`기자 등록과 복구 실패. Auth 사용자 ${authId}를 확인하세요.`);
  throw result.error;
}

async function main(args) {
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    console.log(help);
    return;
  }
  const input = parseCommand(args);
  if (input.command === "link-legacy") console.log(profileNotice);
  if (input.dryRun) {
    const { password, dryRun, ...preview } = input;
    console.log("[dry-run]", preview);
    return;
  }

  const client = adminClient();
  if (input.command === "list") return listReporters(client);
  const password = input.password ?? randomBytes(18).toString("base64url") + "aA1!";
  if (input.command === "reset-password") {
    await resetPassword(client, input, password);
  } else {
    await issueAccount(client, input, password);
  }
  console.log(`${input.command} 완료 (${input.username})`);
  if (!input.password) console.log(`임시 비밀번호: ${password}`);
}

main(process.argv.slice(2)).catch((error) => {
  console.error("실패:", error.message);
  process.exitCode = 1;
});
