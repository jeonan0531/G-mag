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

test("seven new articles are complete, unique and sorted for the home page", () => {
  const posts = reporters.filter(post => post.cohort === "4기");
  expect(posts.map(post => post.reporter)).toEqual(["김범서", "김원희", "류경문", "이일형", "이지민", "전우빈", "한석훈"]);
  expect(posts.every(post => post.date === "2026-11-23" && post.id === 1)).toBe(true);
  expect(reporters.slice(0, 7)).toEqual(posts);
  expect(new Set(reporters.map(articleUrl)).size).toBe(reporters.length);
});

test("unknown or incomplete article addresses do not resolve", () => {
  for (const params of [{}, { cohort: "5기", name: "전우빈", id: "1" },
    { cohort: "4기", name: "박윤아", id: "1" }, { name: "전우빈", id: "999" }]) {
    expect(findArticle(reporters, params)).toBeUndefined();
  }
});
