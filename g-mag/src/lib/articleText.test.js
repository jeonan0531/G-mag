import { leadText, readingMinutes } from "./articleText";

test("lead is the first real paragraph without footnotes, captions, headings or markup", () => {
  expect(leadText(`<h2>제목</h2><figure><img src="/a.png"><figcaption>사진 설명</figcaption></figure>
    <p> <br></p><p class="article-caption">출처</p>
    <p>${"가".repeat(50)}<sup>1)</sup><br>${"나".repeat(50)} &lt;독일&gt;</p><p>둘째 단락</p>`))
    .toBe(`${"가".repeat(50)} ${"나".repeat(50)} <독일>`);
});

test("a one-line opening borrows the following paragraphs so the summary is not a stub", () => {
  expect(leadText(`<p>짧은 인사!</p><p>${"다".repeat(90)}</p><p>셋째</p>`)).toBe(`짧은 인사! ${"다".repeat(90)}`);
});

test("legacy bodies without paragraphs fall back to their text, and empty bodies have no lead", () => {
  expect(leadText(`<div class="article-center">동물보호법<br>1조</div>`)).toBe("동물보호법 1조");
  expect(leadText("<figure><img src='/a.png'></figure>")).toBe("");
  expect(leadText(null)).toBe("");
});

test("reading time counts 500 characters a minute without whitespace, at least one minute", () => {
  expect(readingMinutes("<p>짧은 글</p>")).toBe(1);
  expect(readingMinutes(`<p>${"가 \n".repeat(1500)}</p>`)).toBe(3);
  expect(readingMinutes("")).toBeNull();
  expect(readingMinutes(null)).toBeNull();
});
