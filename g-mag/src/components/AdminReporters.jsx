import { useEffect, useRef, useState } from "react";
import useReturnFocus from "../hooks/useReturnFocus";
import { invokeAdminAction } from "../services/admin";

export function Credentials({ result, onDismiss }) {
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const { reporter, previousUsername, temporaryPassword } = result;
  const instructions = [
    "젊은 매거진 기자 로그인", "https://g-mag.netlify.app/login",
    "아이디 " + reporter.username, "임시 비밀번호 " + temporaryPassword,
    "첫 로그인 시 새 비밀번호로 변경해 주세요.",
  ].join("\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(instructions);
      setMessage("안내 문구를 복사했습니다.");
      setCopied(true);
    } catch {
      setCopied(false);
      setMessage("복사할 수 없습니다. 위 안내 문구를 직접 선택해 복사해 주세요.");
    }
  }
  return <section className="desk-panel admin-box admin-credentials" aria-label="임시 비밀번호">
    <h2>임시 비밀번호는 지금만 확인할 수 있습니다</h2>
    <p className="desk-hint">닫으면 다시 볼 수 없습니다. 아래 안내 문구를 복사해 기자 본인에게만 전달해 주세요.</p>
    {previousUsername && previousUsername !== reporter.username &&
      <p className="admin-note">프로필 주소가 /reporter/{previousUsername}에서 /reporter/{reporter.username}(으)로 변경되었습니다.</p>}
    <pre>{instructions}</pre>
    <div className="studio-buttons">
      <button className="desk-action secondary" onClick={onDismiss}>닫기</button>
      <button className="desk-action" onClick={copy}>안내 문구 복사</button>
    </div>
    {message && <p className={copied ? "desk-success" : undefined} role="status">{message}</p>}
  </section>;
}

function AccountForm({ mode, target, self, busy, submit, cancel }) {
  const edit = mode === "update_reporter";
  const link = mode === "link_legacy_reporter";
  const form = useRef(null);
  useEffect(() => { form.current.querySelector("input:enabled").focus(); }, []);
  const label = link ? "계정 연결" : edit ? "정보 저장" : "계정 발급";

  function save(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = target ? { reporterId: target.id } : {};
    if (!edit) payload.username = data.get("username");
    if (!link) {
      payload.name = data.get("name");
      payload.cohorts = data.get("cohorts").split(",").map(item => item.trim()).filter(Boolean);
      if (!self) payload.role = data.get("role");
      if (edit && !self) payload.is_active = data.has("active");
    }
    if (payload.role === "admin" && target?.role !== "admin" &&
        !window.confirm("이 계정에 모든 기사와 기자 계정을 관리할 권한을 부여하시겠습니까?")) return;
    submit(mode, payload);
  }

  return <form className="desk-panel admin-box" ref={form} onSubmit={save}>
    <h2>{target ? target.name + " 기자 " + (link ? "계정 연결" : "정보 수정") : "새 기자 발급"}</h2>
    {link && <p className="admin-note">아이디를 변경하면 기존 프로필 주소 /reporter/{target.username}도 바뀝니다.</p>}
    <div className="admin-fields">
      {!edit && <label>아이디<input required name="username" autoCapitalize="none" autoComplete="off"
        placeholder="영문, 숫자, _, - 조합 3~32자" defaultValue={target?.username} /></label>}
      {!link && <>
        <label>이름<input name="name" required maxLength={100} defaultValue={target?.name} /></label>
        <label>기수 (쉼표로 구분)<input name="cohorts" placeholder="기존, 4기" defaultValue={target?.cohorts.join(", ")} /></label>
        <label>역할<select name="role" disabled={self} defaultValue={target?.role || "reporter"}>
          <option value="reporter">기자</option><option value="admin">운영진</option>
        </select></label>
        {edit && <label className="admin-check"><input type="checkbox" name="active" disabled={self} defaultChecked={target.is_active} /> 활성 계정</label>}
      </>}
    </div>
    {self && <p className="desk-hint">본인의 역할과 활성 상태는 변경할 수 없습니다.</p>}
    <div className="studio-buttons">
      <button type="button" className="desk-action secondary" disabled={busy} onClick={cancel}>취소</button>
      <button className="desk-action" disabled={busy}>{label}</button>
    </div>
  </form>;
}

export default function AdminReporters({ reporters, me, busy, run, credentialsOpen, onIssue }) {
  const [form, setForm] = useState(null);
  const { trigger, returnTo } = useReturnFocus(!!form);
  const keyOf = (mode, target) => mode + ":" + (target?.id ?? "");
  // Shared by every button that opens a form.
  const opens = (mode, target) => ({
    ref: trigger(keyOf(mode, target)), disabled, onClick: () => setForm({ mode, target }),
  });
  function cancel() {
    returnTo(keyOf(form.mode, form.target));
    setForm(null);
  }

  function submit(action, payload) {
    run(async () => {
      const result = await invokeAdminAction(action, payload);
      setForm(null);
      if (result.temporaryPassword) onIssue(result);
    }, action === "delete_reporter" ? "기자 계정을 삭제했습니다." : "기자 계정에 반영했습니다.");
  }

  function reset(person) {
    if (window.confirm(person.name + " 기자의 비밀번호를 초기화하시겠습니까? 기존 비밀번호는 사용할 수 없습니다.")) {
      submit("reset_password", { reporterId: person.id });
    }
  }

  function remove(person) {
    if (window.confirm(`${person.name} (@${person.username}) 기자 계정을 삭제하시겠습니까?\n작성한 기사가 없는 계정만 삭제되며, 로그인 계정과 프로필은 복구할 수 없습니다.`)) {
      submit("delete_reporter", { reporterId: person.id });
    }
  }

  const formProps = { busy, submit, cancel, ...form };
  const disabled = busy || credentialsOpen || !!form;
  return <>
    <div className="admin-heading">
      <strong>기자 {reporters.length}명</strong>
      <button className="desk-action" {...opens("create_reporter")}>+ 새 기자 발급</button>
    </div>
    {form && !form.target && <AccountForm {...formProps} />}
    {reporters.map(person => {
      const self = me.id === person.id;
      return <section key={person.id} className="admin-row" aria-label={person.name + " 기자"}>
        <div>
          <h2>{person.name} {self && "(나)"}</h2>
          <div className="admin-badges">
            <span className={"studio-badge " + (person.role === "admin" ? "chief" : "neutral")}>{person.role === "admin" ? "운영진" : "기자"}</span>
            <span className={"studio-badge " + (person.is_active ? "published" : "inactive")}>{person.is_active ? "활성" : "비활성"}</span>
            <span className={"studio-badge" + (person.auth_user_id ? " neutral" : "")}>{person.auth_user_id ? "로그인 연결됨" : "미연결"}</span>
            {person.must_change_password && <span className="studio-badge">비밀번호 변경 필요</span>}
          </div>
          <div className="admin-meta">
            <span>@{person.username}</span><span>기사 {person.articleCount}편</span>
            {person.cohorts.length ? <span className="reporter-cohorts">
              {person.cohorts.map(value => <span key={value}>{value}</span>)}
            </span> : <span>기수 미지정</span>}
          </div>
        </div>
        {form?.target?.id === person.id ? <AccountForm {...formProps} self={self} /> :
          <div className="studio-buttons">
            {!person.auth_user_id ? <button className="desk-action secondary compact" {...opens("link_legacy_reporter", person)}>계정 연결</button>
              : !self && <button className="desk-action secondary compact" disabled={disabled} onClick={() => reset(person)}>비번 초기화</button>}
            <button className="desk-action secondary compact" {...opens("update_reporter", person)}>정보 수정</button>
            {!self && person.role !== "admin" && person.articleCount === 0 &&
              <button className="desk-action danger compact" disabled={disabled} onClick={() => remove(person)}>삭제</button>}
          </div>}
      </section>;
    })}
  </>;
}
