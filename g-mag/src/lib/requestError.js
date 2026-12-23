export function requestError(error, fallback = "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.") {
  const message = error?.message || String(error || "");
  if (/failed to fetch|network|fetch failed|load failed|offline|timeout|timed out|연결/i.test(message)) {
    return "네트워크 연결을 확인한 뒤 다시 시도해 주세요.";
  }
  if (error?.code === "42501" || error?.code === "PGRST116") {
    return "기사를 찾을 수 없거나 변경 권한이 없습니다.";
  }
  return /[가-힣]/.test(message) ? message : fallback;
}
