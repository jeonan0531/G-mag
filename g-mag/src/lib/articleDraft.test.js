import { articleFields, normalizeTags, todayKst, validateArticleForPublish } from "./articleDraft";

const post = { status: "published", title: "제목", category_id: "life", tags: ["생활"],
  content_html: "<p>내용</p>", cover_image_url: "https://image.test/a.webp" };

test.each(["", "<p></p>", "<p> &nbsp; \u200b<br/></p>", "<table><tr><td></td></tr></table>",
  "<img src='data:,x'>", "<iframe src='https://untrusted.org/'></iframe>", "<script>text</script>"])(
  "prevents publishing an empty or stripped body %s", content_html => {
    expect(() => validateArticleForPublish({ ...post, content_html })).toThrow("본문");
  }
);

test.each(["<figure><img src='https://example.org/p.webp'></figure>",
  '<iframe src="https://www.youtube.com/embed/gmag"></iframe>'])("accepts media-only articles", content_html => {
  expect(() => validateArticleForPublish({ ...post, content_html })).not.toThrow();
});

test.each([{ title: " " }, { category_id: "" }, { category_id: "unknown" }, { tags: [" # "] },
  { tags: ["a", "b", "c", "d", "e", "f"] }, { cover_image_url: " " }])("validates required fields %p", fields => {
  expect(() => articleFields({ ...post, ...fields })).toThrow();
});

test("empty drafts use database defaults and never overwrite identity fields", () => {
  const fields = articleFields({ status: "draft", id: 3, reporter_id: "other", legacy_directory: "bad" });
  expect(fields).toMatchObject({ title: "", cover_image_url: "", category_id: null, tags: [], content_html: "" });
  for (const key of ["id", "reporter_id", "legacy_directory"]) expect(fields[key]).toBeUndefined();
  expect(() => articleFields({ status: "draft", tags: ["1,2,3,4,5,6"] })).toThrow("5개");
  expect(normalizeTags(["#서울", " 서울 ", "여 행", "", " #", "a,a"])).toEqual(["서울", "여행", "a"]);
});

test("the publication date uses midnight in Seoul", () => {
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-31T15:01:00Z"));
  expect(todayKst()).toBe("2027-01-01");
  jest.restoreAllMocks();
});
