import { Extension, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import Superscript from "@tiptap/extension-superscript";
import Subscript from "@tiptap/extension-subscript";
import Link from "@tiptap/extension-link";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Placeholder from "@tiptap/extension-placeholder";
import { articleLink } from "./safeLinks";
import { isTrustedEmbed } from "./sanitizeHtml";

function imageSource(src) {
  return typeof src === "string" && /^(https?:\/\/|\/(?![\\/]))[^\s]+$/i.test(src) ? src : null;
}

const Figure = Node.create({
  name: "figure",
  group: "block",
  content: "inline*",
  isolating: true,
  defining: true,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { $from } = this.editor.state.selection;
        if ($from.parent.type.name !== this.name) return false;
        return this.editor.commands.insertContentAt($from.after(), { type: "paragraph" });
      },
    };
  },
  addAttributes() {
    return {
      src: { default: null, parseHTML: el => imageSource(el.querySelector("img")?.getAttribute("src")) },
      alt: { default: "", parseHTML: el => el.querySelector("img")?.alt || "" },
    };
  },
  parseHTML() {
    return [{ tag: "figure", getAttrs: el => el.querySelector("img") ? {} : false,
      contentElement: el => el.querySelector("figcaption") || el }];
  },
  renderHTML({ node }) {
    const src = imageSource(node.attrs.src);
    const img = src ? ["img", { src, alt: String(node.attrs.alt || ""), loading: "lazy", contenteditable: "false" }] : ["span"];
    return ["figure", img, ["figcaption", 0]];
  },
});

// No arbitrary iframe attributes are copied from HTML or stored JSON.
export const ArticleEmbed = Node.create({
  name: "articleEmbed",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      src: { default: "" },
      title: { default: "" },
    };
  },
  parseHTML() {
    return [{ tag: "iframe[src]", getAttrs: el => isTrustedEmbed(el.getAttribute("src")) ? {} : false }];
  },
  renderHTML({ node }) {
    const { src, title } = node.attrs;
    if (!isTrustedEmbed(src)) return ["div"];
    return ["div", { class: "article-embed" }, ["iframe", {
      src, title: String(title || "기사 자료"), loading: "lazy", allowfullscreen: "",
      referrerpolicy: "strict-origin-when-cross-origin",
    }]];
  },
});

const ArticleTable = Table.extend({
  addAttributes() {
    return { caption: { default: "", parseHTML: el => el.caption?.textContent || "", rendered: false } };
  },
  parseHTML() {
    return [{ tag: "table" }, { tag: "caption", ignore: true }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const caption = node.attrs.caption ? [["caption", String(node.attrs.caption)]] : [];
    return ["div", { class: "article-table" }, ["table", HTMLAttributes, ...caption, ["tbody", 0]]];
  },
});

const Layout = Node.create({
  name: "articleLayout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML() {
    return ["article-center", "article-photo-pair", "article-tip", "article-photo-row"]
      .map(name => ({ tag: "div." + name }));
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", HTMLAttributes, 0];
  },
});

const LegacyStyles = Extension.create({
  name: "legacyStyles",
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading", "articleLayout", "table"],
      attributes: { class: { default: null, renderHTML: attrs => {
        const names = String(attrs.class || "").split(" ").filter(name =>
          /^(article-(center|photo-pair|photo-row|lead|caption|tip)|education-table|d-xl-none)$/.test(name));
        return names.length ? { class: names.join(" ") } : {};
      } } },
    }];
  },
});

export function editorExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false }),
    Underline, Highlight, Superscript, Subscript, Figure, ArticleEmbed, Layout, LegacyStyles,
    Link.configure({ openOnClick: false, autolink: false, linkOnPaste: false,
      isAllowedUri: url => Boolean(articleLink(url)), HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" } }),
    ArticleTable, TableRow, TableHeader, TableCell,
    Placeholder.configure({ placeholder: ({ node }) => node.type.name === "paragraph" ? "이곳에 기사를 작성하세요…" : "" }),
  ];
}
