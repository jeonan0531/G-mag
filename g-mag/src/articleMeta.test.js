import reporters from "./pages/reporters";
import { articleDirectory } from "./articlePaths";
import meta, { ALL, CATEGORIES, isCategoryId, getArticleMeta, filterByCategory } from "./articleMeta";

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

test("category counts follow appendix A with the two moves", () => {
  const count = id => filterByCategory(reporters, id).length;
  expect([count("life"), count("arts"), count("society"), count("language")]).toEqual([24, 13, 12, 7]);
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
