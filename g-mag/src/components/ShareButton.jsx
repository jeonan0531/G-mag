import { useState } from "react";
import { trackEvent } from "../analytics";

export default function ShareButton() {
  const [message, setMessage] = useState("");

  async function copyLink() {
    const { origin, pathname } = window.location;
    setMessage("");
    try {
      await navigator.clipboard.writeText(origin + pathname);
    } catch {
      setMessage("주소를 복사하지 못했습니다. 주소창에서 직접 복사해 주세요.");
      return;
    }
    setMessage("기사 주소를 복사했습니다.");
    trackEvent("article_share", { method: "copy_link", article_path: pathname });
  }

  return <div className="article-share">
    <button type="button" onClick={copyLink}>
      <i className="fas fa-link" aria-hidden="true" />
      기사 링크 복사
    </button>
    {message && <span role="status">{message}</span>}
  </div>;
}
