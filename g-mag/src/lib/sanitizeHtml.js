const createDOMPurify = require("dompurify");

const allowedTags = [
  "p", "h2", "h3", "strong", "em", "u", "s", "mark", "sup", "sub", "blockquote",
  "ul", "ol", "li", "hr", "br", "a", "figure", "figcaption", "img", "table",
  "caption", "thead", "tbody", "tr", "th", "td", "div", "span", "iframe",
];
const classes = new Set([
  "article-lead", "article-caption", "article-photo-pair", "article-embed",
  "article-table", "article-tip", "education-table", "d-xl-none", "article-center", "article-photo-row",
]);

function isTrustedEmbed(src) {
  try {
    const url = new URL(src);
    if (url.username || url.password || !src.startsWith(url.origin + "/")) return false;
    if (url.origin === "https://www.google.com") return url.pathname === "/maps/embed";
    return ["https://www.youtube.com", "https://www.youtube-nocookie.com"].includes(url.origin)
      && /^\/embed\/[A-Za-z0-9_-]+$/.test(url.pathname);
  } catch {
    return false;
  }
}

// The migration and browser each use their own DOM and isolated hook set.
function createArticleSanitizer(domWindow) {
  const purifier = createDOMPurify(domWindow);
  purifier.addHook("afterSanitizeAttributes", (node) => {
    if (!node.tagName) return;
    if (node.hasAttribute("class")) {
      const keep = [...node.classList].filter(name => classes.has(name));
      if (keep.length) node.setAttribute("class", keep.join(" "));
      else node.removeAttribute("class");
    }
    if (node.tagName === "IFRAME") {
      if (!isTrustedEmbed(node.getAttribute("src"))) {
        node.remove();
        return;
      }
      node.textContent = "";
      node.setAttribute("loading", "lazy");
      node.setAttribute("allowfullscreen", "");
      node.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    }
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src");
      if (!src || !/^(https?:\/\/|\/(?!\/))/i.test(src)) node.remove();
      else node.setAttribute("loading", "lazy");
    }
    if (node.tagName === "A" && node.hasAttribute("href")) {
      // Validate and emit the same value, including when tabs or line breaks
      // separate the slashes of a protocol-relative URL.
      const href = node.getAttribute("href").replace(/\p{Cc}/gu, "").trim();
      node.setAttribute("href", href);
      if (/^https?:\/\//i.test(href)) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      } else if (!/^(mailto:|tel:|#|\/(?![\\/]))/i.test(href)) {
        node.removeAttribute("href");
      }
    }
  });
  return html => purifier.sanitize(html || "", {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: ["class", "href", "src", "alt", "title", "colspan", "rowspan", "scope", "start", "role", "tabindex"],
    ALLOW_DATA_ATTR: false,
  });
}

let browserSanitizer;
function sanitizeHtml(html) {
  if (!browserSanitizer) browserSanitizer = createArticleSanitizer(window);
  return browserSanitizer(html);
}

module.exports = { sanitizeHtml, createArticleSanitizer, isTrustedEmbed };
