export const DEFAULT_PUBLIC_PATHS = ["/", "/postlist", "/reporters", "/about", "/exchange", "/memoir", "/quiz"];
export const DEFAULT_BASE_URL = "https://g-mag.netlify.app";

export function siteOrigin(baseUrl) {
  const url = URL.parse(baseUrl);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("SITE_BASE_URL에 사이트의 HTTP 또는 HTTPS 기본 주소를 설정하세요.");
  }
  return url.origin;
}

async function checkPage(response) {
  if (response.status !== 200) {
    await response.body?.cancel();
    return { code: "HTTP_ERROR", message: `HTTP ${response.status}` };
  }
  const html = await response.text();
  if (!html.trim()) return { code: "EMPTY_HTML", message: "HTML 본문이 비어 있습니다." };
  if (!/<div\b[^>]*\sid\s*=\s*(?:"root"|'root'|root(?=[\s>]))/i.test(html)) {
    return { code: "MISSING_ROOT", message: "앱 루트 요소가 없습니다." };
  }
}

async function checkImage(response) {
  const type = response.headers?.get("content-type");
  // Range를 무시하고 전체 파일을 보내는 서버에서도 본문 다운로드를 중단한다.
  await response.body?.cancel();
  if (![200, 206].includes(response.status)) {
    return { code: "IMAGE_HTTP_ERROR", message: `이미지 HTTP ${response.status}` };
  }
  if ((type && !/^image\//i.test(type)) || response.headers?.get("content-length") === "0") {
    return { code: "INVALID_IMAGE", message: "유효한 이미지 응답이 아닙니다." };
  }
}

export async function runSiteHealthCheck({
  baseUrl = DEFAULT_BASE_URL, paths = DEFAULT_PUBLIC_PATHS, sampleArticlePaths = [], sampleImageUrls = [],
  slowThresholdMs = 3000, timeoutMs = 10000, fetchImpl = fetch,
} = {}) {
  const origin = siteOrigin(baseUrl);
  const checkedAt = new Date().toISOString();

  async function check(input, image) {
    const start = performance.now();
    const url = URL.parse(input, origin);
    let target = "잘못된 주소";
    let status = null;
    let failure;
    try {
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password ||
          (!image && url.origin !== origin)) {
        throw new Error();
      }
      // 서명된 URL의 쿼리와 프래그먼트는 결과와 알림에서 제외한다.
      target = url.origin === origin ? url.pathname : url.origin + url.pathname;
      let response = await fetchImpl(url.href, {
        method: image ? "HEAD" : "GET", signal: AbortSignal.timeout(timeoutMs),
      });
      if (image && [405, 501].includes(response.status)) {
        await response.body?.cancel();
        response = await fetchImpl(url.href, {
          method: "GET", headers: { Range: "bytes=0-0" }, signal: AbortSignal.timeout(timeoutMs),
        });
      }
      status = response.status;
      failure = await (image ? checkImage(response) : checkPage(response));
    } catch (error) {
      failure = error?.name === "TimeoutError"
        ? { code: "TIMEOUT", message: "요청 시간이 초과되었습니다." }
        : { code: "NETWORK_ERROR", message: "요청을 완료하지 못했습니다." };
    }
    const latencyMs = Math.round(performance.now() - start);
    const result = { target, status, latencyMs, ok: !failure };
    if (failure) {
      result.issue = { severity: "critical", target, ...failure };
    } else if (latencyMs > slowThresholdMs) {
      result.issue = { severity: "warn", code: "SLOW_RESPONSE", target, message: `응답 지연 ${latencyMs}ms` };
    }
    return result;
  }

  const results = await Promise.all([...paths, ...sampleArticlePaths].map((path) => check(path, false)));
  const imageResults = await Promise.all(sampleImageUrls.map((url) => check(url, true)));
  const all = [...results, ...imageResults];
  const issues = all.map((result) => result.issue).filter(Boolean);
  const failed = all.filter((result) => !result.ok).length;
  const totalLatency = all.reduce((sum, result) => sum + result.latencyMs, 0);
  return {
    ok: failed === 0, checkedAt, baseUrl: origin,
    summary: {
      total: all.length, passed: all.length - failed, failed,
      warnings: issues.filter((issue) => issue.severity === "warn").length,
      avgLatencyMs: all.length ? Math.round(totalLatency / all.length) : 0,
    },
    results, imageResults, issues,
  };
}
