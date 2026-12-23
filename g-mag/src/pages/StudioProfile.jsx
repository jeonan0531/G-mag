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
    <form className="desk-form desk-section" onSubmit={submit} onChange={() => setSaved(false)}>
      <fieldset disabled={busy}>
        <div className="desk-person">
          <Avatar reporter={{ ...reporter, avatar_url: avatar }} preview={photo && preview} />
          <div>
            <label>프로필 사진<input type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} /></label>
            {(photo || avatar) && <button type="button" className="desk-remove" onClick={() => {
              setAvatar(null);
              setPhoto(null);
              setSaved(false);
            }}>사진 제거</button>}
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
      {saved && <div role="status">프로필을 저장했습니다. <Link to={`/reporter/${reporter.username}`}>공개 프로필 보기 ↗</Link></div>}
      <button disabled={busy} className="desk-action">{busy ? "처리 중…" : "프로필 저장"}</button>
    </form>
    <PrivacyNotice />
    <section className="desk-section"><h2>비밀번호 변경</h2><PasswordForm /></section>
  </main>;
}
