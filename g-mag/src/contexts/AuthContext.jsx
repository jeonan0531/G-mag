import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { normalizeUsername, usernameToEmail, validateUsername } from "../lib/authIdentity";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { updateMyProfile } from "../services/reporters";

export const disconnected = "백엔드가 아직 연결되지 않았습니다";
const notRegistered = "등록된 젊은 매거진 기자 계정이 아닙니다";
const checkFailed = "기자 계정을 확인하지 못했습니다. 다시 로그인해 주세요.";
const AuthContext = createContext(null);

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }) {
  const [reporter, setReporter] = useState(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [authError, setAuthError] = useState("");
  const revision = useRef(0);
  const nextVersion = useCallback(() => ++revision.current, []);
  const signingIn = useRef(false);
  const verifiedUser = useRef(null);
  const refreshing = useRef(null);

  const verify = useCallback(async (userId, version) => {
    if (version !== revision.current) return;
    // Retain only a verified account for this exact session user during rechecks.
    setReporter(current => current?.auth_user_id === userId ? current : null);
    const lookup = () => supabase.from("gmag_reporters")
        .select("id,auth_user_id,username,name,cohorts,bio,avatar_url,links,role,is_active,must_change_password")
        .eq("auth_user_id", userId).eq("is_active", true).maybeSingle();
    let authenticationFailed = false;
    try {
      let result = await lookup();
      if (version !== revision.current) return;
      if (result.status === 401 && verifiedUser.current === userId) {
        authenticationFailed = true;
        refreshing.current = userId;
        try {
          const refreshed = await supabase.auth.refreshSession();
          if (version !== revision.current) return;
          if (refreshed.error || refreshed.data?.session?.user?.id !== userId) throw new Error(checkFailed);
          // A network error after successful refresh leaves the verified editor open.
          authenticationFailed = false;
          result = await lookup();
          authenticationFailed = result.status === 401 || result.status === 403;
        } finally {
          refreshing.current = null;
        }
      }
      if (version !== revision.current) return;
      const { data, error, status } = result;
      if (error || status >= 400) {
        if (status === 401 || status === 403) {
          verifiedUser.current = null;
          setReporter(null);
        }
        throw error || new Error(checkFailed);
      }
      if (!data?.is_active || data.auth_user_id !== userId) {
        // Keep the rejection visible even if signOut dispatches SIGNED_OUT synchronously.
        verifiedUser.current = null;
        setReporter(null);
        setAuthError(notRegistered);
        await supabase.auth.signOut({ scope: "local" });
        return { error: notRegistered };
      }
      setAuthError("");
      verifiedUser.current = userId;
      setReporter(current => current?.passwordFlagPending && current.id === data.id &&
        current.auth_user_id === userId && data.must_change_password
        ? { ...data, passwordFlagPending: true } : data);
      return { account: data };
    } catch {
      // A failed lookup does not revoke an already verified editor's membership.
      if (version === revision.current) {
        setAuthError(checkFailed);
        if (authenticationFailed) {
          verifiedUser.current = null;
          setReporter(null);
          await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        }
      }
      return { error: checkFailed };
    } finally {
      if (version === revision.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let timer;
    const initial = nextVersion();
    function restore(session, error) {
      const version = nextVersion();
      clearTimeout(timer);
      if (error || verifiedUser.current !== session?.user?.id) verifiedUser.current = null;
      if (error || !session?.user?.id) {
        setReporter(null);
        setLoading(false);
        if (error) setAuthError(checkFailed);
        return;
      }
      const userId = session.user.id;
      setReporter(current => current?.auth_user_id === userId ? current : null);
      // Run outside Supabase's auth callback, after its session lock is released.
      timer = setTimeout(() => verify(userId, version), 0);
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // refreshSession emits its own event before the retry finishes.
      if (event === "TOKEN_REFRESHED" && refreshing.current === session?.user?.id) return;
      if (event === "SIGNED_OUT") restore(null);
      else if (!signingIn.current && ["SIGNED_IN", "TOKEN_REFRESHED", "INITIAL_SESSION"].includes(event)) {
        if (event !== "INITIAL_SESSION" || revision.current === initial) restore(session);
      }
    });
    supabase.auth.getSession().then(
      ({ data, error }) => { if (revision.current === initial) restore(data?.session, error); },
      error => { if (revision.current === initial) restore(null, error); }
    );
    return () => {
      nextVersion();
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [verify, nextVersion]);

  async function signInWithUsername(value, password) {
    if (!isSupabaseConfigured) throw new Error(disconnected);
    const username = normalizeUsername(value);
    setAuthError("");
    if (!validateUsername(username)) throw new Error("아이디는 영문 또는 숫자로 시작하는 3~32자 영문, 숫자, _, - 조합이어야 합니다.");
    const version = nextVersion();
    signingIn.current = true;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password });
      if (error || !data?.user) throw new Error("아이디와 비밀번호를 확인해 주세요.");
      const result = await verify(data.user.id, version);
      if (result?.error) throw new Error(result.error);
      return result?.account;
    } finally {
      signingIn.current = false;
    }
  }

  async function signOut() {
    nextVersion();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
    verifiedUser.current = null;
    setReporter(null);
    setAuthError("");
  }

  async function changePassword(password) {
    if (!reporter) throw new Error(checkFailed);
    if (!reporter.passwordFlagPending) {
      if (!password || password.length < 8) throw new Error("비밀번호는 8자 이상 입력해 주세요.");
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error || data.user?.id !== reporter.auth_user_id) throw new Error("비밀번호를 변경하지 못했습니다. 다른 비밀번호로 다시 시도해 주세요.");
    }
    if (!reporter.must_change_password) return;
    function setPending(pending) {
      setReporter(current => current?.id === reporter.id && current.auth_user_id === reporter.auth_user_id
        ? { ...current, must_change_password: pending, passwordFlagPending: pending } : current);
    }
    try {
      const { error } = await supabase.from("gmag_reporters").update({ must_change_password: false })
        .eq("id", reporter.id).eq("auth_user_id", reporter.auth_user_id).eq("is_active", true).select("id").single();
      if (error) throw error;
      setPending(false);
    } catch {
      // Only remember that Auth succeeded for this account, never the password.
      setPending(true);
      throw new Error("비밀번호는 변경되었지만 상태 저장에 실패했습니다. 다시 시도해 주세요.");
    }
  }

  async function saveProfile(fields) {
    const profile = await updateMyProfile(reporter.id, fields);
    setReporter(current => current?.id === reporter.id ? { ...current, ...profile } : current);
  }

  return <AuthContext.Provider value={{ reporter, loading, authError, signInWithUsername, signOut, changePassword, saveProfile }}>
    {children}
  </AuthContext.Provider>;
}
