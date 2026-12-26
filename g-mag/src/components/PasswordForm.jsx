import { useState } from "react";
import { useAuth } from "../contexts/AuthContext";

export default function PasswordForm() {
  const { reporter, changePassword } = useAuth();
  const retry = reporter.passwordFlagPending;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setSaved(false);
    setError("");
    if (!retry && fields.get("password") !== fields.get("confirm")) {
      setError("비밀번호가 일치하지 않습니다.");
      return;
    }
    setBusy(true);
    try {
      await changePassword(fields.get("password"));
      form.reset();
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="desk-form" onSubmit={submit}>
    {!retry && <>
      <label>새 비밀번호<input required minLength={8} autoComplete="new-password" type="password" name="password" placeholder="8자 이상" /></label>
      <label>새 비밀번호 확인<input required minLength={8} autoComplete="new-password" type="password" name="confirm" /></label>
    </>}
    {error && <div role="alert">{error}</div>}
    {saved && <div className="desk-success" role="status">비밀번호를 변경했습니다.</div>}
    <button disabled={busy} className="desk-action">{busy ? "처리 중…" : retry ? "상태 저장 다시 시도" : "비밀번호 변경"}</button>
  </form>;
}
