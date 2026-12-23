import { sanitizeHtml } from "./sanitizeHtml";

function parse(html) {
  const root = document.createElement("div");
  root.innerHTML = sanitizeHtml(html);
  return root;
}

test.each(["/\t/evil.com", "/&#10;/evil.com", "/\r\\evil.com", "java&#9;script:bad()"])(
  "strips unsafe links after normalizing control characters in %p",
  href => expect(parse(`<a href="${href}">링크</a>`).querySelector("a").hasAttribute("href")).toBe(false)
);

test("keeps centered text and emits the normalized local URL", () => {
  const link = parse('<div class="article-center"><a href="/post/1&#10;2">기사</a></div>')
    .querySelector(".article-center a");
  expect(link.getAttribute("href")).toBe("/post/12");
});

test("retains article layout and safe links but strips active content and arbitrary styles", () => {
  const root = parse(`
    <script>alert(1)</script><svg onload="bad()"></svg><form><input /></form>
    <p class="article-lead d-none" style="display:none"><mark>내용</mark></p>
    <figure><img src="https://cdn.test/a.webp" onerror="bad()"><figcaption>사진</figcaption></figure>
    <img src="data:text/html,evil"><a href="jav&#x61;script:bad()">bad</a>
    <a href="https://example.org" onclick="bad()">safe</a>
    <div class="article-table"><table><tr><td colspan="2">표</td></tr></table></div>
  `);
  expect(root.querySelector("script,svg,form,input,[style],[onclick],[onerror],.d-none")).toBeNull();
  expect(root.querySelector(".article-lead mark").textContent).toBe("내용");
  expect(root.querySelectorAll("img")).toHaveLength(1);
  expect(root.querySelector("figure img").getAttribute("loading")).toBe("lazy");
  expect(root.querySelector(".article-table td").colSpan).toBe(2);
  expect(root.querySelector("a").hasAttribute("href")).toBe(false);
  expect(root.querySelector("a[href]").rel).toBe("noopener noreferrer");
});

test.each([
  "https://www.youtube.com/embed/Video-123?start=3",
  "https://www.youtube-nocookie.com/embed/x_y",
  "https://www.google.com/maps/embed?pb=123",
])("keeps the trusted embed %s without active attributes", src => {
  const frame = parse(`<div class="article-embed"><iframe src="${src}" srcdoc="bad" onload="bad()"></iframe></div>`)
    .querySelector(".article-embed iframe");
  expect(frame.getAttribute("src")).toBe(src);
  expect(frame.hasAttribute("srcdoc")).toBe(false);
  expect(frame.hasAttribute("onload")).toBe(false);
});

test.each([
  "", "jav&#x61;script:alert(1)", "//www.youtube.com/embed/video", "http://www.youtube.com/embed/video",
  "https://www.youtube.com.evil.test/embed/video", "https://evil.test@www.youtube.com/embed/video",
  "https://www.youtube.com:8443/embed/video", "https://www.youtube.com/watch?v=video",
  "https://www.youtube.com/embed/../evil", "https://www.google.com/maps/embedder",
  "https://www.google.com/url?next=/maps/embed",
])("drops untrusted iframe %s entirely", src => {
  expect(parse(`<iframe src="${src}"></iframe>`).querySelector("iframe")).toBeNull();
});
