import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { editorExtensions } from "../lib/editorExtensions";
import { sanitizeHtml } from "../lib/sanitizeHtml";
import { articleLink } from "../lib/safeLinks";
import { normalizeLegacyFormatting } from "../lib/articleFormatting";
import { compressImage, uploadImage } from "../lib/imageUpload";
import { requestError } from "../lib/requestError";

function editorHtml(html) {
  const template = document.createElement("template");
  template.innerHTML = html || "";
  const root = template.content;
  // Translate Office and Google Docs styles before sanitizing the pasted HTML.
  const tags = { b: "strong", i: "em", h1: "h2", h4: "h3", h5: "h3", h6: "h3" };
  for (const node of root.querySelectorAll("b,i,h1,h4,h5,h6,span[style]")) {
    const { localName, style } = node;
    // Google Docs wraps entire selections in a non-bold <b>, even across paragraphs.
    if ((localName === "b" && /^(normal|[1-5]00)$/i.test(style.fontWeight)) ||
        (localName === "i" && /^normal$/i.test(style.fontStyle))) {
      node.replaceWith(...node.childNodes);
      continue;
    }
    const wrappers = [];
    if (localName === "span") {
      if (/^(bold|[6-9]00)$/i.test(style.fontWeight)) wrappers.push("strong");
      if (/^italic$/i.test(style.fontStyle)) wrappers.push("em");
    } else {
      wrappers.push(tags[localName]);
    }
    if (!wrappers.length) continue;
    let children = [...node.childNodes];
    for (const tag of wrappers) {
      const replacement = document.createElement(tag);
      replacement.append(...children);
      children = [replacement];
    }
    node.replaceWith(...children);
  }
  normalizeLegacyFormatting(root);
  return sanitizeHtml(template.innerHTML);
}

const formatting = [
  ["굵게", "toggleBold", "bold"], ["기울임", "toggleItalic", "italic"],
  ["밑줄", "toggleUnderline", "underline"], ["취소선", "toggleStrike", "strike"],
  ["인용", "toggleBlockquote", "blockquote"], ["글머리 목록", "toggleBulletList", "bulletList"],
  ["번호 목록", "toggleOrderedList", "orderedList"], ["구분선", "setHorizontalRule"],
];
const tableActions = [
  ["행 추가", "addRowAfter"], ["행 삭제", "deleteRow"],
  ["열 추가", "addColumnAfter"], ["열 삭제", "deleteColumn"], ["표 삭제", "deleteTable"],
];

function Toolbar({ editor, onFiles, disabled }) {
  const [link, setLink] = useState(null);
  const [error, setError] = useState("");
  const input = useRef(null);
  const run = (name, ...args) => editor.chain().focus()[name](...args).run();

  function applyLink() {
    const href = articleLink(link.trim());
    if (!href) {
      setError("https://, http:// 또는 mailto: 주소를 입력해 주세요.");
      return;
    }
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
    setLink(null);
  }

  return <fieldset className="editor-tools" aria-label="본문 서식" disabled={disabled}>
    <div className="tool-row">
      <button type="button" onClick={() => run("undo")} disabled={!editor.can().undo()}>실행취소</button>
      <button type="button" onClick={() => run("redo")} disabled={!editor.can().redo()}>다시실행</button>
      <button type="button" aria-pressed={editor.isActive("paragraph")} onClick={() => run("setParagraph")}>본문</button>
      {[2, 3].map(level => <button type="button" key={level} aria-pressed={editor.isActive("heading", { level })}
        onClick={() => run("toggleHeading", { level })}>H{level}</button>)}
      {formatting.map(([label, command, mark]) => <button key={command} type="button"
        aria-pressed={mark ? editor.isActive(mark) : undefined} onClick={() => run(command)}>{label}</button>)}
      <button type="button" aria-pressed={editor.isActive("link")} onClick={() => {
        setError("");
        setLink(link === null ? editor.getAttributes("link").href || "" : null);
      }}>링크</button>
      <button type="button" onClick={() => input.current.click()}>사진 추가</button>
      <input hidden type="file" aria-label="본문 사진" multiple ref={input} accept="image/jpeg,image/png,image/webp"
        onChange={event => { onFiles([...event.target.files]); event.target.value = ""; }} />
      <button type="button" disabled={editor.isActive("table")}
        onClick={() => run("insertTable", { rows: 3, cols: 3, withHeaderRow: true })}>표 삽입</button>
    </div>
    {link !== null && <div className="tool-row">
      <input type="text" aria-label="링크 주소" value={link} placeholder="https://, http:// 또는 mailto:"
        onChange={event => setLink(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); applyLink(); } }} />
      <button type="button" onClick={applyLink}>링크 적용</button>
      <button type="button" onClick={() => { run("unsetLink"); setLink(null); }}>링크 해제</button>
      {error && <span role="alert">{error}</span>}
    </div>}
    {editor.isActive("table") && <div className="tool-row">
      {tableActions.map(([label, command]) =>
        <button type="button" key={command} onClick={() => run(command)}>{label}</button>)}
    </div>}
    {editor.isActive("figure") && <div className="tool-row">
      <label>대체 텍스트 <input value={editor.getAttributes("figure").alt || ""}
        onChange={event => editor.commands.updateAttributes("figure", { alt: event.target.value })} /></label>
      <button type="button" onClick={() => editor.state.selection.node?.type.name === "figure"
        ? run("deleteSelection") : run("deleteNode", "figure")}>사진 삭제</button>
    </div>}
  </fieldset>;
}

const ArticleEditor = forwardRef(function ArticleEditor({ initial, reporterId, onChange, onUploading, disabled }, ref) {
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const [config] = useState(() => ({
    extensions: editorExtensions(),
    content: initial.content_json || editorHtml(initial.content_html) || "<p></p>",
  }));
  const editor = useEditor({
    ...config,
    onUpdate: ({ editor: current }) => onChange(current.getJSON()),
    editorProps: {
      attributes: { class: "article-body", role: "textbox", "aria-multiline": "true", "aria-label": "기사 본문" },
      transformPastedHTML: editorHtml,
      handlePaste(view, event, slice) {
        const files = [...(event.clipboardData?.files || [])];
        if (!files.length) return false;
        if (event.clipboardData.getData("text/html")) {
          // Excel also supplies a bitmap of the selection. Prefer the parsed cells.
          let table = false;
          slice.content.descendants(node => { if (node.type.name === "table") table = true; });
          if (table || slice.content.textBetween(0, slice.content.size).trim()) return false;
        }
        insertPhotos(files);
        return true;
      },
      handleDrop(view, event) {
        const files = [...(event.dataTransfer?.files || [])];
        if (!files.length) return false;
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (coords) editor.commands.setTextSelection(coords.pos);
        insertPhotos(files);
        return true;
      },
      handleClickOn(view, pos, node, nodePos, event) {
        if (node.type.name !== "figure" || event.target.tagName !== "IMG") return false;
        return editor.commands.setNodeSelection(nodePos);
      },
    },
  });

  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);

  useImperativeHandle(ref, () => editor && ({
    snapshot() {
      return { content_json: editor.getJSON(), content_html: sanitizeHtml(editor.getHTML()) };
    },
  }), [editor]);

  async function insertPhotos(files) {
    if (!files.length || uploadLock.current || !editor?.isEditable) return;
    uploadLock.current = true;
    setUploading(true);
    onUploading(true);
    setError("");
    try {
      for (const file of files) {
        const blob = await compressImage(file, "article");
        const src = await uploadImage(reporterId, blob, "article");
        if (editor.isDestroyed) return;
        const figure = { type: "figure", attrs: { src, alt: "" } };
        const { $from, node, to } = editor.state.selection;
        // An empty caption is a text block: normal insertion would replace
        // the previous photo when several files are supplied together.
        const after = node?.type.name === "figure" ? to
          : $from.parent.type.name === "figure" ? $from.after() : null;
        const chain = editor.chain().focus();
        if (after === null) chain.insertContent(figure).run();
        else chain.insertContentAt(after, figure).run();
      }
    } catch (err) {
      setError(requestError(err));
    } finally {
      uploadLock.current = false;
      setUploading(false);
      onUploading(false);
    }
  }

  if (!editor) return <p role="status">편집기를 준비하고 있습니다…</p>;
  return <section className="article-editor" aria-label="본문 편집기">
    <Toolbar editor={editor} onFiles={insertPhotos} disabled={disabled || uploading} />
    {uploading && <div role="status">사진을 업로드하고 있습니다…</div>}
    {error && <div role="alert">{error}</div>}
    <EditorContent editor={editor} />
  </section>;
});

export default ArticleEditor;
