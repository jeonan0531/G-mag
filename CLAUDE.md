# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

충남대학교 독어독문학과 웹매거진 「젊은(German) 매거진」. Create React App(React 18) + React Router 6 + Bootstrap 5 + Supabase(PostgreSQL/Auth/Storage/Edge Functions) + Tiptap WYSIWYG, Netlify 배포(`https://g-mag.netlify.app`).

## 명령어

앱은 `g-mag/` 하위 폴더에 있습니다. npm 명령은 모두 `g-mag/`에서 실행하세요 (루트의 `package-lock.json`은 사용하지 않는 빈 파일, Node 22 이상 권장 — `g-mag/.nvmrc` 참고).

- 개발 서버: `npm start` / 빌드: `npm run build` (ESLint는 CRA 내장, 별도 lint 스크립트 없음)
- `npm test`는 기본이 watch 모드라 멈춰 있습니다. 한 번만 실행하려면 PowerShell에서 `$env:CI='true'; npm test`
- 단일 테스트 파일: `$env:CI='true'; npm test -- articlePaths` (파일명 일부로 매칭)
- Paseo worktree 등 숨김 폴더(`.paseo`) 하위 경로에서는 CRA 기본 `npm test`가 테스트를 찾지 못할 수 있습니다(`No tests found`). 이 경우 `$env:CI='true'; cmd /c 'npm test -- --testMatch "**/src/**/*.test.{js,jsx}"'`를 사용하세요.
- 루트 운영·회귀 테스트(Node 22+):
  - `node --test scripts/article-views.test.mjs scripts/backfill-article-views.test.mjs scripts/migrate-legacy-articles.test.mjs scripts/legacy-editor.test.mjs`
  - `node --test scripts/gmag-admin.test.mjs scripts/public-reporters.test.mjs scripts/backup-bigquery-ga4.test.mjs`
  - `node --test scripts/monitoring/monitoring.test.mjs scripts/monitoring/securityCheck.test.mjs scripts/monitoring/reports.test.mjs`

## 백엔드 & 데이터 구조 (Supabase 공유 프로젝트)

기존 64편과 신규 기자 작성 기사를 모두 Supabase DB에서 관리합니다. 무료 프로젝트를 다른 앱과 공유하므로 **모든 DB 객체는 `gmag_` 접두사, Storage 버킷은 `gmag-` 접두사**로 격리되어 있습니다.

- **스키마·RLS·Storage** (`supabase/migrations/001_gmag_init.sql`):
  - 테이블: `gmag_categories`(4개 분야: `life`/`arts`/`society`/`language`), `gmag_reporters`, `gmag_articles`, `gmag_series`, `gmag_series_articles`
  - 공개 프로필 뷰: `gmag_public_reporters` (`security_barrier = true`, `security_invoker`로 바꾸지 말 것 — `anon`은 원본 `gmag_reporters` SELECT 권한이 없음). 추가 마이그레이션 `004_gmag_public_reporters_visibility.sql` 적용 시 발행 기사가 없는 운영진(`role = 'admin'`)과 비활성 계정은 공개 기자단에서 제외되며, 발행 기사가 있는 작성자는 기사 상세 호환을 위해 유지됨
  - Storage 버킷: `gmag-article-images`(5MiB, WebP/JPEG/PNG), `gmag-avatars`(2MiB, WebP/JPEG/PNG). 공개 URL 다운로드만 허용하고 객체 목록 조회·쓰기는 본인 경로(`<reporter_id>/_%`) 및 운영진으로 제한하며, `AS RESTRICTIVE` 정책에 타 앱 버킷 short-circuit 통과가 적용되어 있음
  - **이미 운영 DB에 적용 및 64편 이관이 완료**되어 있으므로 `001_gmag_init.sql`과 `scripts/migrate-legacy-articles.mjs`를 운영 DB에 재실행하지 마세요 (웹에서 삭제한 기존 기사가 복원될 수 있음).
- **인증 (`src/contexts/AuthContext.jsx`, `src/lib/authIdentity.js`)**:
  - 공개 회원가입 없음. 운영진이 발급한 아이디(`username`)를 내부 가상 이메일 `<username>@gmag.local`로 매핑해 Supabase Auth 로그인
  - 로그인·세션 복원 직후 `gmag_reporters`의 `is_active = true` 소속을 검증해 타 앱 계정 접근을 차단
  - 첫 로그인(`must_change_password = true`) 시 비밀번호 변경을 화면에서 강제
- **어드민 Edge Function (`supabase/functions/gmag-admin/`, `supabase/config.toml`)**:
  - `verify_jwt = false`로 두고 함수 내부에서 `auth.getUser(jwt)`와 DB 활성 운영진(`role = 'admin'`) 여부를 매 요청 검증
  - 지원 액션: `create_reporter`, `link_legacy_reporter`, `reset_password`, `update_reporter`, `delete_reporter` (자가 잠금 및 마지막 운영진 보호, 기사 0편 일반 기자 전용 삭제·`@gmag.local` Auth 검증, 비인가 접근·민감 작업 감사 로깅 포함, Supabase REST API만 사용)
  - 배포 절차 및 CLI 명령은 `g-mag/README.md` 참고
- **기사 조회수 (`supabase/migrations/003_gmag_article_views.sql`, `src/lib/articleViews.js`)**:
  - `gmag_articles.updated_at`(낙관적 잠금·모니터링 집계) 오염을 막기 위해 별도 테이블 `gmag_article_views`(`anon`/`authenticated`는 `article_id`, `view_count` 열 SELECT만 허용)와 `SECURITY DEFINER` RPC `gmag_increment_article_view`로 분리 (`003` 1회만 추가 적용, 미적용 시 오류 없이 숨김)
  - 프로덕션 지정 호스트(`REACT_APP_GA_HOSTNAME`)에서만 브라우저 세션(`sessionStorage`)당 기사별 1회 카운트(운영진 `?ga=off`와 무관, 참고용 실시간 지표)
- **보안 감사 로그 & 운영 모니터링** (`supabase/migrations/002_gmag_audit_logs.sql`, `scripts/monitoring/`, `.github/workflows/`):
  - `002_gmag_audit_logs.sql`: `gmag_audit_logs` 테이블(RLS: 활성 운영진 SELECT만, `service_role` SELECT/INSERT만), `gmag_reporters`/`gmag_articles` 변경 트리거, `@gmag.local` 전용 `gmag_security_summary`·`gmag_prune_audit_logs`(180일 보관 정리) RPC 추가 (`001`은 재실행 금지, `002`만 1회 추가 적용)
  - `scripts/monitoring/`: Node 22 내장 모듈 전용(외부 의존성 0) 일일 브리핑(`daily-monitor.mjs`), 주간 리포트+독립 HTML 대시보드 첨부(`weekly-report.mjs`, `weeklyHtmlReport.mjs`), GA4 Data API(`ga4.mjs`), 사이트 헬스체크(`healthCheck.mjs`), 보안 점검(`securityCheck.mjs`), Gemini 선택/규칙 기반 개선 제안(`advisor.mjs`), 텔레그램 발송(`telegram.mjs`)
  - BigQuery GA4 백업(`scripts/backup-bigquery-ga4.mjs`): Node 22 내장 모듈 전용, 60일 만료 점검(`--status`) 및 `.backups/bigquery/`(Git 제외) 날짜별 JSONL 로컬 백업 지원
  - GitHub Actions(`.github/workflows/daily-monitor.yml`, `weekly-report.yml`): 매일 09:17 KST 일일 브리핑(최근 26시간 보안 조회), 매주 월요일 09:23 KST 주간 리포트+HTML 첨부 발송. 공개 저장소 CI 로그에 기사 제목·아이디·본문·비밀값 출력 금지

## 프론트엔드 라우트 & 기사/기자 흐름

- **환경변수 (`src/lib/supabase.js`)**:
  - `REACT_APP_SUPABASE_URL`, `REACT_APP_SUPABASE_ANON_KEY`(`sb_publishable_...` 공개 키)가 설정되면 Supabase DB 모드로 동작합니다 (`g-mag/.env.production`에 운영 공개 키 반영, 로컬은 `g-mag/.env.local`).
  - 환경변수가 없으면 테스트·로컬 편의를 위해 기존 정적 데이터(`src/pages/reporters.jsx`, `src/articleMeta.json`)로 자동 폴백합니다. `sb_secret_...` 키는 절대 프론트나 Git에 넣지 마세요.
- **URL 규칙 (`src/articlePaths.js`, `src/App.js`)**:
  - 신규 기사: `/post/:id` (15자리 이하 숫자 ID)
  - 기존 64편 공개 URL 100% 유지: `/post/:name/:id`, `/post/:cohort/:name/:id` (`legacy_directory` 매핑). 기존 기사를 숫자 ID로 열면 정규 URL로 `replace` 리다이렉트
  - 공개 기자단: `/reporters` (`ReportersPage.jsx`, 상단 배경 마스트헤드 + 투명 헤더), `/reporter/:username` (`ReporterProfile.jsx`, 소문자 정규화, 남색 `desk-nav`)
  - 전체 기사 목록(`/postlist`): 분야 탭 + 다중 단어 검색(`q`) + 최신순/조회수순 정렬(`sort`), 필터 변경은 GA4 `page_view`에서 제외하고 `q`는 GA 경로에서 제거
  - 기사 독자 UX: `SeriesNav.jsx`(연작 이전·다음 편 및 목차), `ShareButton.jsx`(`origin + pathname` 복사 및 `article_share` 이벤트), `ScrollToTopButton.jsx`(공개 화면 400px 이상 표시)
  - 기자 스튜디오(보호 라우트, 지연 로딩): `/login`, `/studio`, `/studio/write`, `/studio/edit/:id`, `/studio/profile`
  - 운영진 화면(운영진 전용, 지연 로딩): `/admin` (`AdminRoute.jsx` + `Admin.jsx`: 기자·전체 기사·연작 관리)
  - 정적 유지 페이지: `/about`, `/exchange`(이군호 교수님 퇴임 인터뷰 `src/pages/이군호/1/`, 장채홍 교환학생 인터뷰 `src/pages/장채홍/1/` 포함), `/memoir`, `/quiz`(홈 버튼 제거, 직접 URL 호환 유지)
  - 홈(`Home.jsx`, `hooks/useHomeVisit.js`, `hooks/useArticleSummary.js`): 분야별 랜덤 대표 기사 1편(방문 기록별 탭·대표 기사·추천 묶음을 `sessionStorage`에 최근 30건 유지, `↻ 다른 기사`로 교체, 본문 요약은 해당 1편만 조회) + 대표 기사를 뺀 최신 3편 + 앞의 4편을 뺀 과거 기사 중 일별 오늘의 추천 3편(`lib/dailyPicks.js`, KST 날짜·분야 해시 정렬 — 같은 한국 날짜·같은 후보 풀이면 누구에게나 같은 순서이고, 랜덤 대표 기사가 추천과 겹치는 방문자에게만 차순위로 대체. KST 자정에 자동 전환, `↻ 다른 추천`으로 다음 묶음, 방문 기록에 회차와 노출 기사 식별자를 함께 저장해 같은 날 새 기사가 발행돼도 보던 추천 유지) + 조회수 TOP 3
- **데이터 서비스 & 보안**:
  - `src/services/articles.js`, `src/services/reporters.js`, `src/services/admin.js`
  - 본문 렌더링은 `src/lib/sanitizeHtml.js`(DOMPurify)를 거치며, 신뢰 도메인(YouTube/Google Maps) `iframe`만 허용. 프로필 외부 링크는 `src/lib/safeLinks.js`로 `https:`/`mailto:`만 허용
  - `src/lib/imageUpload.js`: 업로드 전 브라우저 Canvas에서 자동 리사이징·WebP 압축(미지원 시 기사 JPEG/아바타 PNG 폴백)
  - `src/components/ArticleEditor.jsx` + `src/lib/editorExtensions.js`: Tiptap v2 WYSIWYG(Word·Excel·Google Docs 붙여넣기 정규화, 이미지 캡션, 표, 기존 임베드 보존) + `useLocalDraft.js` 로컬 자동 백업 및 `updated_at` 낙관적 잠금 충돌 감지
  - `src/articleMeta.js`: 연작(`series`) 우선 + TF-IDF 희귀 태그 가중치 추천 알고리즘 (DB/정적 공용)

## 스타일

- `src/styles.css`: Start Bootstrap Clean Blog 테마와 사이트 글꼴 `--font-sans`(Pretendard Variable). 색·모양 토큰(`--ink`, `--accent` 등)은 `src/reporter.css`의 `:root`에 있고 전 화면이 공유
- `src/home.css`: 홈 대표 기사(`.home-hero`), 최신·오늘의 추천 카드(`.home-cards`, 576~1199px는 가로 카드 1열), 많이 읽힌 기사 TOP 3(`.home-top`)
- `src/article.css`: 기사 본문(`.article-body`), 공용 카드(`.article-card`), 카드 페이지 폭(`.page-frame`), 분야 탭(`.category-tabs`)·배지(`.category-badge`), 이어서 읽기(`.article-end`), 반응형 임베드(`.article-embed`), 2열 사진(`.article-photo-pair`)
- `src/reporter.css`: 기자 목록·프로필·로그인·상단 내비게이션 버튼
- `src/studio.css`: WYSIWYG 에디터·스튜디오 대시보드(모바일 375px 한 줄 가로 스크롤 도구막대 포함)
- `src/admin.css`: `/admin` 운영진 관리 화면
- 리디자인 후보는 `docs/`에 정리되어 있으며 아직 확정되지 않았습니다.

## Google Analytics

`src/analytics.js`가 gtag를 한 번만 로드하고, `src/components/AnalyticsTracker.jsx`가 라우트 변경마다 `page_view`와 `document.title`을 설정합니다.

- 프로덕션 빌드 + `REACT_APP_GA_HOSTNAME`(`.env.production`) 호스트에서만 수집합니다. localhost·Netlify 미리보기는 수집하지 않습니다.
- `/login`, `/studio`, `/studio/*`, `/admin`, `/admin/*` 및 404 경로는 독자 지표 오염을 막기 위해 GA4 추적에서 제외합니다.
- GA 태그는 `analytics.js` 한 곳에서만 로드합니다. `public/index.html`에 gtag/GTM 코드를 추가하면 조회수가 중복됩니다.
- 새 공개 정적 라우트를 `App.js`에 추가하면 `AnalyticsTracker.jsx`의 `PAGE_TITLES`에도 제목을 추가하세요.

## 배포

Netlify(`https://g-mag.netlify.app`)로 자동 배포합니다. `g-mag/netlify.toml`에 `NODE_VERSION = "22"`, `CI = "false"` 및 `/* → /index.html` SPA 리다이렉트가 설정되어 있습니다.
