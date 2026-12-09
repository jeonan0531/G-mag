# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

충남대학교 독어독문학과 웹매거진 「젊은(German) 매거진」. Create React App(React 18) + React Router 6 + Bootstrap 5, Netlify 배포(`https://g-mag.netlify.app`).

## 명령어

앱은 `g-mag/` 하위 폴더에 있습니다. npm 명령은 모두 `g-mag/`에서 실행하세요 (루트의 `package-lock.json`은 사용하지 않는 빈 파일).

- 개발 서버: `npm start` / 빌드: `npm run build` (ESLint는 CRA 내장, 별도 lint 스크립트 없음)
- `npm test`는 기본이 watch 모드라 멈춰 있습니다. 한 번만 실행하려면 PowerShell에서 `$env:CI='true'; npm test`
- 단일 테스트 파일: `$env:CI='true'; npm test -- articlePaths` (파일명 일부로 매칭)

## 기사 구조 (여러 파일에 걸친 핵심 흐름)

기사는 DB 없이 저장소에 직접 들어 있고, 폴더 경로가 곧 기사 주소입니다.

- **폴더**: 기존 기사 `src/pages/<기자>/<번호>/`, 기수별 기사 `src/pages/<기수>/<기자>/<번호>/` (예: `4기/전우빈/1`). 각 폴더에 `Content.jsx`(본문 컴포넌트)와 이미지가 들어갑니다.
- **기자 파일** `src/pages/[<기수>/]<기자>/<기자>.jsx`: `{ name, cohort?, posts: [post(id, title, date)] }`. 기사 추가 시 여기에 `post(...)`를 등록합니다.
- **`src/pages/reporters.jsx`**: 모든 기자 파일을 모아 날짜 내림차순(동일 날짜는 기자명 가나다순)으로 정렬한 단일 기사 배열을 export합니다. 새 기자를 추가할 때 기존 기자는 `reporters` 이름 목록과 `reportersMap` 둘 다에, 기수 기자는 import 후 `cohort4Reporters` 배열에 넣어야 합니다.
- **`src/articlePaths.js`**: 기사 → 폴더·URL 변환의 단일 기준. URL은 `/post/<기자>/<번호>`(기존) 또는 `/post/<기수>/<기자>/<번호>`(기수). 같은 이름의 기자가 기수 안팎에 모두 있을 수 있으므로(전우빈) 기사 조회는 반드시 `findArticle`로 cohort까지 비교합니다. 기존 기사 공개 URL은 바뀌면 안 됩니다.
- **동적 로딩**: `Post.jsx`는 `import(\`./${directory}/Content\`)`, `Title.jsx`는 `require(\`${image}배경.png\`)`, `PreviewPost.jsx`는 `미리보기.png` → `배경.png` 순으로 require합니다. 그래서 파일명이 정확히 `Content.jsx`, `배경.png`(필수 — 없으면 기사 헤더가 깨짐), `미리보기.png`(선택, 카드 썸네일)여야 합니다.
- 홈(`Home.jsx`)은 정렬된 배열의 앞 9개, `/postlist`는 전체를 보여줍니다.
- 기사 폴더의 `.docx`/`.html`은 기자가 보낸 원고 원본이며, 이를 `Content.jsx`로 옮겨 씁니다. 4기 기사는 `src/article.css`의 `.article-body` 체계(`article-lead`, `article-caption`, `figure`/`figcaption`, `.article-table`)를 사용하고, 이전 기사는 인라인 스타일로 되어 있습니다.
- `src/articlePaths.test.js`는 현재 콘텐츠(4기 7개가 최신 7개 등)를 직접 단언합니다. 기사를 추가하면 이 테스트를 콘텐츠에 맞게 갱신해야 할 수 있습니다.
- **분야·태그** `src/articleMeta.json`: 기사를 추가하면 `articles`에 `articleDirectory` 키(`전우빈/3`, `4기/전우빈/1`)로 `{ category, tags }`를 추가합니다. 분야 ID는 `life`/`arts`/`society`/`language`, 태그는 `#` 없이 1~5개. 누락하면 `articleMeta.test.js`가 실패합니다. 조회·필터·추천은 `src/articleMeta.js`에서만 합니다.

## 스타일

`src/styles.css`는 Start Bootstrap Clean Blog 테마(메인 색 `#0085a1`)이고, 기수별 기사·카드 전용 스타일은 `src/article.css`(`.cohort-heading`, `.cohort-card`)에 있습니다. 기수 없는 기사는 `Post.jsx`가 본문에 `.legacy-article`을 붙이고, `article.css`가 그 안의 사진을 본문 폭(`max-width: 100%`)으로 제한합니다. 기사 이미지는 `src={require("./파일")}`로 써야 하며, `src="./파일"` 문자열 경로는 배포 후 깨집니다. 리디자인 후보는 `docs/`에 정리되어 있으며 아직 확정되지 않았습니다.

## Google Analytics

`src/analytics.js`가 gtag를 한 번만 로드하고, `src/components/AnalyticsTracker.jsx`가 라우트 변경마다 `page_view`와 `document.title`을 설정합니다.

- 프로덕션 빌드 + `REACT_APP_GA_HOSTNAME`(`.env.production`) 호스트에서만 수집합니다. localhost·Netlify 미리보기는 수집하지 않습니다. 측정 ID는 공개 값입니다.
- GA 태그는 `analytics.js` 한 곳에서만 로드합니다. `public/index.html`에 gtag/GTM 코드를 추가하면 조회수가 중복됩니다.
- 새 정적 라우트를 `App.js`에 추가하면 `AnalyticsTracker.jsx`의 `PAGE_TITLES`에도 제목을 추가하세요. 없으면 해당 페이지는 추적되지 않습니다.
- 운영 측 GA 설정(브라우저 기록 기반 페이지 조회 끄기 등)은 `g-mag/README.md` 상단에 있습니다.

## 배포

Netlify로 배포하며, `g-mag/netlify.toml`의 `/* → /index.html` 리다이렉트로 SPA 라우트(새로고침·직접 접속)를 처리합니다.
