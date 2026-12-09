# 기사 분야·태그와 이어 읽기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 홈·`/postlist`에 분야 탭(상단 배경·부제 전환)을 넣고, 기사 하단에 태그와 "이어서 읽기" 추천을 붙이며, 두 동작을 GA 이벤트로 측정한다.

**Architecture:** 분야·태그·연재 데이터는 `src/articleMeta.json` 하나에 두고, `src/articleMeta.js`가 조회·필터·추천을 모두 제공한다. 화면(홈, 목록, 기사 하단, 상단)은 이 모듈과 공용 `CategoryTabs`만 사용한다. 목록의 분야는 `?category=` 쿼리, 홈의 분야는 컴포넌트 상태다.

**Tech Stack:** React 18 (CRA 5), React Router 6.26, Bootstrap 5, Jest + @testing-library/react 13.

**Spec:** `docs/superpowers/specs/2026-12-09-article-category-tags-design.md` (데이터 원본: `docs/2026-12-09-article-taxonomy-and-navigation.md` 부록 A)

## Global Constraints

- npm 명령은 `g-mag/`에서 실행. 테스트 1회 실행(PowerShell): `$env:CI='true'; npm test -- <파일명 일부>`. 전체: `$env:CI='true'; npm test`.
- 기존 기사 URL(`/post/<기자>/<번호>`, `/post/<기수>/<기자>/<번호>`)과 기사 폴더는 바꾸지 않는다. 기사 키는 항상 `articleDirectory(post)`.
- 분야 ID·이름·부제 (이 순서가 탭 순서, 앞에 `전체` = `"all"`):
  - `life` 생활·문화 — "독일의 일상과 음식, 여행 이야기"
  - `arts` 문학·예술 — "독일의 문학, 음악, 영화와 예술"
  - `society` 사회·역사 — "독일 사회와 역사를 읽다"
  - `language` 언어·교육 — "독일어와 독일의 교육, 유학 이야기"
- `전체` 상단: 기존 배경 `src/assets/배경.png`, 부제 "충남대학교 독어독문학과 웹메거진 동아리"(기존 철자 그대로). 큰 제목은 항상 `GermanMagazine`.
- 고정 문구: 분야 선택 시 홈 버튼 "이 분야 기사 더 보기 →", 기사 하단 제목 "이어서 읽기". 태그는 `#` + 태그명.
- GA는 `src/analytics.js`를 통해서만 전송. 이벤트: `category_select {category_id, page_type: "home"|"postlist"}`, `related_article_click {from_article, to_article, position}`.
- 태그 표시는 링크·버튼이 아니며 회색 글자, 테두리·배경·호버·포인터 커서 없음.
- 분야 전환 시 상단(`header.masthead`) 높이가 바뀌지 않는다.

## Review Focus

1. `?category=` 값이 비었거나 대소문자가 다르거나 없는 ID(`?category=`, `?category=LIFE`, `?category=foo`) → 오류 없이 `전체`. (Task 6 테스트)
2. 태그가 하나도 겹치지 않는 기사 → "이어서 읽기" 영역은 숨기고 태그 줄은 표시. (Task 2·7 테스트)
3. 9편 미만인 분야(언어·교육 7편)를 홈에서 선택 → 7장만, 빈 칸·오류 없음. (Task 5 테스트)
4. 같은 이름의 기자(`전우빈/1` vs `4기/전우빈/1`) → 메타데이터와 추천이 서로 섞이지 않음. (Task 1 테스트)
5. `/postlist`에서 탭을 여러 번 바꾼 뒤 뒤로 가기 → 목록 이전 페이지로 이동(히스토리 교체), 탭 전환마다 `page_view` 없음·스크롤 유지. (Task 3·6 테스트)

---

### Task 1: 분야·태그 데이터와 조회 모듈

**Files:**
- Create: `g-mag/src/articleMeta.json`
- Create: `g-mag/src/articleMeta.js`
- Test: `g-mag/src/articleMeta.test.js`
- Modify: `CLAUDE.md`("기사 구조" 절), `AGENTS.md`(같은 내용의 절)

**Interfaces:**
- Produces:
  - `ALL = "all"`
  - `CATEGORIES: Array<{ id: string, name: string, subtitle: string }>` (JSON 순서)
  - `isCategoryId(id: string | null): boolean` — `CATEGORIES`의 id와 정확히 일치할 때만 true
  - `getArticleMeta(post, data = defaultMeta): { category: string, tags: string[] } | undefined` — `data.articles[articleDirectory(post)]` (Task 2·7이 fixture `data`를 넘김)
  - `filterByCategory(posts, categoryId: string): post[]` — `"all"`이면 그대로, 순서 유지
  - `default export` 원본 JSON(`{ categories, articles, series }`) — Task 2 테스트용

- [ ] **Step 1: 실패하는 테스트 작성** — `articleMeta.test.js`

```js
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
  expect(getArticleMeta(find(undefined, 8)).category).toBe("society");     // 이동 기사
  expect(getArticleMeta(reporters.find(p => p.cohort === "4기" && p.reporter === "이일형")).category).toBe("life"); // 이동 기사
});
test("isCategoryId rejects anything but exact ids", () => {
  for (const v of [null, "", "LIFE", "all", "foo"]) expect(isCategoryId(v)).toBe(false);
});
```

- [ ] **Step 2: 실패 확인** — `$env:CI='true'; npm test -- articleMeta` → FAIL (`Cannot find module './articleMeta'`)

- [ ] **Step 3: `articleMeta.json` 작성** — 구조는 spec §5.1. `categories`는 Global Constraints 값. `articles`는 부록 A 56행을 **제목으로** 기자 파일 등록 기사와 대응시켜 `articleDirectory` 키로 입력(제목이 조금 다르면 기자 파일 기준). 분야는 "대분류 제안" 열을 ID로 변환, 태그는 "태그 제안" 열에서 `#` 제거, 후보 태그 포함 전부. `series`: `[["이지혁/2", "이지혁/3"]]`.

- [ ] **Step 4: `articleMeta.js` 구현** — 위 Interfaces 그대로. JSON import 후 `articles` 조회.

- [ ] **Step 5: 통과 확인** — `$env:CI='true'; npm test -- articleMeta` → PASS (5 tests)

- [ ] **Step 6: 문서 갱신** — `CLAUDE.md`와 `AGENTS.md`의 기사 구조 절에 한 줄: "기사를 추가하면 `src/articleMeta.json`의 `articles`에 `articleDirectory` 키로 `{ category, tags }`를 추가한다. 누락 시 `articleMeta.test.js`가 실패한다."

- [ ] **Step 7: Commit** — `git add g-mag/src/articleMeta.* CLAUDE.md AGENTS.md && git commit -m "Add article category and tag metadata"`

---

### Task 2: 추천 계산

**Files:**
- Modify: `g-mag/src/articleMeta.js`
- Test: `g-mag/src/articleMeta.test.js` (추가)

**Interfaces:**
- Consumes: Task 1 default export 형식
- Produces: `relatedArticles(post, posts = reporters, data = defaultMeta, limit = 3): post[]`

- [ ] **Step 1: 실패하는 테스트 추가**

```js
import { relatedArticles } from "./articleMeta";
const p = (reporter, id, date) => ({ reporter, id, date, title: `${reporter}${id}` });
const fixture = (articles, series = []) => ({ categories: CATEGORIES, articles, series });

test("excludes self, puts series first, drops zero-score, caps at limit", () => {
  const a = p("A", 1, "2024-01-01"), b = p("A", 2, "2024-01-02"), c = p("C", 1, "2024-01-03"),
        d = p("D", 1, "2024-01-04"), e = p("E", 1, "2024-01-05"), f = p("F", 1, "2024-01-06");
  const data = fixture({
    "A/1": { category: "life", tags: ["x", "rare"] }, "A/2": { category: "arts", tags: ["zzz"] },
    "C/1": { category: "life", tags: ["x"] }, "D/1": { category: "arts", tags: ["x", "rare"] },
    "E/1": { category: "life", tags: ["x"] }, "F/1": { category: "life", tags: ["nothing"] },
  }, [["A/1", "A/2"]]);
  const posts = [f, e, d, c, b, a];
  expect(relatedArticles(a, posts, data).map(x => x.title)).toEqual(["A2", "D1", "E1"]);
  // A2: 연재 우선(점수 0이어도), D1: rare 공유로 최고점, E1/C1 동점 → 같은 분야(둘 다 life) → 최신 E1
  expect(relatedArticles(f, posts, data)).toEqual([]);
  expect(relatedArticles(a, posts, data)).toEqual(relatedArticles(a, posts, data));
});
test("real data: series partner first, never self, at most 3", () => {
  for (const post of reporters) {
    const result = relatedArticles(post);
    expect(result.length).toBeLessThanOrEqual(3);
    expect(result).not.toContain(post);
  }
  const part1 = reporters.find(x => x.reporter === "이지혁" && x.id === 2);
  expect(relatedArticles(part1)[0].title).toBe("분데스리가 그리고 대한민국 2");
});
```

- [ ] **Step 2: 실패 확인** — `$env:CI='true'; npm test -- articleMeta` → FAIL (`relatedArticles is not a function`)

- [ ] **Step 3: 구현** — 규칙은 spec §7 그대로:
  1. 현재 기사 제외. 2. `series` 중 현재 키를 포함한 묶음의 다른 키를 묶음 순서대로 맨 앞(점수와 무관). 3. 나머지: `score = Σ ln(N / df(tag))` (겹치는 태그만, N = `data.articles` 항목 수, df = 그 태그가 붙은 항목 수), score ≤ 0 제외. 4. 정렬: score 내림차순 → 현재 기사와 같은 분야 우선 → `date` 내림차순 → `posts` 배열 순서. 5. 앞에서 `limit`개, 채우지 않음.

- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS

- [ ] **Step 5: Commit** — `git commit -am "Recommend related articles by shared tags"`

---

### Task 3: GA 이벤트와 `/postlist` 분야 전환 시 조회·스크롤 유지

**Files:**
- Create: `g-mag/src/categoryLocation.js`
- Modify: `g-mag/src/analytics.js`, `g-mag/src/components/AnalyticsTracker.jsx`, `g-mag/src/pages/ScrollToTop.jsx`, `g-mag/README.md`(GA 절)
- Test: `g-mag/src/analytics.test.js`, `g-mag/src/components/AnalyticsTracker.test.jsx`, `g-mag/src/pages/ScrollToTop.test.jsx` (각각 추가)

**Interfaces:**
- Produces:
  - `trackEvent(name: string, params: object): void` (`analytics.js`) — `trackPageView`와 같은 수집 조건(프로덕션, 호스트, 측정 ID 형식, 옵트아웃; 옵트아웃 판정용 경로는 `window.location.pathname + window.location.search`). 전송: `gtag("event", name, { send_to: measurementId, ...params })`
  - `isPostListCategoryChange(prev: {pathname, search}, next: {pathname, search}): boolean` (`categoryLocation.js`) — 둘 다 pathname이 `/postlist`(끝 `/` 무시)이고, `category` 파라미터를 뺀 나머지 쿼리가 같고, `category`만 다를 때 true

- [ ] **Step 1: 실패하는 테스트 추가**
  - `analytics.test.js`: `trackEvent("category_select", { category_id: "arts", page_type: "home" })` → dataLayer 마지막 항목이 `["event", "category_select", { send_to: "G-TEST123", category_id: "arts", page_type: "home" }]`; 기존 "does not load" 표의 각 조건에서 `trackEvent` 호출 시 `window.dataLayer` undefined; `localStorage`에 옵트아웃이 있으면 전송 안 함.
  - `AnalyticsTracker.test.jsx` 새 테스트: `/` → `/postlist?category=life` → `/postlist?category=arts` → `/postlist` → `/` 순으로 이동 시 `page_view` 수가 1, 2, 2, 2, 3.
  - `ScrollToTop.test.jsx` 새 테스트: `/postlist` → `/postlist?category=arts` 이동 시 `scrollTo` 미호출, 이어서 `/` 이동 시 호출.

- [ ] **Step 2: 실패 확인** — `$env:CI='true'; npm test -- analytics AnalyticsTracker ScrollToTop` → 새 테스트 FAIL

- [ ] **Step 3: 구현** — `trackEvent` 추가. `AnalyticsTracker`와 `ScrollToTop`은 직전 위치를 `useRef`로 기억하고 `isPostListCategoryChange(prev, current)`이면 이번 효과를 건너뛴다(ref는 매번 갱신). StrictMode 이중 실행에서도 기존 테스트가 통과해야 한다.

- [ ] **Step 4: 통과 확인** — 같은 명령 → 기존·새 테스트 모두 PASS

- [ ] **Step 5: README** — `g-mag/README.md` GA 절에 두 이벤트·매개변수 표, `/postlist` 분야 전환은 `page_view`가 아니라는 설명, "GA 관리 → 맞춤 정의 → 맞춤 측정기준 만들기(범위: 이벤트)"로 `category_id`, `page_type`, `from_article`, `to_article`, `position`을 등록해야 보고서에서 보인다는 안내 추가.

- [ ] **Step 6: Commit** — `git commit -am "Track category and related-article events without extra page views"` (새 파일은 `git add` 먼저)

---

### Task 4: 상단 배경·부제와 분야 탭 컴포넌트

**Files:**
- Create: `g-mag/src/assets/categories/{life,arts,society,language}.jpg`
- Create: `g-mag/src/categoryHeader.js`
- Create: `g-mag/src/components/CategoryTabs.jsx`
- Modify: `g-mag/src/pages/Title.jsx`, `g-mag/src/article.css`
- Test: `g-mag/src/components/CategoryTabs.test.jsx`

**Interfaces:**
- Consumes: `ALL`, `CATEGORIES` (Task 1)
- Produces:
  - `categoryHeader(id: string): { backgroundUrl: string, subtitle: string }` — `"all"`이면 기존 배경·기존 부제, 아니면 분야 이미지·분야 `subtitle`
  - `Title`의 새 prop `backgroundUrl?: string` — 있으면 `image`보다 우선해 `url(<backgroundUrl>)`로 사용. 없으면 기존 동작 그대로(기사 페이지 영향 없음)
  - `<CategoryTabs selected={id} onSelect={id => …} />` — `role="group"`, `aria-label="기사 분야"`, `전체` + `CATEGORIES` 순서의 `<button type="button" aria-pressed>`. 이미 선택된 탭 클릭 시 `onSelect` 호출 안 함

- [ ] **Step 1: 이미지 변환** — 원본 `docs/redesign/category-bg/<id>.png`를 가로 1600px, JPEG 품질 약 80으로 저장. 저장소 루트에서:

```bash
python -c "from PIL import Image; [Image.open(f'docs/redesign/category-bg/{k}.png').convert('RGB').resize((1600, round(1024*1600/1536))).save(f'g-mag/src/assets/categories/{k}.jpg', quality=80, optimize=True) for k in ['life','arts','society','language']]"
```
  각 파일이 약 300KB 이하인지 확인(넘으면 품질을 낮춤).

- [ ] **Step 2: 실패하는 테스트 작성** — `CategoryTabs.test.jsx`: 버튼 이름이 순서대로 `["전체","생활·문화","문학·예술","사회·역사","언어·교육"]`; `selected="arts"`일 때 "문학·예술"만 `aria-pressed="true"`; "사회·역사" 클릭 → `onSelect("society")` 1회; "문학·예술" 클릭 → 호출 없음; `categoryHeader("all").subtitle === "충남대학교 독어독문학과 웹메거진 동아리"`, `categoryHeader("language").subtitle === "독일어와 독일의 교육, 유학 이야기"`.

- [ ] **Step 3: 실패 확인** — `$env:CI='true'; npm test -- CategoryTabs` → FAIL

- [ ] **Step 4: 구현** — `categoryHeader`, `CategoryTabs`, `Title`의 `backgroundUrl`. CSS(`article.css`): 탭 띠는 B안 시안(`docs/redesign/category-layout-preview.html`)처럼 상단 이미지 바로 아래 밝은 배경의 얇은 띠, 선택 탭 `#0085a1` + 밑줄, 좁은 화면은 한 줄 가로 스크롤. 탭이 붙는 상단은 `masthead`의 아래 여백을 없애 이미지와 탭이 맞닿게(전용 클래스로). 부제 줄은 분야 간 높이가 같도록 최소 높이 지정.

- [ ] **Step 5: 통과 확인** — 같은 명령 → PASS

- [ ] **Step 6: Commit** — `git add g-mag/src/assets/categories g-mag/src/categoryHeader.js g-mag/src/components/CategoryTabs* && git commit -am "Add category tabs and category header backgrounds"`

---

### Task 5: 홈 분야 탭

**Files:**
- Modify: `g-mag/src/pages/Home.jsx`
- Test: `g-mag/src/pages/Home.test.jsx`

**Interfaces:**
- Consumes: `filterByCategory`, `ALL` (Task 1), `trackEvent` (Task 3), `categoryHeader`, `CategoryTabs`, `Title backgroundUrl` (Task 4)

- [ ] **Step 1: 실패하는 테스트 작성** — `MemoryRouter`로 홈 렌더(`window.scrollTo` mock):
  - 처음: 카드 9장, 하단 링크 href `/postlist`, 부제 "충남대학교 독어독문학과 웹메거진 동아리".
  - "문학·예술" 클릭: 카드 제목이 모두 `getArticleMeta`상 `arts`, 9장 이하, 링크 텍스트 "이 분야 기사 더 보기 →", href `/postlist?category=arts`, 부제 "독일의 문학, 음악, 영화와 예술".
  - "언어·교육" 클릭: 카드 정확히 7장.
  - `jest.mock("../analytics")`로 `trackEvent`가 `("category_select", { category_id: "arts", page_type: "home" })`로 호출됨.

- [ ] **Step 2: 실패 확인** — `$env:CI='true'; npm test -- Home` → FAIL

- [ ] **Step 3: 구현** — `useState(ALL)`; `Title`에 `categoryHeader(category)`의 배경·부제 전달(제목 `GermanMagazine` 유지); `Title` 바로 아래 `CategoryTabs`; 카드 = `filterByCategory(reporters, category).slice(0, 9)`; 하단 버튼은 분야 선택 시 문구·주소 변경; 탭 선택 시 `trackEvent`. 독문벨 버튼 등 나머지는 그대로.

- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS

- [ ] **Step 5: Commit** — `git add g-mag/src/pages/Home.test.jsx && git commit -am "Add category tabs to the home page"`

---

### Task 6: `/postlist` 분야 필터

**Files:**
- Modify: `g-mag/src/pages/PostList.jsx`
- Test: `g-mag/src/pages/PostList.test.jsx`

**Interfaces:**
- Consumes: `isCategoryId`, `filterByCategory`, `ALL` (Task 1), `trackEvent` (Task 3), Task 4 전부

- [ ] **Step 1: 실패하는 테스트 작성** — `createMemoryRouter` + `RouterProvider`:
  - `/postlist?category=society` → 카드 12장, "사회·역사" `aria-pressed="true"`, 부제 "독일 사회와 역사를 읽다".
  - `test.each(["/postlist", "/postlist?category=", "/postlist?category=LIFE", "/postlist?category=foo"])` → 카드 56장, "전체" 선택.
  - `/` → `/postlist` 진입 후 "생활·문화" 클릭 → `router.state.location.search === "?category=life"`, `router.state.historyAction === "REPLACE"`, 카드 24장, `trackEvent("category_select", { category_id: "life", page_type: "postlist" })`. 이어서 "전체" 클릭 → search `""`.

- [ ] **Step 2: 실패 확인** — `$env:CI='true'; npm test -- PostList` → FAIL

- [ ] **Step 3: 구현** — `useSearchParams`; 분야 = `isCategoryId(param) ? param : ALL`; 탭 선택 시 `setSearchParams(id === ALL ? {} : { category: id }, { replace: true })` + `trackEvent`; 상단·탭은 홈과 동일; 목록은 `filterByCategory(reporters, category)` 전체. 주석 처리된 옛 코드는 건드리지 않아도 됨.

- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS

- [ ] **Step 5: Commit** — `git add g-mag/src/pages/PostList.test.jsx && git commit -am "Filter the article list by category"`

---

### Task 7: 기사 하단 태그와 이어서 읽기

**Files:**
- Create: `g-mag/src/pages/RelatedArticles.jsx`
- Modify: `g-mag/src/pages/Post.jsx`, `g-mag/src/pages/PreviewPost.jsx`, `g-mag/src/article.css`
- Test: `g-mag/src/pages/RelatedArticles.test.jsx`

**Interfaces:**
- Consumes: `getArticleMeta`, `relatedArticles` (Task 1·2), `trackEvent` (Task 3)
- Produces: `<RelatedArticles post={post} posts={reporters} data={defaultMeta} />` (posts·data는 테스트용 기본값 있는 prop); `PreviewPost`의 새 선택 prop `onClick` — `NavLink`에 전달

- [ ] **Step 1: 실패하는 테스트 작성** — `MemoryRouter`로 렌더:
  - 「분데스리가 그리고 대한민국」(`이지혁/2`): 태그 `#축구` 등 텍스트 표시, 태그 텍스트를 가진 `link`/`button` 없음; "이어서 읽기" 제목; 첫 카드 링크 제목 "분데스리가 그리고 대한민국 2"; 카드 3장 이하.
  - 첫 카드 클릭 → `trackEvent("related_article_click", { from_article: "이지혁/2", to_article: "이지혁/3", position: 1 })`.
  - Task 2 방식의 fixture(태그가 겹치는 기사 없음) → 태그 줄은 있고 "이어서 읽기" heading 없음.
  - 메타데이터가 없는 post → 아무것도 렌더하지 않음(오류 없음).

- [ ] **Step 2: 실패 확인** — `$env:CI='true'; npm test -- RelatedArticles` → FAIL

- [ ] **Step 3: 구현** — 태그 줄(Global Constraints의 표시 규칙), "이어서 읽기" + `PreviewPost` 카드(홈과 같은 props: `to`, `title`, `meta`, `bgImg`, `cohort`, 그리고 `onClick`). `Post.jsx`에서 본문 컬럼 안, `Suspense` 다음에 `<RelatedArticles post={post} />` 배치 — 기수·기존 기사 모두.

- [ ] **Step 4: 통과 확인** — `$env:CI='true'; npm test -- RelatedArticles Post` → PASS

- [ ] **Step 5: Commit** — `git add g-mag/src/pages/RelatedArticles* && git commit -am "Show article tags and related reading"`

---

### Task 8: 전체 확인

- [ ] **Step 1: 전체 테스트** — `g-mag/`에서 `$env:CI='true'; npm test` → 모든 테스트 PASS (기존 `articlePaths`, `Post`, `ScrollToTop`, `AnalyticsTracker`, `analytics` 포함)
- [ ] **Step 2: 빌드** — `npm run build` → "Compiled successfully" (ESLint 경고 없음)
- [ ] **Step 3: 수동 확인** — `npm start` 후 데스크톱·모바일 폭(375px)에서: 홈·목록 탭 전환 시 상단 높이 유지와 글자 대비, 가로 스크롤 탭, 키보드(Tab/Enter/Space)로 탭 조작, `/post/전우빈/1`·`/post/4기/전우빈/1` 직접 접속과 하단 영역, 목록에서 탭 몇 번 바꾼 뒤 뒤로 가기.
- [ ] **Step 4: 남은 수정이 있으면 Commit**
