import { createRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import ArticleEditor from "./ArticleEditor";
import { editorExtensions } from "../lib/editorExtensions";
import { sanitizeHtml } from "../lib/sanitizeHtml";
import { compressImage, uploadImage } from "../lib/imageUpload";

jest.mock("../lib/imageUpload", () => ({ compressImage: jest.fn(), uploadImage: jest.fn() }));

const content_html = '<p class="article-lead">도입</p><div class="article-embed"><iframe src="https://www.youtube.com/embed/example"></iframe></div>' +
  '<div class="article-embed"><iframe src="https://www.google.com/maps/embed?pb=sample"></iframe></div>' +
  '<iframe src="https://evil.org/embed/x"></iframe><figure><img src="https://example.org/a.webp" alt="설명"><figcaption>사진 출처</figcaption></figure>';

test("legacy figures, captions, style and trusted embeds survive HTML to JSON and back", () => {
  const editor = new Editor({ extensions: editorExtensions(), content: sanitizeHtml(content_html) });
  const json = editor.getJSON();
  expect(json.content.filter(node => node.type === "articleEmbed")).toHaveLength(2);
  editor.commands.setContent(json);
  const html = sanitizeHtml(editor.getHTML());
  expect(html).toContain("article-lead");
  expect(html).toContain("www.youtube.com/embed/example");
  expect(html).toContain("www.google.com/maps/embed?pb=sample");
  expect(html).not.toContain("evil.org");
  expect(html).toContain('alt="설명" loading="lazy"');
  expect(html).toContain("<figcaption>사진 출처</figcaption>");
  editor.commands.setContent({ type: "doc", content: [{ type: "articleEmbed", attrs: { src: "https://evil.org/embed/x" } }] });
  expect(editor.getHTML()).not.toContain("iframe");
  editor.destroy();
});

test("toolbar applies headings, undo/redo, safe links, tables and row/column commands", async () => {
  const ref = createRef();
  render(<ArticleEditor initial={{ content_html: "<p>테스트</p>" }} ref={ref}
    onChange={jest.fn()} onUploading={jest.fn()} reporterId="r1" />);
  const click = name => fireEvent.click(screen.getByRole("button", { name }));
  const html = () => ref.current.snapshot().content_html;
  await screen.findByLabelText("기사 본문");
  click("H2");
  expect(html()).toContain("<h2>");
  click("실행취소");
  expect(html()).toContain("<p>");
  click("다시실행");
  expect(html()).toContain("<h2>");
  click("링크");
  fireEvent.change(screen.getByLabelText("링크 주소"), { target: { value: "//bad.com" } });
  click("링크 적용");
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("링크 주소"), { target: { value: "https://example.org" } });
  click("링크 적용");
  expect(html()).toContain('href="https://example.org/"');
  click("표 삽입");
  expect(html()).toContain("article-table");
  click("행 추가");
  click("열 추가");
  expect(screen.getAllByRole("row")).toHaveLength(4);
  expect(screen.getAllByRole("columnheader")).toHaveLength(4);
  click("행 삭제");
  click("열 삭제");
  click("표 삭제");
  expect(html()).not.toContain("<table");
});

test.each(["normal", "100", "200", "300", "400", "500"])(
  "Google Docs paste keeps only explicit marks inside a font-weight:%s wrapper", async weight => {
    const ref = createRef();
    render(<ArticleEditor initial={{}} ref={ref} onChange={jest.fn()} onUploading={jest.fn()} reporterId="r1" />);
    const body = await screen.findByLabelText("기사 본문");
    const html = `<b style="font-weight:${weight}"><p>일반
      <span style="font-weight:700">굵게</span>
      <span style="font-style:italic">기울임</span>
      <span style="font-weight:600;font-style:italic">둘 다</span>
      <i style="font-style:normal">다시 일반</i></p></b>`;
    fireEvent.paste(body, { clipboardData: { getData: type => type === "text/html" ? html : "" } });
    const { content_json } = ref.current.snapshot();
    const runs = content_json.content[0].content.filter(node => node.text.trim());
    expect(runs.map(node => [node.text.trim(), (node.marks || []).map(mark => mark.type).sort()])).toEqual([
      ["일반", []], ["굵게", ["bold"]], ["기울임", ["italic"]],
      ["둘 다", ["bold", "italic"]], ["다시 일반", []],
    ]);
  }
);

test.each([
  ["Word", "<h1>제목</h1><p><b>굵게</b> <i>기울임</i> <span style='font-weight:700'>강조</span> <span style='font-weight:bold'>단어</span></p><h4>소제목</h4><h6>작은 제목</h6>",
    ["<h2>제목</h2>", "<strong>굵게</strong>", "<em>기울임</em>", "<strong>강조</strong>", "<strong>단어</strong>", "<h3>소제목</h3>", "<h3>작은 제목</h3>"]],
  ["Excel", "<table><tr><td>서울</td><td>베를린</td></tr></table>", ["<table>", "<td ", "서울", "베를린"]],
  ["blank Excel table", "<table><tr><td></td></tr></table>", ["<table>", "<td "]],
])("pastes editable %s HTML in preference to the clipboard screenshot", async (source, html, expected) => {
  const ref = createRef();
  render(<ArticleEditor initial={{}} ref={ref} onChange={jest.fn()} onUploading={jest.fn()} reporterId="r1" />);
  const body = await screen.findByLabelText("기사 본문");
  fireEvent.paste(body, { clipboardData: { files: [new File(["image"], "shot.png", { type: "image/png" })],
    getData: type => type === "text/html" ? html : "" } });
  const output = ref.current.snapshot().content_html;
  for (const fragment of expected) expect(output).toContain(fragment);
  expect(compressImage).not.toHaveBeenCalled();
});

test("keeps consecutive photos and exits the caption on Enter", async () => {
  const ref = createRef();
  const files = ["a", "b"].map(name => new File([name], name + ".png", { type: "image/png" }));
  compressImage.mockImplementation(async file => file);
  uploadImage.mockImplementation(async (reporterId, file) => "https://example.org/" + file.name);
  render(<ArticleEditor initial={{}} ref={ref} onChange={jest.fn()} onUploading={jest.fn()} reporterId="r1" />);
  const body = await screen.findByLabelText("기사 본문");
  fireEvent.change(screen.getByLabelText("본문 사진"), { target: { files } });
  await waitFor(() => expect(screen.getAllByAltText("")).toHaveLength(2));
  fireEvent.paste(body, { clipboardData: { files: [], getData: type => type === "text/plain" ? "두 번째 사진" : "" } });
  fireEvent.keyDown(body, { key: "Enter", keyCode: 13 });
  const { content_html, content_json } = ref.current.snapshot();
  expect(content_html).toContain("<figcaption>두 번째 사진</figcaption>");
  expect(content_json.content.map(node => node.type)).toEqual(["figure", "figure", "paragraph"]);
});

test.each(["picker", "paste", "image-only HTML", "drop"])("uploads a %s photo, edits its alt and deletes it", async via => {
  const ref = createRef();
  const file = new File(["image"], "sample.png", { type: "image/png" });
  compressImage.mockResolvedValue(file);
  uploadImage.mockResolvedValue("https://example.org/new.webp");
  render(<ArticleEditor initial={{}} ref={ref} onChange={jest.fn()} onUploading={jest.fn()} reporterId="r1" />);
  const body = await screen.findByLabelText("기사 본문");
  if (via === "picker") fireEvent.change(screen.getByLabelText("본문 사진"), { target: { files: [file] } });
  if (via === "paste") fireEvent.paste(body, { clipboardData: { files: [file], getData: () => "" } });
  if (via === "image-only HTML") fireEvent.paste(body, { clipboardData: { files: [file],
    getData: type => type === "text/html" ? '<p> &nbsp; <img src="file:///photo.png"></p>' : "" } });
  if (via === "drop") {
    document.elementFromPoint = () => body;
    fireEvent.drop(body, { dataTransfer: { files: [file], getData: () => "" } });
  }
  const img = await screen.findByAltText("");
  expect(uploadImage).toHaveBeenCalledWith("r1", file, "article");
  fireEvent.click(img);
  const input = await screen.findByLabelText("대체 텍스트");
  fireEvent.change(input, { target: { value: "사진 설명" } });
  expect(ref.current.snapshot().content_html).toContain('alt="사진 설명"');
  fireEvent.click(screen.getByRole("button", { name: "사진 삭제" }));
  await waitFor(() => expect(screen.queryByAltText("사진 설명")).toBeNull());
  expect(ref.current.snapshot().content_html).not.toContain("figure");
});
