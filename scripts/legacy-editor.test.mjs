import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { prepareLegacy, requireApp } from "./legacy-content.mjs";
import sanitizer from "../g-mag/src/lib/sanitizeHtml.js";

const { JSDOM } = requireApp("jsdom");

// Bundle the same extension list as CRA, including the real Tiptap parser/serializer.
async function loadEditor() {
  const { outputFiles } = await requireApp("esbuild").build({
    stdin: {
      resolveDir: fileURLToPath(new URL("../g-mag/src/lib/", import.meta.url)),
      contents: 'export { Editor } from "@tiptap/core"; export { editorExtensions } from "./editorExtensions";',
    },
    bundle: true, write: false, format: "esm", define: { "process.env.NODE_ENV": '"production"' },
  });
  return import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
}

function formatting(root) {
  // Offsets are relative to non-whitespace text, so merging two adjacent
  // equivalent marks is fine, but moving a highlight to another phrase is not.
  const text = node => node.textContent.replace(/\s/g, "");
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  const ranges = [];
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = text(node).length;
    if (length && node.parentElement.closest("mark")) {
      if (ranges.at(-1)?.[1] === offset) ranges.at(-1)[1] += length;
      else ranges.push([offset, offset + length]);
    }
    offset += length;
  }
  return {
    text: text(root), ranges,
    headings: [...root.querySelectorAll("h2,h3")].map(el => [el.localName, text(el), !!el.closest(".article-center")]),
    links: [...root.querySelectorAll("a[href]")].map(el => [el.getAttribute("href"), text(el)]),
    media: [...root.querySelectorAll("img,iframe")].map(el => [el.localName, el.getAttribute("src")]),
  };
}

test("all 64 articles retain highlight ranges, headings, links and media through Tiptap JSON", async t => {
  const { articles } = await prepareLegacy(key => "https://images.example.org/" + key);
  assert.equal(articles.length, 64);
  const { window } = new JSDOM("", { pretendToBeVisual: true });
  for (const name of ["window", "document", "Node", "HTMLElement", "Element", "MutationObserver", "DOMParser", "getComputedStyle"]) {
    globalThis[name] = window[name];
  }
  const { Editor, editorExtensions } = await loadEditor();
  const editor = new Editor({ extensions: editorExtensions() });
  t.after(() => { editor.destroy(); window.close(); });
  const sanitize = sanitizer.createArticleSanitizer(window);
  const root = window.document.createElement("article");
  for (const { content_html: html, legacy_directory: key } of articles) {
    root.innerHTML = html;
    const before = formatting(root);
    if (key === "전우빈/4") {
      assert.equal(root.querySelectorAll("mark > a").length, 7);
      assert.equal(root.querySelector("mark p, mark mark"), null);
      assert.equal(before.ranges.length, 7);
    }
    if (key === "박다연/3") {
      assert.equal(root.querySelectorAll("h2.article-center").length, 4);
      assert.equal(root.querySelector("h2 div"), null);
    }
    if (key === "전우빈/2") assert(before.links.some(([url]) => url === "http://spaceipsum.com/"));
    editor.commands.setContent(html);
    editor.commands.setContent(editor.getJSON());
    root.innerHTML = sanitize(editor.getHTML());
    const after = formatting(root);
    for (const field of Object.keys(before)) assert.deepEqual(after[field], before[field], key + " " + field);
  }
});
