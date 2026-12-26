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

const icons = {
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  toggleBold: "M7 4h7a4 4 0 0 1 0 8H7zM7 12h8a4 4 0 0 1 0 8H7z",
  toggleItalic: "M19 4h-9M14 20H5M15 4 9 20",
  toggleUnderline: "M6 4v6a6 6 0 0 0 12 0V4M4 21h16",
  toggleStrike: "M16 4H9a3 3 0 0 0-2.8 4M14 12a4 4 0 0 1 0 8H6M4 12h16",
  toggleBlockquote: "M4 5v14M9 7h11M9 12h11M9 17h7",
  toggleBulletList: "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01",
  toggleOrderedList: "M10 6h11M10 12h11M10 18h11M4 4h1v5M4 9h2M6 19H4c0-1.2 2-2 2-3.2S4.9 14 4 14.7",
  setHorizontalRule: "M3 12h18M8 5h8M8 19h8",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  photo: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM21 15l-4-4L7 20M9 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  table: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9.5h18M3 15h18M12 4v16",
};
const inlineMarks = [
  ["굵게", "toggleBold", "bold"], ["기울임", "toggleItalic", "italic"],
  ["밑줄", "toggleUnderline", "underline"], ["취소선", "toggleStrike", "strike"],
];
const blocks = [
  ["인용", "toggleBlockquote", "blockquote"], ["글머리 목록", "toggleBulletList", "bulletList"],
  ["번호 목록", "toggleOrderedList", "orderedList"], ["구분선", "setHorizontalRule"],
];
const tableActions = [
  ["행 추가", "addRowAfter"], ["행 삭제", "deleteRow"],
  ["열 추가", "addColumnAfter"], ["열 삭제", "deleteColumn"], ["표 삭제", "deleteTable"],
];

const caretGap = 28;

// Keep the caret clear of the sticky toolbar and action bar, whose heights change
// with the context bars, link errors and save conflicts. ProseMirror reads the
// margin object on every scroll, so it is updated in place.
function useCaretMargin(margin, editor, section, footer) {
  useEffect(() => {
    const tools = section.current?.querySelector(".editor-tools");
    const actions = footer?.current;
    if (!editor || !tools || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    let writing = false; // The body, or a control acting on it, is in use.
    let pressed = false; // A pointer is down on one of the bars.
    let heights = null;
    let seen = { top: false, bottom: false }; // Selection edges in view before a bar changes.

    function selectionRect() {
      const { selection } = editor.state;
      const node = selection.node && editor.view.nodeDOM(selection.from);
      return node?.getBoundingClientRect ? { rect: node.getBoundingClientRect(), text: false }
        : { rect: editor.view.coordsAtPos(selection.head), text: true };
    }

    const barHeights = () => ({ tools: tools.offsetHeight, actions: actions?.offsetHeight || 0 });
    const sameHeights = next => heights?.tools === next.tools && heights.actions === next.actions;

    function track() {
      // Scroll anchoring can fire before the observer: keep what was in view until then.
      if (!sameHeights(barHeights())) return;
      seen = { top: false, bottom: false };
      if (!writing || editor.isDestroyed) return;
      const { rect, text } = selectionRect();
      const start = Math.max(0, tools.getBoundingClientRect().bottom);
      const end = actions ? actions.getBoundingClientRect().top : window.innerHeight;
      const inside = y => y >= start && y <= end;
      seen = { top: inside(rect.top), bottom: inside(rect.bottom) };
      // A caret counts as visible while any of its line shows; a tall photo does not.
      if (text && (seen.top || seen.bottom)) seen = { top: true, bottom: true };
    }

    // Undo only what the resized bar has just covered, never earlier scrolling.
    function reveal(toolsChanged) {
      if (!writing || editor.isDestroyed || (!seen.top && !seen.bottom)) return;
      const { rect } = selectionRect();
      const end = (actions ? actions.getBoundingClientRect().top : window.innerHeight) - caretGap;
      // A taller toolbar also pushes the text down, so it can cover either edge.
      let distance = seen.bottom ? Math.max(0, rect.bottom - end) : 0;
      if (toolsChanged && seen.top && tools.getBoundingClientRect().top <= 0) {
        distance = Math.min(distance, rect.top - margin.top);
      }
      if (distance) window.scrollBy({ top: distance, behavior: "instant" });
    }

    function measure() {
      const next = barHeights();
      // Both bars are hidden, not resized, while the preview is open.
      if (!next.tools || sameHeights(next)) return;
      const previous = heights;
      heights = next;
      margin.top = next.tools + caretGap;
      margin.bottom = next.actions + caretGap;
      root.style.setProperty("--editor-scroll-top", margin.top + "px");
      root.style.setProperty("--editor-scroll-bottom", margin.bottom + "px");
      if (previous) reveal(previous.tools !== next.tools);
      track();
    }

    function handleTransaction({ transaction }) {
      track();
      // Inserting a table asks for its first cell to be shown, then opens a context
      // bar that pushes the cell down. Honour the request once the bar is measured.
      if (writing && transaction.scrolledIntoView) seen = { top: true, bottom: true };
    }

    const inBody = target => section.current?.contains(target);
    const inActions = target => actions?.contains(target);
    function handleFocusIn({ target }) {
      if (inBody(target)) writing = true;
      else if (!inActions(target)) writing = false;
      track();
    }
    function handleFocusOut({ target, relatedTarget }) {
      // Pressing a bar button may blur the body without focusing the button (Safari).
      // Saving also blurs it by making the editor read-only for a moment.
      if (!inBody(target) || relatedTarget || pressed || !editor.isEditable) return;
      writing = false;
      track();
    }
    function handlePointerDown({ target }) {
      pressed = Boolean(inBody(target) || inActions(target));
      if (!pressed) writing = false;
      track();
    }
    function handlePointerEnd() { pressed = false; }

    const observer = new ResizeObserver(measure);
    observer.observe(tools);
    if (actions) observer.observe(actions);
    editor.on("transaction", handleTransaction);
    const listeners = [
      ["focusin", handleFocusIn], ["focusout", handleFocusOut], ["scroll", track],
      ["pointerdown", handlePointerDown], ["pointerup", handlePointerEnd], ["pointercancel", handlePointerEnd],
    ];
    for (const [name, listener] of listeners) document.addEventListener(name, listener);
    return () => {
      observer.disconnect();
      editor.off("transaction", handleTransaction);
      for (const [name, listener] of listeners) document.removeEventListener(name, listener);
      root.style.removeProperty("--editor-scroll-top");
      root.style.removeProperty("--editor-scroll-bottom");
    };
  }, [margin, editor, section, footer]);
}

function Icon({ name }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={icons[name]} /></svg>;
}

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

  // Icon-only buttons keep their Korean name for screen readers and as a tooltip.
  const formatButton = ([label, command, mark]) => <button key={command} type="button" className="tool-icon"
    aria-label={label} title={label} aria-pressed={mark ? editor.isActive(mark) : undefined}
    onClick={() => run(command)}><Icon name={command} /></button>;
  const historyButton = (label, command) => <button type="button" className="tool-icon" aria-label={label} title={label}
    onClick={() => run(command)} disabled={!editor.can()[command]()}><Icon name={command} /></button>;

  return <fieldset className="editor-tools" aria-label="본문 서식" disabled={disabled}>
    <div className="tool-row tool-main">
      <div className="tool-group">{historyButton("실행취소", "undo")}{historyButton("다시실행", "redo")}</div>
      <div className="tool-group">
        <button type="button" aria-pressed={editor.isActive("paragraph")} onClick={() => run("setParagraph")}>본문</button>
        {[2, 3].map(level => <button type="button" key={level} title={level === 2 ? "큰 소제목" : "작은 소제목"}
          aria-pressed={editor.isActive("heading", { level })}
          onClick={() => run("toggleHeading", { level })}>H{level}</button>)}
      </div>
      <div className="tool-group">{inlineMarks.map(formatButton)}</div>
      <div className="tool-group">{blocks.map(formatButton)}</div>
      <div className="tool-group">
        <button type="button" aria-pressed={editor.isActive("link")} aria-expanded={link !== null} onClick={() => {
          setError("");
          setLink(link === null ? editor.getAttributes("link").href || "" : null);
        }}><Icon name="link" />링크</button>
        <button type="button" onClick={() => input.current.click()}><Icon name="photo" />사진 추가</button>
        <input hidden type="file" aria-label="본문 사진" multiple ref={input} accept="image/jpeg,image/png,image/webp"
          onChange={event => { onFiles([...event.target.files]); event.target.value = ""; }} />
        <button type="button" disabled={editor.isActive("table")}
          onClick={() => run("insertTable", { rows: 3, cols: 3, withHeaderRow: true })}><Icon name="table" />표 삽입</button>
      </div>
    </div>
    {link !== null && <div className="tool-row tool-context" role="group" aria-label="링크 편집">
      <Icon name="link" />
      <input type="text" aria-label="링크 주소" value={link} placeholder="https://, http:// 또는 mailto:"
        onChange={event => setLink(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); applyLink(); } }} />
      <button type="button" onClick={applyLink}>링크 적용</button>
      <button type="button" onClick={() => { run("unsetLink"); setLink(null); }}>링크 해제</button>
      {error && <span role="alert">{error}</span>}
    </div>}
    {editor.isActive("table") && <div className="tool-row tool-context tool-table" role="group" aria-label="표 편집">
      <Icon name="table" />
      {tableActions.map(([label, command]) => <button type="button" key={command}
        className={command === "deleteTable" ? "danger" : undefined} onClick={() => run(command)}>{label}</button>)}
    </div>}
    {editor.isActive("figure") && <div className="tool-row tool-context" role="group" aria-label="사진 편집">
      <Icon name="photo" />
      <label>대체 텍스트 <input value={editor.getAttributes("figure").alt || ""}
        onChange={event => editor.commands.updateAttributes("figure", { alt: event.target.value })} /></label>
      <button type="button" className="danger" onClick={() => editor.state.selection.node?.type.name === "figure"
        ? run("deleteSelection") : run("deleteNode", "figure")}>사진 삭제</button>
    </div>}
  </fieldset>;
}

const ArticleEditor = forwardRef(function ArticleEditor({ initial, reporterId, onChange, onUploading, disabled, footer }, ref) {
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const section = useRef(null);
  const [caretMargin] = useState(() => ({ top: 130, right: 5, bottom: 150, left: 5 }));
  const [config] = useState(() => ({
    extensions: editorExtensions(),
    content: initial.content_json || editorHtml(initial.content_html) || "<p></p>",
  }));
  const editor = useEditor({
    ...config,
    onUpdate: ({ editor: current }) => onChange(current.getJSON()),
    editorProps: {
      scrollThreshold: caretMargin,
      scrollMargin: caretMargin,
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

  useCaretMargin(caretMargin, editor, section, footer);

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
  return <section className="article-editor" ref={section} aria-label="본문 편집기">
    <Toolbar editor={editor} onFiles={insertPhotos} disabled={disabled || uploading} />
    {uploading && <div role="status">사진을 업로드하고 있습니다…</div>}
    {error && <div role="alert">{error}</div>}
    <EditorContent editor={editor} />
  </section>;
});

export default ArticleEditor;
