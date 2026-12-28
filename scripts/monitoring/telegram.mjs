export function escapeHtml(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function splitTelegramMessage(text, maxLength = 4000) {
  return splitMessage(text, maxLength, true);
}

function splitMessage(text, maxLength, html) {
  if (!Number.isSafeInteger(maxLength) || maxLength < 1) {
    throw new Error("분할 길이는 양의 정수여야 합니다.");
  }
  if (!text.trim()) return [];
  if (text.length <= maxLength) return [text];
  // 태그·엔티티·유니코드 문자는 각각 한 단위로 취급한다.
  const tokens = html ? /<(\/?)([a-z][\w-]*)(?:\s[^>]*)?>|&(?:amp|lt|gt|quot|#\d+|#x[\da-f]+);|./giu : /./gu;
  const chunks = [];
  const tags = [];
  let chunk = "";
  let closing = "";
  let hasText = false;
  function flush() {
    if (hasText) chunks.push(chunk + closing);
    chunk = tags.join("");
    hasText = false;
  }
  for (const line of text.split(/\r?\n/)) {
    if (hasText && chunk.length + 1 + line.length + closing.length > maxLength) flush();
    if (hasText) chunk += "\n";
    for (const [token, end, name] of line.matchAll(tokens)) {
      if (end && closing.startsWith(token)) {
        tags.pop();
        closing = closing.slice(token.length);
        chunk += token;
        continue;
      }
      // 청크 경계에서 열린 태그를 닫고 다음 청크에서 다시 연다.
      const suffix = name && !end ? `</${name}>` : "";
      const required = token.length + suffix.length + closing.length;
      if (chunk.length + required > maxLength) flush();
      if (chunk.length + required > maxLength) throw new Error("분할 길이가 너무 작습니다.");
      if (suffix) {
        tags.push(token);
        closing = suffix + closing;
      } else if (token.trim()) {
        hasText = true;
      }
      chunk += token;
    }
  }
  flush();
  return chunks;
}

export function validateTelegramConfig({ botToken, chatId }) {
  if (typeof botToken !== "string" || !/^[1-9]\d*:[\w-]+$/.test(botToken)) {
    throw new Error("TELEGRAM_BOT_TOKEN 설정을 확인하세요.");
  }
  if (!/^-?[1-9]\d*$/.test(chatId) || !Number.isSafeInteger(Number(chatId))) {
    throw new Error("TELEGRAM_CHAT_ID에 숫자 ID를 설정하세요.");
  }
}

async function postTelegram({ botToken, method, body, label, timeoutMs, fetchImpl }) {
  let status;
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      // multipart 경계 문자열은 fetch가 생성한다.
      ...(body instanceof FormData ? { body } : {
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }),
    });
    status = response.status;
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.ok !== true || !Number.isInteger(data.result?.message_id)) throw new Error();
    return data.result.message_id;
  } catch {
    // 원본 오류에는 토큰이 포함된 요청 URL이 들어갈 수 있다.
    const http = Number.isInteger(status) ? ` (HTTP ${status})` : "";
    throw new Error(`텔레그램 ${label} 전송 실패${http}`);
  }
}

export async function sendTelegramDocument({
  botToken, chatId, filename, content, contentType = "text/html; charset=utf-8",
  caption, parseMode = "HTML", timeoutMs = 20000, fetchImpl = fetch,
}) {
  validateTelegramConfig({ botToken, chatId });
  const name = typeof filename === "string" ? filename.split(/[\\/]/).at(-1).trim() : "";
  if (!name || /^\.+$/.test(name) || /[\x00-\x1f\x7f<>:"|?*]/.test(name) || Buffer.byteLength(name) > 255) {
    throw new Error("텔레그램 첨부 파일명을 확인하세요.");
  }
  const body = new FormData();
  try {
    const file = new Blob([content], { type: contentType });
    if (content == null || !file.size) throw new Error();
    body.set("chat_id", String(chatId));
    body.set("document", file, name);
    if (caption?.trim()) {
      const [first] = splitMessage(caption, 1024, parseMode?.toUpperCase() === "HTML");
      body.set("caption", first);
      if (parseMode) body.set("parse_mode", parseMode);
    }
  } catch {
    throw new Error("텔레그램 첨부 파일과 설명을 확인하세요.");
  }
  const messageId = await postTelegram({ botToken, method: "sendDocument", body, label: "파일", timeoutMs, fetchImpl });
  return { ok: true, messageId };
}

export async function sendTelegramMessage({
  botToken, chatId, text, parseMode = "HTML", disableWebPagePreview = true,
  timeoutMs = 15000, fetchImpl = fetch,
}) {
  validateTelegramConfig({ botToken, chatId });
  if (typeof text !== "string" || !text.trim()) throw new Error("텔레그램 메시지가 비어 있습니다.");
  const messageIds = [];
  const chunks = splitMessage(text, 4000, parseMode?.toUpperCase() === "HTML");
  if (!chunks.length) throw new Error("텔레그램 메시지가 비어 있습니다.");
  for (const chunk of chunks) {
    messageIds.push(await postTelegram({
      botToken, method: "sendMessage", label: `${messageIds.length + 1}번째 메시지`, timeoutMs, fetchImpl,
      body: {
        chat_id: chatId, text: chunk, parse_mode: parseMode,
        link_preview_options: { is_disabled: disableWebPagePreview },
      },
    }));
  }
  return { ok: true, chunksSent: messageIds.length, messageIds };
}
