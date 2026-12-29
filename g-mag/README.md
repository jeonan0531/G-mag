# Google Analytics 4

페이지 조회는 `src/components/AnalyticsTracker.jsx`에서 React Router의 화면 이동에 맞춰 전송합니다. 기사 상세는 발행된 DB 기사 또는 정적 기사에서 제목을 확인한 뒤 기록합니다. 첫 접속에는 외부 유입 주소를, 이후에는 이전 페이지 주소를 `page_referrer`로 보냅니다.

- 배포용 설정은 `.env.production`에 있습니다. 측정 ID는 공개 식별자이며 비밀키가 아닙니다.
- `npm run build`로 만든 앱 중 `REACT_APP_GA_HOSTNAME`에 지정된 주소에서만 GA를 로드합니다. 개발 서버, localhost, Netlify 배포 미리보기는 수집하지 않습니다.
- Netlify에서 같은 이름의 환경변수를 지정하면 해당 값이 우선합니다. 도메인이나 측정 ID를 바꾸면 설정을 수정하고 다시 빌드·배포하세요.
- **GA 관리 → 데이터 스트림 → 웹 스트림 → 향상된 측정 → 페이지 조회 → 고급 설정**에서 **브라우저 기록 이벤트에 따른 페이지 변경**을 꺼두세요.
- **Tag Manager → 태그 → Google 태그 `G-SZ7F1GQ437` → 구성 설정 → 구성 매개변수**의 `send_page_view` = `false`를 지우지 마세요. Google 태그가 로드될 때 스스로 `page_view`를 보내기 때문에 코드의 `send_page_view: false`만으로는 막히지 않으며, 이 값이 없으면 첫 화면 조회가 두 번 기록됩니다. 수정한 뒤에는 **제출 → 게시**까지 해야 반영됩니다.
- 2026-11-09부터 2026-12-02 14:27(KST) 무렵까지의 데이터에는 첫 화면 조회 중복이 남아 있습니다. 이 기간을 분석할 때는 같은 `batch_page_id`에서 같은 주소가 10초 안에 반복된 `page_view`를 제외하세요.
- Google 태그나 GTM 설치 코드를 HTML에 추가로 붙이지 마세요. `src/analytics.js`에서 Google 태그를 한 번 로드합니다.
- 운영진 기기는 `https://g-mag.netlify.app/?ga=off`를 한 번 열면 그 브라우저에서 집계되지 않고, `?ga=on`을 열면 다시 집계됩니다. 브라우저별로 저장되므로 다른 브라우저나 앱 안 브라우저에서는 각각 열고, 사이트 데이터를 지웠다면 다시 열어야 합니다. 이 링크를 독자에게 공유하지 마세요.
- 배포 후 실제 사이트에서 홈 → 기사 → 다른 기사 → 뒤로 가기를 수행하고, GA 실시간 보고서 또는 Tag Assistant/DebugView에서 `page_view`와 기사 제목·주소·이전 주소를 확인하세요. 일반 보고서 반영에는 24~48시간이 걸릴 수 있습니다.

## 분야 탭·이어서 읽기 이벤트

`src/analytics.js`의 `trackEvent`가 `page_view`와 같은 조건(프로덕션 빌드, 지정 호스트, 기기 제외 설정)에서만 아래 이벤트를 보냅니다.

| 이벤트 | 시점 | 매개변수 |
| --- | --- | --- |
| `category_select` | 홈·전체 기사 목록에서 분야 탭을 바꿀 때 | `category_id`(`all`/`life`/`arts`/`society`/`language`), `page_type`(`home`/`postlist`) |
| `related_article_click` | 기사 하단 "이어서 읽기" 카드를 누를 때 | `from_article`, `to_article`(기존 기사 폴더 경로 또는 신규 기사 숫자 ID), `position`(1~3) |

- `/postlist`에서 분야만 바꾸는 것(`?category=` 변경)은 `page_view`로 세지 않습니다. 목록에 처음 들어올 때만 한 번 셉니다. 홈의 분야 탭은 주소가 바뀌지 않습니다.
- 보고서·탐색 분석에서 매개변수를 보려면 **GA 관리 → 데이터 표시 → 맞춤 정의 → 맞춤 측정기준 만들기**에서 범위를 **이벤트**로 하여 `category_id`, `page_type`, `from_article`, `to_article`, `position`을 각각 등록하세요. 등록 이전 데이터에는 소급되지 않습니다.

## 기존 기사 64편 이관과 독자 화면 전환

> **웹에서 기사 삭제 기능을 사용하기 시작한 뒤에는 이관 스크립트의 기본 실행과 `--overwrite`를 재실행하지 마세요.** 삭제한 기존 기사도 DB에 없는 기사로 인식해 다시 발행됩니다. 읽기 전용 `--verify`는 삭제된 기사를 누락으로 보고합니다.

Node 22에서 `g-mag/`의 `npm ci`로 개발 의존성까지 설치합니다. 아래 명령은 **저장소 루트**에서 실행합니다.

1. `node scripts/migrate-legacy-articles.mjs --dry-run`으로 네트워크 연결 없이 원본 JSX, 태그, 연작, 이미지 변환, 사진 쌍 17곳 복원과 임베드를 확인합니다. 이군호 교수 인터뷰는 정적 페이지로 유지합니다.
2. 실제 이관에는 `supabase/migrations/001_gmag_init.sql`이 적용된 프로젝트와 루트 `.env.scripts.local`이 필요합니다. `.env.scripts.example`을 참고해 URL과 운영 키를 설정합니다. 운영 키는 프론트 환경변수에 넣지 않습니다.
3. `node --env-file=.env.scripts.local scripts/migrate-legacy-articles.mjs`는 **DB에 없는 기사와 해당 이미지만 추가**합니다. 기존 기사의 제목, 본문, 편집 JSON, 발행·초안 상태를 유지합니다. 기사 ID를 다시 조회해 연작 연결 누락도 보완합니다. 기자 프로필은 최초 생성 후 유지하며 연작은 자동 생성 ID와 구분되는 음수 ID를 사용합니다. DB와 Storage는 별도 요청으로 처리되므로 중간에 실패하면 이미 성공한 작업은 남습니다.
4. `node --env-file=.env.scripts.local scripts/migrate-legacy-articles.mjs --verify`는 읽기 전용입니다. 기본 이관 후 검증과 마찬가지로 원본과 다른 기존 기사를 `건너뜀(수정됨)`으로 표시하고 해당 기사의 이미지 검사는 생략합니다. 기사 누락, 방금 저장한 데이터의 불일치, 연작 오류, 원본과 일치하는 기사의 이미지 오류는 실패로 처리합니다.
5. 이관 확인 후 `g-mag/.env.local` 또는 배포 설정에 `REACT_APP_SUPABASE_URL`, `REACT_APP_SUPABASE_ANON_KEY`를 지정하고 다시 빌드합니다. 설정이 없거나 클라이언트 초기화에 실패하면 정적 기사를 사용합니다. 연결 후 조회 오류가 나면 오류를 표시합니다.

**원본으로 전체 복원할 때만** `node --env-file=.env.scripts.local scripts/migrate-legacy-articles.mjs --overwrite`를 사용하세요. 대상 목록을 출력한 뒤 별도 확인 없이 기존 64편의 로컬 원본을 반영합니다. 웹 편집 내용이 사라지고 `content_json`이 `null`로 초기화되며 초안도 다시 발행됩니다. 먼저 필요한 편집 내용을 백업하세요. `--dry-run`, `--verify`, `--overwrite`는 함께 사용할 수 없습니다.

`node --test scripts/migrate-legacy-articles.test.mjs scripts/legacy-editor.test.mjs`는 로컬 모의 서버에서 초안 보존, 덮어쓰기, 연작 연결 복구, 사진 쌍과 인용문을 검사합니다. 64편 전체를 Tiptap JSON으로 변환하고 다시 HTML로 읽어 강조 범위, 소제목, 링크와 미디어까지 비교합니다. 운영 키가 필요하지 않습니다.

## 스튜디오 임시저장과 충돌 처리

브라우저 백업은 현재 기기의 기자 계정과 기사별로 구분합니다. **임시저장**을 누르면 서버에 저장되고 편집을 이어갈 수 있습니다. 자동 발행일을 사용하는 초안은 처음 발행할 때 한국 날짜로 갱신됩니다. 직접 지정한 날짜와 기존 발행일은 유지됩니다.

서버에 더 최신 수정본이 있으면 이전 백업으로 덮어쓸 수 없습니다. 필요한 내용을 복사하고 새로고침한 뒤 로컬 백업을 버리면 최신 서버 본문을 열 수 있습니다.

참고: [Google의 페이지 조회 측정 안내](https://developers.google.com/analytics/devguides/collection/ga4/views)

## 운영진 화면과 gmag-admin 배포

기존 `001_gmag_init.sql`과 이관 스크립트는 재실행하지 마세요. 감사 기능을 추가하는 경우 아래 운영 모니터링 절차에 따라 `002`를 먼저 적용합니다.

1. 저장소 루트에서 [Supabase CLI](https://supabase.com/docs/reference/cli/supabase-functions-deploy)로 로그인한 뒤 대시보드에서 확인한 프로젝트 참조 ID로 **이 함수만** 배포합니다. 두 소스 파일 `supabase/functions/gmag-admin/index.ts`와 `handler.ts`가 함께 필요합니다.

   ```sh
   npx supabase login
   npx supabase functions deploy gmag-admin --remote=YOUR_PROJECT_REF --use-api
   ```

   `--use-api`는 Docker 없이 서버에서 함수를 번들링합니다. 설치한 CLI의 `npx supabase functions deploy --help`에 `--remote` 대신 `--project-ref`가 표시되면 `npx supabase functions deploy gmag-admin --project-ref YOUR_PROJECT_REF --use-api`를 사용하세요.

   [함수별 설정](https://supabase.com/docs/guides/functions/function-configuration)을 담은 `supabase/config.toml`에서 `gmag-admin`에만 `verify_jwt = false`를 지정했습니다. 대시보드에서 직접 배포하는 경우에도 **Verify JWT with legacy secret** 옵션을 끕니다. 함수가 직접 Bearer 토큰을 `auth.getUser(jwt)`로 검증하고 매 요청마다 활성 운영진 여부와 임시 비밀번호 변경 여부를 DB에서 확인합니다.

2. [함수 환경변수](https://supabase.com/docs/guides/functions/secrets)에서 제공하는 `SUPABASE_URL`과 `SUPABASE_SECRET_KEYS`의 기본 키(없으면 `SUPABASE_SERVICE_ROLE_KEY`)를 사용합니다. 기자 정보는 Supabase REST API로 조회하고 수정합니다. **서버 키는 브라우저와 REACT_APP_* 변수에 넣지 마세요.** 브라우저에는 기존 URL과 공개 키만 설정합니다.

   기본 허용 출처는 `https://g-mag.netlify.app`과 `http://localhost:3000`입니다. 필요할 때만 Edge Function Secrets에 `GMAG_ALLOWED_ORIGINS`를 추가하고 신뢰할 출처를 경로나 끝의 슬래시 없이 쉼표로 구분합니다.

3. 첫 운영진은 연결된 기존 활성 계정을 SQL Editor에서 지정하거나 로컬 CLI로 새 계정을 발급합니다. 아래 예시의 사용자명과 이름을 실제 값으로 바꾸세요.

   ```sql
   update public.gmag_reporters set role = 'admin'
   where username = 'editor01' and is_active and auth_user_id is not null
   returning username, role;
   ```

   ```sh
   node --env-file=.env.scripts.local scripts/manage-reporter.mjs create --username editor01 --name "편집장" --cohorts "5기" --role admin
   ```

4. 프론트를 빌드·배포한 뒤 `/login`에서 다시 로그인합니다. 임시 비밀번호를 변경하고 **관리** 메뉴에서 기자 계정, 전체 기사와 연작을 관리합니다. 임시 비밀번호 카드는 관리 탭을 바꿔도 유지됩니다. 카드를 닫거나 페이지를 새로고침하거나 관리 화면을 떠나면 다시 볼 수 없습니다. 안내 문구를 복사해 당사자에게만 전달하세요. 본인 비밀번호는 `/studio/profile`에서 변경합니다.

**계정 발급(`create_reporter`) 실패 시 재시도 전에 목록을 새로고침해 확인하세요.** 응답이 끊겨도 계정이 생성되었을 수 있습니다. 이미 연결된 기자라면 비밀번호를 초기화하고, 목록에 없는데 아이디가 사용 중이면 Supabase Auth에서 해당 계정을 확인하세요.

함수의 자가 잠금과 마지막 운영진 보호는 이 관리 화면과 함수 호출에 적용됩니다. 직접 실행한 SQL이나 직접 테이블 갱신에는 적용되지 않습니다. 운영진 권한을 해제하면 저장 직후 요청자의 자격을 다시 확인합니다. 자격을 잃었거나 확인할 수 없으면 대상의 기존 권한 복구를 시도합니다. REST 요청은 개별 처리되므로 복구 중 연결이 끊기면 함수 로그의 `restore_admin` 단계와 실제 활성 운영진을 확인하세요.

연작 편집 중 다른 운영진이 추가한 기사는 편집 목록 뒤에 유지합니다. 제목과 기사 연결은 별도 요청이므로 저장 중 연결이 끊기면 새로고침 후 제목과 순서를 확인하세요.

저장소 루트에서 Node 22.18 이상으로 `node --test scripts/gmag-admin.test.mjs`를 실행하면 운영 키 없이 모의 Auth와 메모리 PGlite에서 함수와 RLS를 검증합니다. Deno 환경에서는 `deno check --no-lock supabase/functions/gmag-admin/index.ts`로 타입을 확인할 수 있습니다.

## 기사별 조회수 (`003_gmag_article_views.sql`)

기사 조회수는 `gmag_articles.updated_at`(스튜디오 낙관적 잠금·보안 모니터링)을 건드리지 않도록 별도 테이블 `public.gmag_article_views`와 `public.gmag_increment_article_view` RPC로 관리합니다.

1. Supabase SQL Editor에서 `select to_regclass('public.gmag_articles'), to_regclass('public.gmag_article_views');`를 실행해 `gmag_articles`가 있고 `gmag_article_views`가 없을 때만 [003_gmag_article_views.sql](../supabase/migrations/003_gmag_article_views.sql)을 **한 번** 실행합니다.
2. 적용 전 프론트를 먼저 배포해도 기사·스튜디오·어드민 화면은 오류 없이 동작하며 조회수만 숨겨집니다.
3. 실제 운영 도메인(`REACT_APP_GA_HOSTNAME`)에서 브라우저 세션(`sessionStorage`)당 기사별 1회 카운트하며(운영진 `?ga=off`와 무관), 공개 RPC 기반 참고용 실시간 지표이므로 정밀 유입 분석은 GA4를 기준으로 확인합니다.
4. 검증 명령(저장소 루트, Node 22+): `node --test scripts/article-views.test.mjs`

## 운영 모니터링·보안 감사·텔레그램 리포트

**일일 브리핑은 매일 09:17 KST에 정상일 때도 발송합니다.** 어제와 그 전날의 GA4 방문자·세션·조회수, 어제 인기 기사 3편과 탐색 이벤트를 정리합니다. 일간에는 AI를 호출하지 않습니다. 사이트 장애나 보안 경보는 메시지 맨 위에 표시합니다.

공개 페이지 7곳, 최신 발행 기사 최대 5편과 표지 이미지, 최근 26시간의 보안 이벤트를 확인합니다. 예약 실행 지연에 대비해 조회 기간을 2시간 겹치므로 같은 이벤트가 다음 알림에도 포함될 수 있습니다.

매주 월요일 09:23 KST에는 주간 리포트를 별도로 발송합니다. GA4는 어제까지 7일과 직전 7일을 비교하고, 보안 집계는 실행 시점부터 과거 168시간을 조회합니다. **월요일 주간 리포트가 오지 않으면 GitHub Actions 탭에서 두 워크플로우의 예약 실행이 활성화되어 있는지 확인하세요.** 공개 저장소에 60일 동안 활동이 없으면 [예약 워크플로우가 자동 중지될 수 있습니다](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows). 중지됐다면 해당 워크플로우에서 **Enable workflow**를 선택합니다.

주간에는 텔레그램 요약 직후 같은 채팅에 `gmag-weekly-YYYY-MM-DD.html` 대시보드를 첨부합니다. 파일명 날짜는 생성일(KST)입니다. 파일을 내려받아 브라우저에서 오프라인으로 열 수 있습니다. 봇에 문서 전송 권한이 필요합니다. 보안 점검 결과가 포함되므로 파일을 공개 저장소에 올리지 마세요.

### 최초 적용과 확인

1. 배포 승인 후 공유 Supabase 프로젝트의 참조 ID와 `001` 적용 여부를 확인합니다. SQL Editor에서 `select to_regclass('public.gmag_reporters'), to_regclass('public.gmag_audit_logs');`를 실행합니다. 첫 번째 테이블이 있고 두 번째가 없을 때만 [002_gmag_audit_logs.sql](../supabase/migrations/002_gmag_audit_logs.sql) 전체를 **한 번** 실행합니다. 이미 감사 테이블이 있으면 재실행하지 말고 적용 이력을 확인합니다.
2. [Supabase Dashboard의 Authentication → Configuration → Audit Logs](https://supabase.com/docs/guides/auth/audit-logs)에서 **Write audit logs to the database** 상태를 확인합니다. 공유 프로젝트 전체에 적용되는 설정이므로 다른 앱 운영자와 협의 없이 변경하지 마세요. 테이블을 읽지 못하면 `AUTH_LOG_UNAVAILABLE` 경고가 발생합니다. 테이블이 남아 있으면 저장을 꺼도 조회가 가능하므로 이벤트 0건만으로 저장 상태를 판단할 수 없습니다. 비밀번호 로그인 실패 횟수는 이 로그에서 집계할 수 없습니다.
3. 저장소 루트에서 아래 명령으로 `gmag-admin`만 재배포합니다. CLI 버전별 프로젝트 지정 옵션은 위 배포 항목을 참고하세요.

   ```sh
   npx supabase functions deploy gmag-admin --project-ref YOUR_PROJECT_REF --use-api
   ```

4. 아래 로컬 미리보기와 보관 정리를 생략한 첫 보고서를 확인한 뒤 워크플로우를 사용합니다. 운영진 생성·권한 변경·인증 계정 교체는 심각 경보입니다. 초안 삭제는 정보로 기록하고 발행 기사 삭제는 1건부터 주의, 3건부터 심각으로 분류합니다. 이상이 있으면 운영진 작업 이력과 감사 기록을 비공개로 대조하세요.

### GitHub Actions 설정

저장소 **Settings → Secrets and variables → Actions**에서 다음 값을 등록합니다. 서비스 계정에 해당 GA4 속성의 읽기 권한을 주고 Google Analytics Data API를 사용 설정합니다. 텔레그램 봇에는 지정 단체 채팅에 메시지를 보낼 권한이 필요합니다.

| 종류 | 이름 | 용도 |
|---|---|---|
| Repository secrets | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | 두 작업의 보안 집계와 표본 조회, 주간 보관 정리 |
| Repository secrets | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | 두 작업의 발송 대상. 음수 ID는 부호 포함 |
| Repository secrets | `GA4_SERVICE_ACCOUNT_JSON` | 일일·주간 공용. 한 줄 JSON 또는 base64로 인코딩한 JSON |
| Repository secrets | `GEMINI_API_KEY` | 선택. 누락 또는 호출 실패 시 한국어 규칙 기반 코멘트 사용 |
| Repository variables | `SITE_BASE_URL`, `GA4_PROPERTY_ID`, `GEMINI_MODEL` | 기본값은 각각 `https://g-mag.netlify.app`, `563340664`, `gemini-3.5-flash-lite` |

두 워크플로우 모두 점검 전에 Supabase·텔레그램 시크릿 4개와 `GA4_SERVICE_ACCOUNT_JSON`을 검사합니다. 값이 비었으면 누락된 이름만 표시하고 종료 코드 1로 중단합니다. 주간용 `GEMINI_API_KEY`는 선택 사항입니다.

공개 실행 로그는 건수와 처리 상태만 남깁니다. 키·감사 상세·본문을 디버그 출력하거나 프런트엔드에 넣지 마세요. Gemini에는 집계 수치, 공개 기사 제목과 조회수, 경보 코드와 건수를 최대 2KB의 JSON으로 전달합니다. GA4 제목이 최신 발행 표본과 일치하지 않으면 조회수만 보냅니다. AI 전송을 원치 않으면 키를 비우거나 수동 실행 시 `skip_ai`를 선택하세요.

**Actions → 해당 워크플로우 → Run workflow**에서 일간은 `alerts_only`를 선택하면 이상이 있을 때만 발송합니다. `force_notify`도 선택하면 강제 발송이 우선합니다. 주간은 `days`(1~365)와 `skip_ai`를 지정합니다. 두 작업 모두 Node 22에서 의존성 설치 없이 실행합니다. 주간에는 `g-mag/package-lock.json` 기준 npm 취약점을 별도로 요약하며 일간 침입 경보에는 포함하지 않습니다.

[일간](../.github/workflows/daily-monitor.yml)과 [주간](../.github/workflows/weekly-report.yml)의 [cron](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)은 기본 브랜치에서 UTC 기준으로 동작합니다.

- 일간 기본값은 `17 0 * * *`와 `--window-hours 26`입니다. 하루 두 번(09:17, 21:17 KST)으로 바꾸려면 `17 0,12 * * *`와 `--window-hours 14`로 설정해 2시간 겹침을 유지하세요.
- 주간 기본값은 `23 0 * * 1`입니다. 금요일은 `23 0 * * 5`, 매일은 `23 0 * * *`로 변경합니다. 격주는 주간 파일의 주차 검사 주석을 해제하고 예약 실행용 `DAYS` 기본값을 14로 바꿉니다.

### 로컬 실행

Node 22 이상에서 저장소 루트의 `.env.scripts.example`을 `.env.scripts.local`로 복사해 설정합니다. 로컬에서는 `GA4_SERVICE_ACCOUNT_FILE`로 JSON 파일 경로를 지정할 수도 있습니다. 아래 미리보기 명령은 예시 데이터만 사용하며 네트워크 호출, npm 실행, 발송, 삭제가 없습니다. `--save-html <경로>`는 `--dry-run`과 함께 사용하며 기존 파일을 덮어쓰지 않습니다.

```sh
node scripts/monitoring/daily-monitor.mjs --dry-run
node scripts/monitoring/weekly-report.mjs --dry-run
node scripts/monitoring/weekly-report.mjs --dry-run --save-html ../gmag-preview.html
```

다음 명령은 실제 조회와 발송을 수행합니다.

```sh
node --env-file=.env.scripts.local scripts/monitoring/daily-monitor.mjs --window-hours 26
node --env-file=.env.scripts.local scripts/monitoring/weekly-report.mjs --days 7 --skip-ai --skip-prune
```

- 일간은 `--alerts-only`로 정상 발송을 끄고 `--force-notify`로 강제 발송합니다. 보안 조회 범위는 1~8760시간입니다. Supabase 주소와 키가 모두 비어 있으면 보안 점검을 생략합니다. 일간 CLI는 GA4 키가 없으면 조회를 생략하고, 조회 오류가 나도 나머지 점검과 알림을 계속합니다.
- 주간은 `--skip-html`로 요약만 보냅니다. 요약 전송이 실패하면 첨부를 시도하지 않습니다. 첨부만 실패한 경우 재실행하면 요약도 다시 발송됩니다.
- 두 CLI 모두 `--skip-ga4`, `--skip-security`, `--skip-health`, `--skip-telegram`을 지원합니다. 보안 조회를 생략하면 기사·표지 표본과 보관 정리도 생략합니다.

**주간 기본 실행은 수동 실행을 포함해 180일이 지난 G-mag 감사 로그를 삭제합니다.** 발송만 끄는 `--skip-telegram`은 삭제를 막지 않습니다. 로컬에서 삭제를 막으려면 `--skip-prune`을 함께 사용하세요. 정리가 실패하면 주간 보안 섹션에 안내를 추가해 발송합니다. 기사 표본 조회가 실패하면 기존 보안 경보는 유지하고 `articles.unavailable` 경고와 함께 기본 공개 페이지만 점검합니다. 경보가 있어도 점검과 발송이 정상적으로 끝나면 종료 코드는 0입니다. 보안 집계·GA4 조회 오류, 점검 실행 오류 또는 발송 실패 시 1을 반환합니다.

# Getting Started with Create React App

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The page will reload when you make changes.\
You may also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
