const EMAIL_SUFFIX = "@gmag.local";

function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validateUsername(value) {
  return /^[a-z0-9][a-z0-9_-]{2,31}$/.test(normalizeUsername(value));
}

function usernameToEmail(value) {
  if (!validateUsername(value)) {
    throw new Error("아이디는 영문 또는 숫자로 시작하는 3~32자 영문, 숫자, _, - 조합이어야 합니다.");
  }
  return normalizeUsername(value) + EMAIL_SUFFIX;
}

function isGmagEmail(value) {
  if (typeof value !== "string") return false;
  const email = value.trim().toLowerCase();
  if (!email.endsWith(EMAIL_SUFFIX)) return false;
  const username = email.slice(0, -EMAIL_SUFFIX.length);
  return username === username.trim() && validateUsername(username);
}

// Shared by CRA and the Node CLI without a separate transpilation step.
module.exports = { normalizeUsername, validateUsername, usernameToEmail, isGmagEmail };
