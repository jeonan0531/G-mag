// Plain-text helpers for article HTML. DOMParser documents are inert: scripts
// never run and images are never requested, so the raw HTML is safe to read.
const LEAD_MIN = 90;
const LEAD_MAX = 260;

function parse(html) {
  const { body } = new DOMParser().parseFromString(html || "", "text/html");
  body.querySelectorAll("script, style").forEach(node => node.remove());
  return body;
}

const clean = node => node.textContent.replace(/\s+/g, " ").trim();

// The first paragraph. Openings of a single short line also borrow what follows them.
export function leadText(html) {
  const body = parse(html);
  body.querySelectorAll("figure, table, h2, h3, sup, .article-caption").forEach(node => node.remove());
  body.querySelectorAll("br").forEach(node => node.replaceWith(" "));
  const paragraphs = [...body.querySelectorAll("p")].map(clean).filter(Boolean);
  let lead = "";
  for (const text of paragraphs.length ? paragraphs : [clean(body)]) {
    lead = lead ? `${lead} ${text}` : text;
    if (lead.length >= LEAD_MIN) break;
  }
  return lead.length > LEAD_MAX ? `${lead.slice(0, LEAD_MAX).trimEnd()}…` : lead;
}

// About 500 characters a minute, whitespace excluded. Null when there is no body to measure.
export function readingMinutes(html) {
  const length = parse(html).textContent.replace(/\s+/g, "").length;
  return length ? Math.max(1, Math.round(length / 500)) : null;
}
