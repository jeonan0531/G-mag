import reporters from "./pages/reporters";
import { articleDirectory, articleUrl, findArticle } from "./articlePaths";

test("legacy and cohort articles with the same author and number remain distinct", () => {
  const oldPost = findArticle(reporters, { name: "전우빈", id: "1" });
  const newPost = findArticle(reporters, { cohort: "4기", name: "전우빈", id: "1" });
  expect(oldPost.title).toBe("독일 최고의 길거리 음식은 튀르키예 출신?");
  expect(newPost.title).toBe("헤르만 헤세의 <싯다르타>");
  expect(decodeURIComponent(articleUrl(oldPost))).toBe("/post/전우빈/1");
  expect(decodeURIComponent(articleUrl(newPost))).toBe("/post/4기/전우빈/1");
  expect(articleDirectory(newPost)).toBe("4기/전우빈/1");
});

test("the December and November releases stay distinct, newest first", () => {
  const posts = reporters.filter(post => post.cohort === "4기");
  const december = posts.filter(post => post.date === "2026-12-13");
  const november = posts.filter(post => post.date === "2026-11-23");
  expect(december.map(articleDirectory)).toEqual([
    "4기/김범서/2", "4기/김원희/2", "4기/류경문/2", "4기/박윤아/1",
    "4기/이일형/2", "4기/이지민/2", "4기/전우빈/2", "4기/한석훈/2",
  ]);
  expect(november.map(post => post.reporter)).toEqual(["김범서", "김원희", "류경문", "이일형", "이지민", "전우빈", "한석훈"]);
  expect(november.every(post => post.id === 1)).toBe(true);
  expect(reporters.slice(0, 15)).toEqual([...december, ...november]);
  expect(new Set(reporters.map(articleUrl)).size).toBe(reporters.length);
});

test("unknown or incomplete article addresses do not resolve", () => {
  for (const params of [{}, { cohort: "5기", name: "전우빈", id: "1" },
    { cohort: "4기", name: "박윤아", id: "999" }, { name: "전우빈", id: "999" }]) {
    expect(findArticle(reporters, params)).toBeUndefined();
  }
});
