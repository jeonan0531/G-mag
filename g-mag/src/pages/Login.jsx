import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { disconnected, useAuth } from "../contexts/AuthContext";
import { isSupabaseConfigured } from "../lib/supabase";
import PasswordForm from "../components/PasswordForm";
import { PrivacyNotice } from "../components/ReporterInfo";

function SignInForm() {
  const { signInWithUsername, authError } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await signInWithUsername(fields.get("username"), fields.get("password"));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="desk-form" onSubmit={submit}>
    <label>아이디<input required name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="발급받은 아이디" /></label>
    <label>비밀번호<input required name="password" type="password" autoComplete="current-password" /></label>
    {(error || authError) && <div role="alert">{error || authError}</div>}
    <button className="desk-action" disabled={busy}>{busy ? "확인 중…" : "로그인"}</button>
  </form>;
}

export default function Login() {
  const { reporter, loading } = useAuth();
  const { state } = useLocation();
  if (reporter && !reporter.must_change_password) {
    const target = state?.from === "/admin" || /^\/studio\/(profile|write|edit\/[1-9]\d{0,14})$/.test(state?.from)
      ? state.from : "/studio";
    return <Navigate replace to={target} />;
  }
  return <main className="desk desk-login">
    <section className="desk-panel desk-login-card">
      <div className="desk-kicker">Redaktion</div>
      <h1>{reporter ? "새 비밀번호 설정" : "기자 로그인"}</h1>
      {!isSupabaseConfigured ? <p role="status">{disconnected}</p>
        : loading ? <p className="desk-loading" role="status">로그인 확인 중…</p>
        : reporter ? <>
          <p>{reporter.passwordFlagPending ? "새 비밀번호를 다시 입력할 필요가 없습니다."
            : "첫 로그인입니다. 임시 비밀번호를 변경한 뒤 스튜디오를 이용해 주세요."}</p>
          <PasswordForm />
        </> : <>
          <p>운영진에게 발급받은 계정으로 로그인해 주세요.</p>
          <SignInForm />
        </>}
    </section>
    <PrivacyNotice />
  </main>;
}
