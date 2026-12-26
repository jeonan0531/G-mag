import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { compressImage, uploadImage } from "../lib/imageUpload";
import { validateLinks } from "../lib/safeLinks";
import { requestError } from "../lib/requestError";
import { Avatar, linkLabels, PrivacyNotice } from "../components/ReporterInfo";
import PasswordForm from "../components/PasswordForm";

export default function StudioProfile() {
  const { reporter, saveProfile } = useAuth();
  const [avatar, setAvatar] = useState(reporter.avatar_url);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const keys = [...new Set([...linkLabels.keys(), ...Object.keys(reporter.links)])];

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function choosePhoto(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    setBusy(true);
    setError("");
    try {
      setPhoto(await compressImage(file, "avatar"));
    } catch (err) {
      setError(requestError(err));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setSaved(false);
    setBusy(true);
    setError("");
    try {
      const links = validateLinks(Object.fromEntries(keys.map(key => [key, fields.get("link-" + key).trim()])));
      const avatar_url = photo ? await uploadImage(reporter.id, photo, "avatar") : avatar;
      await saveProfile({ bio: fields.get("bio"), avatar_url, links });
      setAvatar(avatar_url);
      setPhoto(null);
      setSaved(true);
    } catch (err) {
      setError(requestError(err, "프로필을 저장하지 못했습니다. 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  }

  return <main className="desk desk-narrow">
    <Link className="desk-back" to="/studio">← 스튜디오</Link>
    <h1>내 프로필 편집</h1>
    <section className="desk-panel">
      <h2>공개 프로필</h2>
      <p className="desk-hint">사진과 한 줄 소개는 기자단 목록과 내 기자 페이지에, 링크와 이메일은 내 기자 페이지에 공개됩니다.</p>
      <form className="desk-form" onSubmit={submit} onChange={() => setSaved(false)}>
        <fieldset disabled={busy}>
          <div className="desk-person profile-photo">
            <Avatar reporter={{ ...reporter, avatar_url: avatar }} preview={photo && preview} />
            <div>
              <span className="profile-photo-title" id="profile-photo-title">프로필 사진</span>
              <div className="profile-photo-buttons">
                <label className="desk-action secondary compact profile-upload"><span id="profile-photo-choose">사진 선택</span>
                  <input className="visually-hidden" type="file" aria-labelledby="profile-photo-title profile-photo-choose"
                    accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
                </label>
                {(photo || avatar) && <button type="button" className="desk-action danger compact" onClick={() => {
                  setAvatar(null);
                  setPhoto(null);
                  setSaved(false);
                }}>사진 제거</button>}
              </div>
              <p className="desk-hint" aria-live="polite">{photo
                ? "새 사진은 ‘프로필 저장’을 누르면 적용됩니다." : "JPEG, PNG, WebP 사진을 사용할 수 있습니다."}</p>
            </div>
          </div>
          <label>한 줄 소개<input name="bio" defaultValue={reporter.bio} placeholder="독자에게 나를 소개해 주세요." /></label>
          {keys.map(key => <label key={key}>{linkLabels.get(key) || key}
            <input name={"link-" + key} type={key === "email" ? "text" : "url"}
              inputMode={key === "email" ? "email" : "url"}
              defaultValue={typeof reporter.links[key] === "string" ? reporter.links[key] : ""}
              placeholder={key === "email" ? "name@example.com" : "https://"} />
          </label>)}
        </fieldset>
        {error && <div role="alert">{error}</div>}
        {saved && <div className="desk-success" role="status">프로필을 저장했습니다. <Link to={`/reporter/${reporter.username}`}>공개 프로필 보기 ↗</Link></div>}
        <button disabled={busy} className="desk-action">{busy ? "처리 중…" : "프로필 저장"}</button>
      </form>
    </section>
    <section className="desk-panel">
      <h2>비밀번호 변경</h2>
      <p className="desk-hint">다음 로그인부터 새 비밀번호를 사용합니다.</p>
      <PasswordForm />
    </section>
    <PrivacyNotice />
  </main>;
}
