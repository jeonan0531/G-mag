import type { SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";

type Input = Record<string, unknown>;
type Reporter = {
  id: string;
  auth_user_id: string | null;
  username: string;
  role: string;
  is_active: boolean;
  must_change_password: boolean;
};
type Trace = { stage: string; actor_auth_id?: string; actor_reporter_id?: string };
type AuditEntry = {
  event_type: string;
  severity: "info" | "warn" | "critical";
  actor_auth_id?: string;
  actor_reporter_id?: string;
  target_type?: "reporter";
  target_id?: string;
  status_code: number;
  meta: Input;
};

const fields = "id,auth_user_id,username,name,cohorts,role,is_active,must_change_password";
const forbidden = "활성 운영진 계정이 필요합니다.";

async function writeAuditLog(client: SupabaseClient, entry: AuditEntry) {
  const write = async () => {
    try {
      const { error } = await client.from("gmag_audit_logs").insert(entry);
      if (error) throw error;
    } catch {
      console.error("gmag-admin", { stage: "write_audit_log" });
    }
  };
  // Keep the task alive after the Edge response. Local runtimes have no waitUntil.
  const runtime = (globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil(task: Promise<void>): void };
  }).EdgeRuntime;
  const task = write();
  if (runtime?.waitUntil) {
    try {
      runtime.waitUntil(task);
      return;
    } catch {
      // The write is already in flight; never retry an insert here.
    }
  }
  await task;
}

function originHost(origin: string) {
  try {
    const url = new URL(origin);
    const host = url.hostname;
    if (host.length > 253 || !/^https?:$/.test(url.protocol) || !/^[a-z0-9.-]+$/.test(host) ||
        /\d+\.\d+\.\d+\.\d+|^eyj|[a-z0-9-]{32,}/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

function auditUsername(value: string) {
  return /^[a-z0-9][a-z0-9_-]{2,31}$/.test(value) && !/^sb_(secret|publishable)_/.test(value)
    ? value : "[redacted]";
}

class Failure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function usernameOf(value: unknown) {
  const username = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username)) {
    throw new Failure(400, "아이디는 영문 또는 숫자로 시작하는 3~32자 영문, 숫자, _, - 조합이어야 합니다.");
  }
  return username;
}

function profile(input: Input, create = false) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if ((create || "name" in input) && (!name || name.length > 100)) {
    throw new Failure(400, "이름을 1~100자로 입력해 주세요.");
  }
  let cohorts: string[] | null = null;
  if (create || "cohorts" in input) {
    if (!Array.isArray(input.cohorts) || input.cohorts.length > 100 ||
        input.cohorts.some(c => typeof c !== "string" || !c.trim() || c.length > 50)) {
      throw new Failure(400, "기수 목록을 확인해 주세요.");
    }
    cohorts = [...new Set<string>(input.cohorts.map(c => c.trim()))];
  }
  if ("role" in input && input.role !== "admin" && input.role !== "reporter") {
    throw new Failure(400, "역할을 확인해 주세요.");
  }
  if ("is_active" in input && typeof input.is_active !== "boolean") {
    throw new Failure(400, "활성 상태를 확인해 주세요.");
  }
  const role = typeof input.role === "string" ? input.role : create ? "reporter" : null;
  const is_active = create ? true : typeof input.is_active === "boolean" ? input.is_active : null;
  if (!name && !cohorts && !role && is_active === null) throw new Failure(400, "수정할 정보가 없습니다.");
  return {
    ...(name && { name }),
    ...(cohorts && { cohorts }),
    ...(role && { role }),
    ...(is_active !== null && { is_active }),
  };
}

function password() {
  // 64 symbols, 96 random bits before requiring each character class.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@";
  for (;;) {
    const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => alphabet[b % 64]).join("");
    if (/[A-Z]/.test(value) && /[a-z]/.test(value) && /\d/.test(value) && /[!@]/.test(value)) return value;
  }
}

async function issue(client: SupabaseClient, input: Input, target?: Reporter) {
  if (target?.auth_user_id) throw new Failure(409, "이미 연결된 계정입니다.");
  const username = usernameOf(input.username);
  const details = target ? null : profile(input, true);
  const found = await client.from("gmag_reporters").select("id").eq("username", username).maybeSingle();
  if (found.error) throw found.error;
  if (found.data && found.data.id !== target?.id) throw new Failure(409, "이미 사용 중인 아이디입니다.");

  const temporaryPassword = password();
  const admin = client.auth.admin;
  const { data, error } = await admin.createUser({
    email: username + "@gmag.local", password: temporaryPassword, email_confirm: true,
  });
  if (error || !data.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      throw new Failure(409, "이미 사용 중인 아이디입니다.");
    }
    throw new Failure(502, "로그인 계정을 생성하지 못했습니다.");
  }
  const link = { username, auth_user_id: data.user.id, must_change_password: true };
  try {
    const table = client.from("gmag_reporters");
    const write = target
      ? table.update(link).eq("id", target.id).eq("username", target.username).is("auth_user_id", null)
      : table.insert({ ...details, ...link });
    const saved = await write.select(fields).single();
    if (saved.error || !saved.data) throw new Failure(409, "기자 등록에 실패했습니다. 목록을 새로고침해 아이디와 연결 상태를 확인해 주세요.");
    return { reporter: saved.data, previousUsername: target?.username, temporaryPassword };
  } catch (cause) {
    try {
      const rollback = await admin.deleteUser(link.auth_user_id);
      if (rollback.error) throw rollback.error;
    } catch {
      throw new Failure(500, "기자 등록과 계정 복구에 실패했습니다. Supabase Auth에서 해당 아이디를 확인해 주세요.");
    }
    throw cause;
  }
}

async function reset(client: SupabaseClient, target: Reporter) {
  const authId = target.auth_user_id;
  if (!authId) throw new Failure(409, "로그인 계정이 연결되지 않았습니다.");
  const admin = client.auth.admin;
  const account = await admin.getUserById(authId);
  if (account.error || account.data.user?.email?.toLowerCase() !== usernameOf(target.username) + "@gmag.local") {
    throw new Failure(409, "기자 아이디와 로그인 계정이 일치하지 않습니다.");
  }
  // As in the CLI, set the flag first so a failed DB write never leaves a usable unflagged password.
  const saved = await client.from("gmag_reporters").update({ must_change_password: true })
    .eq("id", target.id).eq("username", target.username).eq("auth_user_id", authId).select(fields).single();
  if (saved.error || !saved.data) throw new Failure(409, "계정 상태를 다시 확인해 주세요.");
  const temporaryPassword = password();
  const result = await admin.updateUserById(authId, { password: temporaryPassword });
  if (result.error) throw new Failure(502, "비밀번호 초기화에 실패했습니다. 변경 필요 상태는 유지됩니다.");
  return { reporter: saved.data, temporaryPassword };
}

async function activeAdmin(client: SupabaseClient, userId: string) {
  const { data: actor, error } = await client.from("gmag_reporters").select(fields)
    .eq("auth_user_id", userId).eq("is_active", true).eq("role", "admin").maybeSingle();
  if (error) throw error;
  return actor?.auth_user_id === userId && actor.role === "admin" && actor.is_active ? actor : null;
}

async function edit(client: SupabaseClient, userId: string, target: Reporter, input: Input, trace: Trace) {
  const changes = profile(input);
  const removingAccess = changes.role === "reporter" || changes.is_active === false;
  if (removingAccess && target.auth_user_id === userId) {
    throw new Failure(409, "본인 권한을 낮추거나 계정을 비활성화할 수 없습니다.");
  }
  const demoting = removingAccess && target.role === "admin" && target.is_active;
  if (demoting) {
    trace.stage = "count_admins";
    const { count, error } = await client.from("gmag_reporters").select("id", { count: "exact", head: true })
      .eq("role", "admin").eq("is_active", true).not("auth_user_id", "is", null);
    if (error) throw error;
    if (count == null || count <= 1) throw new Failure(409, "마지막 활성 운영진의 권한을 해제할 수 없습니다.");
  }

  // A promotion between lookup and write must not bypass the check above.
  trace.stage = "update_reporter";
  const { data: saved, error } = await client.from("gmag_reporters").update(changes)
    .eq("id", target.id).eq("role", target.role).eq("is_active", target.is_active).select(fields).maybeSingle();
  if (error) throw error;
  if (!saved) throw new Failure(409, "기자 정보가 변경되었습니다. 목록을 새로고침해 주세요.");
  if (demoting) {
    trace.stage = "recheck_admin";
    try {
      if (!await activeAdmin(client, userId)) throw new Failure(403, forbidden);
    } catch (cause) {
      // Separate REST requests can cross. Compensate only our own permission change,
      // including when a network error prevents confirmation of the caller's access.
      trace.stage = "restore_admin";
      const restored = await client.from("gmag_reporters")
        .update({ role: target.role, is_active: target.is_active })
        .eq("id", target.id).eq("role", saved.role).eq("is_active", saved.is_active).select("id").maybeSingle();
      if (restored.error || !restored.data) throw restored.error || new Error("Restore conflict");
      trace.stage = "recheck_admin";
      throw cause;
    }
  }
  return saved;
}

async function verifiedAuthId(client: SupabaseClient, target: Reporter) {
  if (!target.auth_user_id) return null;
  const unavailable = new Failure(502, "로그인 계정을 확인하지 못했습니다.");
  let account;
  try {
    account = await client.auth.admin.getUserById(target.auth_user_id);
  } catch {
    throw unavailable;
  }
  const { data, error } = account;
  if (error?.code === "user_not_found" || (error?.status === 404 && !error.code)) return null;
  if (error || !data?.user) throw unavailable;
  if (data.user.email?.toLowerCase() !== usernameOf(target.username) + "@gmag.local") {
    throw new Failure(409, "기자 아이디와 로그인 계정이 일치하지 않습니다.");
  }
  return target.auth_user_id;
}

async function deleteReporter(client: SupabaseClient, target: Reporter) {
  if (target.role === "admin") {
    throw new Failure(409, "운영진 계정은 먼저 역할을 기자로 변경한 뒤 삭제해 주세요.");
  }
  const hasArticles = "작성한 기사가 있는 기자는 삭제할 수 없습니다.";
  const articles = await client.from("gmag_articles").select("id", { count: "exact", head: true })
    .eq("reporter_id", target.id);
  if (articles.error) throw articles.error;
  if (articles.count == null || articles.count > 0) throw new Failure(409, hasArticles);

  const authId = await verifiedAuthId(client, target);
  // Keep the verified identity stable even if another admin links a legacy account.
  const removal = client.from("gmag_reporters").delete()
    .eq("id", target.id).eq("role", "reporter").eq("username", target.username);
  const guarded = target.auth_user_id
    ? removal.eq("auth_user_id", target.auth_user_id)
    : removal.is("auth_user_id", null);
  const { data: deleted, error } = await guarded.select(fields).maybeSingle();
  if (error?.code === "23503") throw new Failure(409, hasArticles);
  if (error) throw error;
  if (!deleted) throw new Failure(409, "기자 정보가 변경되었습니다. 목록을 새로고침해 주세요.");
  return { deleted, authId };
}

async function dispatch(client: SupabaseClient, request: Request, trace: Trace) {
  const jwt = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  if (!jwt) throw new Failure(401, "로그인이 필요합니다.");
  trace.stage = "verify_user";
  const auth = await client.auth.getUser(jwt);
  const userId = auth.data.user?.id;
  if (auth.error || !userId) throw new Failure(401, "다시 로그인해 주세요.");
  trace.stage = "check_admin";
  if (!/^[a-z0-9][a-z0-9_-]{2,31}@gmag\.local$/i.test(auth.data.user?.email ?? "")) {
    throw new Failure(403, forbidden);
  }
  trace.actor_auth_id = userId;
  const actor = await activeAdmin(client, userId);
  if (!actor) throw new Failure(403, forbidden);
  trace.actor_reporter_id = actor.id;
  trace.stage = "check_password";
  if (actor.must_change_password) throw new Failure(403, "먼저 임시 비밀번호를 변경해 주세요.");

  const input = await request.json().catch(() => null);
  if (!input || !["create_reporter", "link_legacy_reporter", "reset_password", "update_reporter", "delete_reporter"].includes(input.action)) {
    throw new Failure(400, "지원하지 않는 요청입니다.");
  }
  trace.stage = input.action;
  // Only explicitly selected metadata may cross the audit boundary.
  const record = (reporter: Reporter, meta: Input, severity: "info" | "warn" = "info", status = 200) =>
    writeAuditLog(client, {
      event_type: "admin." + input.action, severity, status_code: status,
      actor_auth_id: userId, actor_reporter_id: actor.id, target_type: "reporter", target_id: reporter.id,
      meta: { username: auditUsername(reporter.username), ...meta },
    });
  if (input.action === "create_reporter") {
    const result = await issue(client, input);
    const { role } = result.reporter;
    await record(result.reporter, { role }, role === "admin" ? "warn" : "info");
    return result;
  }
  if (typeof input.reporterId !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(input.reporterId)) {
    throw new Failure(400, "기자 식별자를 확인해 주세요.");
  }
  const id = input.reporterId.toLowerCase();

  const target = await client.from("gmag_reporters").select(fields).eq("id", id).maybeSingle();
  if (target.error) throw target.error;
  if (!target.data) throw new Failure(404, "기자를 찾을 수 없습니다.");
  if (input.action === "delete_reporter") {
    if (actor.id === id || target.data.auth_user_id === userId) {
      throw new Failure(409, "본인 계정은 삭제할 수 없습니다.");
    }
    const { deleted, authId } = await deleteReporter(client, target.data);
    if (authId) {
      try {
        const { error } = await client.auth.admin.deleteUser(authId);
        if (error) throw error;
      } catch {
        await record(deleted, { had_auth_user: true, auth_deleted: false }, "warn", 500);
        throw new Failure(500, "기자 정보는 삭제되었지만 로그인 계정 정리에 실패했습니다. Supabase Auth에서 해당 아이디를 확인해 주세요.");
      }
    }
    await record(deleted, { had_auth_user: Boolean(target.data.auth_user_id), auth_deleted: Boolean(authId) }, "warn");
    return { reporter: deleted };
  }
  if (input.action === "update_reporter") {
    const before = target.data;
    const reporter = await edit(client, userId, before, input, trace);
    const editable = ["name", "cohorts", "role", "is_active"] as const;
    const changed = editable.filter(key =>
      key in input && JSON.stringify(before[key]) !== JSON.stringify(reporter[key]));
    const sensitive = changed.includes("role") || changed.includes("is_active");
    await record(reporter, { changed_fields: changed }, sensitive ? "warn" : "info");
    return { reporter };
  }
  if (input.action === "link_legacy_reporter") {
    const result = await issue(client, input, target.data);
    await record(result.reporter, { previous_username: auditUsername(target.data.username) });
    return result;
  }
  if (actor.id === id || target.data.auth_user_id === userId) {
    throw new Failure(409, "본인 비밀번호는 내 프로필에서 변경해 주세요.");
  }
  const result = await reset(client, target.data);
  await record(result.reporter, {}, "warn");
  return result;
}

export function createHandler(client: SupabaseClient, additionalOrigins = "") {
  const allowed = new Set(["https://g-mag.netlify.app", "http://localhost:3000",
    ...additionalOrigins.split(",").map(s => s.trim()).filter(s => /^https?:\/\/[^/]+$/.test(s))]);
  return async (request: Request) => {
    const origin = request.headers.get("origin");
    const headers = new Headers({ Vary: "Origin", "Cache-Control": "no-store" });
    const fail = (status: number, error: string) => Response.json({ error }, { status, headers });
    if (origin !== null && !allowed.has(origin)) {
      await writeAuditLog(client, {
        event_type: "admin.origin_blocked", severity: "warn", status_code: 403, meta: { origin_host: originHost(origin) },
      });
      return fail(403, "허용되지 않은 출처입니다.");
    }
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers",
      "authorization, apikey, content-type, x-client-info, x-retry-count, traceparent, tracestate, baggage");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return fail(405, "POST 요청만 허용됩니다.");
    const trace: Trace = { stage: "read_authorization" };
    try {
      const result = await dispatch(client, request, trace);
      return Response.json(result, { headers });
    } catch (error) {
      const { stage, ...actor } = trace;
      if (error instanceof Failure && error.status !== 500) {
        if (error.status === 401) {
          const missing = stage === "read_authorization";
          await writeAuditLog(client, {
            event_type: missing ? "admin.auth_missing" : "admin.auth_failed",
            severity: missing ? "info" : "warn", status_code: 401, meta: { stage },
          });
        } else if (error.status === 403) {
          const temporary = stage === "check_password";
          await writeAuditLog(client, {
            event_type: "admin.forbidden", severity: temporary ? "warn" : "critical", status_code: 403,
            ...actor, meta: { reason: temporary ? "must_change_password" : "not_active_admin" },
          });
        }
        return fail(error.status, error.message);
      }
      // SDK messages, stacks and request payloads can contain credentials.
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      const safeCode = typeof code === "string" && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : "unexpected";
      console.error("gmag-admin", { stage, code: safeCode, type: error instanceof TypeError ? "TypeError" : "Error" });
      await writeAuditLog(client, {
        event_type: "admin.error", severity: "warn", status_code: 500, ...actor, meta: { stage, code: safeCode },
      });
      return fail(500, error instanceof Failure ? error.message : "운영진 요청을 처리하지 못했습니다.");
    }
  };
}
