import reporters from "./pages/reporters";
import { articleDirectory } from "./articlePaths";
import meta, { ALL, CATEGORIES, isCategoryId, getArticleMeta, filterByCategory, relatedArticles } from "./articleMeta";

test("every registered article has metadata and every key is a real article", () => {
  const keys = reporters.map(articleDirectory);
  expect(Object.keys(meta.articles).sort()).toEqual([...keys].sort());
});

test("categories, tags and series are valid", () => {
  expect(CATEGORIES.map(c => c.id)).toEqual(["life", "arts", "society", "language"]);
  for (const { category, tags } of Object.values(meta.articles)) {
    expect(isCategoryId(category)).toBe(true);
    expect(tags.length).toBeGreaterThanOrEqual(1);
    expect(tags.length).toBeLessThanOrEqual(5);
    expect(new Set(tags).size).toBe(tags.length);
    for (const tag of tags) expect(tag).toMatch(/^[^#\s]+$/);
  }
  const keys = new Set(reporters.map(articleDirectory));
  for (const group of meta.series) for (const key of group) expect(keys.has(key)).toBe(true);
});

test("category counts include the December release", () => {
  const count = id => filterByCategory(reporters, id).length;
  expect([count("life"), count("arts"), count("society"), count("language")]).toEqual([26, 16, 13, 9]);
  expect(filterByCategory(reporters, ALL)).toEqual(reporters);
});

test("same-name reporters inside and outside a cohort stay distinct", () => {
  const find = (cohort, id) => reporters.find(p => p.reporter === "전우빈" && p.cohort === cohort && p.id === id);
  expect(getArticleMeta(find(undefined, 1)).category).toBe("life");
  expect(getArticleMeta(find("4기", 1)).category).toBe("arts");
  expect(getArticleMeta(find(undefined, 8)).category).toBe("society");
  expect(getArticleMeta(reporters.find(p => p.cohort === "4기" && p.reporter === "이일형")).category).toBe("life");
});

test("isCategoryId rejects anything but exact ids", () => {
  for (const v of [null, "", "LIFE", "all", "foo"]) expect(isCategoryId(v)).toBe(false);
});

const p = (reporter, id, date) => ({ reporter, id, date, title: `${reporter}${id}` });
const fixture = (articles, series = []) => ({ categories: CATEGORIES, articles, series });

test("related: excludes self, puts series first, drops zero-score, ranks rare tags higher", () => {
  const a = p("A", 1, "2024-01-01"), b = p("A", 2, "2024-01-02"), c = p("C", 1, "2024-01-03"),
        d = p("D", 1, "2024-01-04"), e = p("E", 1, "2024-01-05"), f = p("F", 1, "2024-01-06");
  const data = fixture({
    "A/1": { category: "life", tags: ["x", "rare"] }, "A/2": { category: "arts", tags: ["zzz"] },
    "C/1": { category: "life", tags: ["x"] }, "D/1": { category: "arts", tags: ["x", "rare"] },
    "E/1": { category: "life", tags: ["x"] }, "F/1": { category: "life", tags: ["nothing"] },
  }, [["A/1", "A/2"]]);
  const posts = [f, e, d, c, b, a];
  // A2: series first even with score 0; D1: shares the rare tag; E1/C1 tie -> same category -> newer E1
  expect(relatedArticles(a, posts, data).map(x => x.title)).toEqual(["A2", "D1", "E1"]);
  expect(relatedArticles(f, posts, data)).toEqual([]);
  expect(relatedArticles(a, posts, data)).toEqual(relatedArticles(a, posts, data));
});

test("related: same score prefers the current article's category before recency", () => {
  const a = p("A", 1, "2024-01-01"), b = p("B", 1, "2024-01-09"), c = p("C", 1, "2024-01-02");
  const data = fixture({
    "A/1": { category: "life", tags: ["x"] }, "B/1": { category: "arts", tags: ["x"] },
    "C/1": { category: "life", tags: ["x"] }, "Z/1": { category: "life", tags: ["y"] },
  });
  expect(relatedArticles(a, [b, c, a], data).map(x => x.title)).toEqual(["C1", "B1"]);
});

test("related on real data: series partner first, never self, at most 3", () => {
  for (const post of reporters) {
    const result = relatedArticles(post);
    expect(result.length).toBeLessThanOrEqual(3);
    expect(result).not.toContain(post);
  }
  const education = reporters.filter(post => post.cohort === "4기" && post.reporter === "한석훈");
  expect(education).toHaveLength(2);
  for (const post of education) {
    expect(relatedArticles(post)[0]).toBe(education.find(other => other !== post));
  }
  const part1 = reporters.find(x => x.reporter === "이지혁" && x.id === 2);
  expect(relatedArticles(part1)[0].title).toBe("분데스리가 그리고 대한민국 2");
});
