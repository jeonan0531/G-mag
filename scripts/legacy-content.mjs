import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import identity from "../g-mag/src/lib/authIdentity.js";
import legacy from "../g-mag/src/lib/legacyUsername.js";
import sanitizer from "../g-mag/src/lib/sanitizeHtml.js";
import formatting from "../g-mag/src/lib/articleFormatting.js";

export const requireApp = createRequire(new URL("../g-mag/package.json", import.meta.url));
const { build } = requireApp("esbuild");
const { JSDOM } = requireApp("jsdom");
const sharp = requireApp("sharp");
const pages = fileURLToPath(new URL("../g-mag/src/pages/", import.meta.url));
const meta = requireApp("./src/articleMeta.json");
const imagePattern = /\.(png|jpe?g|webp)$/i;
const embedCounts = { "박보현/7": 3, "이주현/1": 2, "이주현/3": 3 };
const restoredPairCounts = { "전우빈/6": 10, "전우빈/8": 4, "윤아라/2": 2, "이지혁/2": 1 };

// Compile only the registered local JSX. Both require() and default imports
// resolve to filenames, so rendering also evaluates JSX expressions and URLs.
async function loadSources() {
  const keys = Object.keys(meta.articles);
  assert.equal(keys.length, 64);
  assert(!keys.includes("이군호/1"));
  const imports = keys.map((key, i) => `import C${i} from "./${key}/Content.jsx";`);
  const { outputFiles } = await build({
    stdin: {
      resolveDir: pages,
      contents: [
        'export { default as posts } from "./reporters.jsx";',
        'export { articleDirectory, articleUrl } from "../articlePaths.js";',
        ...imports,
        `export const bodies = [${keys.map((_, i) => "C" + i)}];`,
      ].join("\n"),
    },
    bundle: true, write: false, format: "esm", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "local-images",
      setup(builder) {
        builder.onLoad({ filter: imagePattern }, ({ path }) => ({
          contents: basename(path), loader: "text",
        }));
      },
    }],
  });
  const source = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const directories = source.posts.map(source.articleDirectory);
  assert.deepEqual([...directories].sort(), [...keys].sort(), "등록 기사와 articleMeta.json 불일치");
  return { ...source, components: new Map(keys.map((key, i) => [key, source.bodies[i]])) };
}

function wrap(node, tag, className) {
  const parent = node.ownerDocument.createElement(tag);
  if (className) parent.className = className;
  node.replaceWith(parent);
  parent.append(node);
}

function normalizeBody(document, sanitize, directory, html, imageUrl) {
  const root = document.createElement("div");
  root.innerHTML = html;
  // <q> supplies its punctuation through browser styles, not textContent.
  for (const quote of root.querySelectorAll("q")) {
    quote.prepend("“");
    quote.append("”");
  }
  const text = root.textContent.replace(/\s/g, "");
  const images = root.querySelectorAll("img");
  const frames = root.querySelectorAll("iframe");
  const existingPairs = root.querySelectorAll(".article-photo-pair").length;
  for (const node of root.querySelectorAll("center, [style]")) {
    if (node.matches("center") || node.style.textAlign === "center") node.classList.add("article-center");
  }
  // Only pair direct siblings. A flex row may also contain separately captioned blocks.
  for (const container of root.querySelectorAll("td, div[style]")) {
    if (!container.matches("td") && container.style.display !== "flex") continue;
    const children = [...container.children];
    if (children.length !== 2 || !children.every(child => child.matches("img")) || container.textContent.trim()) continue;
    const pair = document.createElement("div");
    pair.className = "article-photo-pair";
    pair.append(...children);
    container.append(pair);
    (container.closest("table") || container).classList.add("article-photo-row");
  }
  assert.equal(frames.length, embedCounts[directory] ?? 0, directory + " 임베드 수");
  const replacements = { makr: "mark", b: "strong", center: "div", h4: "h3", h5: "h3", aside: "div", q: "span" };
  for (const node of root.querySelectorAll(Object.keys(replacements).join(","))) {
    const element = document.createElement(replacements[node.localName]);
    if (node.className) element.className = node.className;
    element.append(...node.childNodes);
    node.replaceWith(element);
  }
  for (const node of root.querySelectorAll("article")) node.replaceWith(...node.childNodes);
  formatting.normalizeLegacyFormatting(root);
  for (const node of root.querySelectorAll("span[style]")) {
    if (node.style.fontStyle === "italic") wrap(node, "em");
  }
  for (const img of images) {
    img.setAttribute("src", imageUrl(img.getAttribute("src")));
    if (!img.hasAttribute("alt")) img.setAttribute("alt", "");
    if (!img.closest("figure")) {
      const parent = img.parentElement;
      if (parent.matches("p") && !parent.textContent.trim() && parent.children.length === 1) parent.replaceWith(img);
      wrap(img, "figure");
    }
  }
  for (const table of root.querySelectorAll("table")) {
    if (!table.closest(".article-table")) wrap(table, "div", "article-table");
  }
  for (const frame of frames) {
    assert(sanitizer.isTrustedEmbed(frame.getAttribute("src")), directory + " 임베드 URL");
    if (frame.parentElement.matches("div") && frame.parentElement.children.length === 1) {
      frame.parentElement.className = "article-embed";
    } else wrap(frame, "div", "article-embed");
  }

  // Reparse block elements moved outside inline wrappers before removing empty paragraphs.
  root.innerHTML = sanitize(root.innerHTML);
  for (const p of root.querySelectorAll("p")) {
    if (!p.textContent.trim() && !p.querySelector("img,iframe")) p.remove();
  }
  assert(text && root.textContent.replace(/\s/g, "") === text, directory + " 본문 텍스트 불일치");
  assert.equal(root.querySelectorAll('figure img[loading="lazy"]').length, images.length, directory + " 이미지 수");
  assert.equal(root.querySelectorAll(".article-embed > iframe").length, frames.length, directory + " 임베드 손실");
  const pairs = root.querySelectorAll(".article-photo-pair");
  for (const pair of pairs) {
    assert.equal(pair.querySelectorAll(":scope > figure > img").length, 2, directory + " 사진 쌍 구조 오류");
  }
  const restoredPairs = pairs.length - existingPairs;
  assert.equal(restoredPairs, restoredPairCounts[directory] ?? 0, directory + " 사진 쌍 복원 수");
  assert(!root.querySelector("center,makr,h5,[style],[sizes]"));
  return { html: root.innerHTML, embeds: frames.length, images: images.length, restoredPairs, existingPairs };
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function reporterFor(name) {
  // Stable UUIDv8 survives later changes to the login username via link-legacy.
  const key = digest("gmag-reporter/" + name);
  const id = [key.slice(0, 8), key.slice(8, 12), "8" + key.slice(13, 16),
    "a" + key.slice(17, 20), key.slice(20, 32)].join("-");
  const username = legacy.legacyUsername(name);
  assert(identity.validateUsername(username), name + " 아이디 형식 오류");
  return { id, name, username, cohorts: [] };
}

export async function prepareLegacy(publicUrl) {
  const { posts, components, articleDirectory, articleUrl } = await loadSources();
  const { renderToStaticMarkup } = requireApp("react-dom/server");
  const { window } = new JSDOM("");
  const sanitize = sanitizer.createArticleSanitizer(window);
  const profiles = new Map();
  const assets = new Map();
  const articles = [];
  const categories = new Set(meta.categories.map(c => c.id));
  let embeds = 0, bodyImages = 0, folderImages = 0;
  let restoredPairs = 0, existingPairs = 0;

  // Insert oldest first so descending generated IDs preserve the original tie order.
  for (const post of [...posts].reverse()) {
    const directory = articleDirectory(post);
    const folder = join(pages, directory);
    const { category, tags } = meta.articles[directory];
    assert.equal(decodeURIComponent(articleUrl(post)), "/post/" + directory);
    assert(post.title.trim() && categories.has(category), directory + " 제목/분야 오류");
    assert.equal(new Date(post.date).toISOString().slice(0, 10), post.date, directory + " 날짜 오류");
    assert(tags.length >= 1 && tags.length <= 5 && new Set(tags).size === tags.length
      && tags.every(tag => /^[^#\s]+$/.test(tag)), directory + " 태그 오류");

    const profile = profiles.get(post.reporter) ?? reporterFor(post.reporter);
    profiles.set(post.reporter, profile);
    const cohort = post.cohort ?? "기존";
    if (!profile.cohorts.includes(cohort)) profile.cohorts.push(cohort);
    const files = readdirSync(folder).filter(name => imagePattern.test(name));
    folderImages += files.length;
    function imageUrl(name) {
      assert(files.includes(name), `누락 이미지: ${directory}/${name}`);
      const path = join(folder, name);
      if (!assets.has(path)) {
        const bytes = readFileSync(path);
        const key = `legacy/${profile.username}/${digest(directory + "/" + name).slice(0, 16)}-${digest(bytes).slice(0, 16)}.webp`;
        assets.set(path, { path, directory, key, url: publicUrl(key), size: bytes.length });
      }
      return assets.get(path).url;
    }
    const body = normalizeBody(window.document, sanitize, directory,
      renderToStaticMarkup(components.get(directory)()), imageUrl);
    embeds += body.embeds;
    bodyImages += body.images;
    restoredPairs += body.restoredPairs;
    existingPairs += body.existingPairs;
    articles.push({
      reporter_id: profile.id, cohort: post.cohort ?? null, title: post.title,
      published_at: post.date, status: "published", category_id: category, tags,
      cover_image_url: imageUrl("배경.png"),
      thumbnail_image_url: existsSync(join(folder, "미리보기.png")) ? imageUrl("미리보기.png") : null,
      content_html: body.html, legacy_directory: directory,
    });
  }
  window.close();
  assert.equal(new Set([...assets.values()].map(asset => asset.key)).size, assets.size);
  assert.equal(meta.series.length, 2);
  const series = meta.series.map(group => {
    assert(group.length > 1 && group.every(key => components.has(key)) && new Set(group).size === group.length);
    // Negative keys are reserved for imports, outside the positive identity sequence.
    const id = -parseInt(digest("gmag-series/" + group[0]).slice(0, 12), 16);
    return { id, title: articles.find(row => row.legacy_directory === group[0]).title, group };
  });
  assert.equal(new Set(series.map(item => item.id)).size, series.length);
  console.log(`기사 ${articles.length}편 (4기 ${articles.filter(row => row.cohort === "4기").length}편), 기자 ${profiles.size}명, 연작 ${series.length}개`);
  console.log(`본문 이미지 ${bodyImages}회, 이관 파일 ${assets.size}개, 미참조 파일 ${folderImages - assets.size}개 제외, 임베드 ${embeds}개`);
  console.log(`article-photo-pair 사진 쌍 복원 ${restoredPairs}곳, 기존 ${existingPairs}곳 유지`);
  return { reporters: [...profiles.values()], articles, series, assets: [...assets.values()] };
}

export async function compressAsset(asset) {
  const { data, info } = await sharp(asset.path).rotate().resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  assert(info.format === "webp" && info.width <= 1600 && data.length <= 5 * 1024 * 1024, asset.path);
  return data;
}
