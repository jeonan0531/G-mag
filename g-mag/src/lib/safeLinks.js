// Reject characters the URL parser silently strips or treats as slashes.
export function safeLink(value) {
  return checkedLink(value, false);
}

// Article archives contain HTTP citations. Profile links remain HTTPS/mailto only.
export function articleLink(value) {
  return checkedLink(value, true);
}

function checkedLink(value, allowHttp) {
  if (typeof value !== "string" || /[\\\s\p{Cc}]/u.test(value)) return null;
  if (!/^https?:\/\/[^/]/i.test(value) && !/^mailto:[^/?#@]+@[^/?#@]+(?:\?[^#]*)?$/i.test(value)) return null;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || (allowHttp && url.protocol === "http:")) &&
        url.hostname && !url.username && !url.password) return url.href;
    if (url.protocol === "mailto:" && !/%0[ad]/i.test(value)) return url.href;
  } catch {
    return null;
  }
  return null;
}

export function validateLinks(links) {
  const entries = Object.entries(links).filter(([, value]) => value !== "");
  return Object.fromEntries(entries.map(([label, value]) => {
    const bareEmail = label === "email" && typeof value === "string" && /^[^\s@:/?#]+@[^\s@:/?#]+$/.test(value);
    const url = safeLink(bareEmail ? "mailto:" + value : value);
    if (label === "email" && !url?.startsWith("mailto:")) {
      throw new Error("이메일 주소를 확인해 주세요.");
    }
    if (!url) throw new Error("링크는 https:// 또는 mailto:로 시작하는 유효한 주소를 입력해 주세요.");
    return [label, url];
  }));
}

export function avatarSource(value) {
  if (!value) return null;
  const url = safeLink(value);
  if (url?.startsWith("https:")) return url;
  // Local Supabase Storage runs on HTTP during development.
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(value) ? value : null;
}
