const OPT_OUT_KEY = "gmag-ga-opt-out";

let initialized = false;
let previousPageLocation = null;
let leftPublicPage = false;

// Keep the last public referrer, but count a return from the studio as a visit.
export function markPrivateNavigation() {
  leftPublicPage = true;
}

// Opening the site once with ?ga=off excludes this browser; ?ga=on includes it again.
// pagePath is null for custom events: they only read the stored choice and never re-apply ?ga=.
function isOptedOut(pagePath) {
  const choice = pagePath === null ? null : new URL(pagePath, window.location.origin).searchParams.get("ga");
  try {
    if (choice === "off") {
      localStorage.setItem(OPT_OUT_KEY, "1");
      window.alert("이 기기는 방문 집계에서 제외됩니다.");
    } else if (choice === "on") {
      localStorage.removeItem(OPT_OUT_KEY);
      window.alert("이 기기를 다시 방문 집계에 포함합니다.");
    }
    return localStorage.getItem(OPT_OUT_KEY) !== null;
  } catch {
    if (choice === "off" || choice === "on") {
      window.alert("이 브라우저에는 집계 설정을 저장할 수 없습니다.");
    }
    return false;
  }
}

function initializeAnalytics(pagePath) {
  const measurementId = process.env.REACT_APP_GA_MEASUREMENT_ID;
  const hostname = process.env.REACT_APP_GA_HOSTNAME;

  // Only collect visits to the production site, never localhost or deploy previews.
  if (
    process.env.NODE_ENV !== "production" ||
    !/^G-[A-Z0-9]+$/.test(measurementId || "") ||
    window.location.hostname !== hostname
  ) {
    return null;
  }

  if (isOptedOut(pagePath)) return null;

  if (!initialized) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function gtag() {
      window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    // History-based page views must also stay disabled in the GA web stream.
    window.gtag("config", measurementId, { send_page_view: false });

    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.appendChild(script);
    initialized = true;
  }

  return measurementId;
}

export function trackPageView({ pagePath, pageTitle }) {
  const measurementId = initializeAnalytics(pagePath);
  if (!measurementId) return;

  const pageLocation = new URL(pagePath, window.location.origin).href;
  // Ignore repeat effects for the current page, but allow revisits after navigation.
  if (!leftPublicPage && pageLocation === previousPageLocation) return;
  leftPublicPage = false;

  window.gtag("event", "page_view", {
    send_to: measurementId,
    page_location: pageLocation,
    page_title: pageTitle,
    page_referrer: previousPageLocation || document.referrer,
  });
  previousPageLocation = pageLocation;
}

// Custom events (category tabs, related-article clicks) follow the same collection rules as page views.
export function trackEvent(name, params) {
  const measurementId = initializeAnalytics(null);
  if (!measurementId) return;

  window.gtag("event", name, { send_to: measurementId, ...params });
}
