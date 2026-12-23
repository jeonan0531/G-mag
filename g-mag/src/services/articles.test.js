import { articleDirectory, articleUrl, findArticle } from "../articlePaths";
import { relatedArticles, filterByCategory } from "../articleMeta";
import { listArticles, readArticle, staticArticles } from "./articles";
import reporters from "../pages/reporters";

jest.mock("../lib/supabase", () => ({ isSupabaseConfigured: false, supabase: null }));

test("all 64 static posts retain their canonical route and metadata without Supabase", async () => {
  const posts = await listArticles();
  expect(posts).toHaveLength(64);
  expect(posts.map(articleUrl)).toEqual(reporters.map(articleUrl));
  for (const post of posts) {
    const key = articleDirectory(post);
    const [, cohort, name, id] = key.match(/^(?:(.+)\/)?(.+)\/(\d+)$/);
    expect(findArticle(posts, { cohort, name, id })).toBe(post);
    expect((await readArticle(key)).post).toBe(post);
    expect(post.isLegacyStatic).toBe(true);
    expect(post.tags.length).toBeGreaterThan(0);
    expect(relatedArticles(post, posts).map(articleUrl)).toEqual(
      relatedArticles(reporters.find(p => articleDirectory(p) === key)).map(articleUrl)
    );
  }
  expect(filterByCategory(posts, "life")).toHaveLength(26);
  expect(findArticle(staticArticles, { id: "1" })).toBeUndefined();
});

test("numeric and legacy routes do not depend on a DB author's display name or local article ID", () => {
  const post = { id: 81, reporter: "변경된 이름", cohort: "5기", isLegacyStatic: false };
  const legacy = { ...post, id: 99, legacyDirectory: "4기/전우빈/1" };
  expect(articleUrl(post)).toBe("/post/81");
  expect(decodeURIComponent(articleUrl(legacy))).toBe("/post/4기/전우빈/1");
  expect(findArticle([legacy, post], { id: "81" })).toBe(post);
  expect(findArticle([legacy, post], { cohort: "4기", name: "전우빈", id: "1" })).toBe(legacy);
  expect(findArticle([post], { id: "invalid" })).toBeUndefined();
});
