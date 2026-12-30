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

**기자 삭제(`delete_reporter`)**는 본인 계정이 아니고 운영진(`role = 'admin'`)이 아니며 작성한 기사(발행·임시저장 모두 포함)가 **0편**인 일반 기자에게만 허용됩니다. 운영진 계정은 먼저 역할을 `기자`로 변경한 뒤 삭제하세요. 삭제는 `gmag_reporters` 행을 먼저 제거한 뒤 `<username>@gmag.local` 일치 검증을 거쳐 Supabase Auth 계정을 정리합니다. 만약 DB 삭제 후 Auth 삭제만 실패(HTTP 500)했다면 목록을 새로고침하고 Supabase Auth에서 해당 `<username>@gmag.local` 계정을 수동 삭제하세요. 기존에 업로드된 Storage 파일(`gmag-avatars`/`gmag-article-images`)은 자동 삭제되지 않으므로 필요 시 Storage에서 별도로 정리합니다.

함수의 자가 잠금과 마지막 운영진 보호는 이 관리 화면과 함수 호출에 적용됩니다. 직접 실행한 SQL이나 직접 테이블 갱신에는 적용되지 않습니다. 운영진 권한을 해제하면 저장 직후 요청자의 자격을 다시 확인합니다. 자격을 잃었거나 확인할 수 없으면 대상의 기존 권한 복구를 시도합니다. REST 요청은 개별 처리되므로 복구 중 연결이 끊기면 함수 로그의 `restore_admin` 단계와 실제 활성 운영진을 확인하세요.

연작 편집 중 다른 운영진이 추가한 기사는 편집 목록 뒤에 유지합니다. 제목과 기사 연결은 별도 요청이므로 저장 중 연결이 끊기면 새로고침 후 제목과 순서를 확인하세요.

저장소 루트에서 Node 22.18 이상으로 `node --test scripts/gmag-admin.test.mjs`를 실행하면 운영 키 없이 모의 Auth와 메모리 PGlite에서 함수와 RLS를 검증합니다. Deno 환경에서는 `deno check --no-lock supabase/functions/gmag-admin/index.ts`로 타입을 확인할 수 있습니다.

## 기사별 조회수 (`003_gmag_article_views.sql`)

기사 조회수는 `gmag_articles.updated_at`(스튜디오 낙관적 잠금·보안 모니터링)을 건드리지 않도록 별도 테이블 `public.gmag_article_views`와 `public.gmag_increment_article_view` RPC로 관리합니다.

1. Supabase SQL Editor에서 `select to_regclass('public.gmag_articles'), to_regclass('public.gmag_article_views');`를 실행해 `gmag_articles`가 있고 `gmag_article_views`가 없을 때만 [003_gmag_article_views.sql](../supabase/migrations/003_gmag_article_views.sql)을 **한 번** 실행합니다.
2. 적용 전 프론트를 먼저 배포해도 기사·스튜디오·어드민 화면은 오류 없이 동작하며 조회수만 숨겨집니다.
3. 실제 운영 도메인(`REACT_APP_GA_HOSTNAME`)에서 브라우저 세션(`sessionStorage`)당 기사별 1회 카운트하며(운영진 `?ga=off`와 무관), 공개 RPC 기반 참고용 실시간 지표이므로 정밀 유입 분석은 GA4를 기준으로 확인합니다.
4. 검증 명령(저장소 루트, Node 22+): `node --test scripts/article-views.test.mjs`

## 공개 기자단과 테스트 계정 (`004_gmag_public_reporters_visibility.sql`)

1. 저장소 루트에서 `node --test scripts/public-reporters.test.mjs`로 메모리 PGlite에서 노출 조건과 권한을 확인합니다. 의존성은 `g-mag/`에서 `npm ci`로 설치합니다.
2. 적용 승인 후 Supabase SQL Editor에서 대상 프로젝트와 `select to_regclass('public.gmag_public_reporters');` 결과를 확인합니다. 기존 뷰가 있는 환경에서 뷰 소유자 권한으로 [004 마이그레이션](../supabase/migrations/004_gmag_public_reporters_visibility.sql) 전체를 **한 번만** 실행합니다. `001`과 이관 스크립트를 재실행하지 마세요.
3. 로그아웃 상태에서 `/reporters`와 발행 기사 작성자 링크를 확인합니다. 활성 일반 기자는 기사 없이도 표시됩니다. 운영진과 비활성 계정은 발행 기사가 있어야 표시되며 초안은 세지 않습니다. 발행 기사가 있는 과거 기수의 프로필도 유지됩니다.

사용이 끝난 테스트 계정은 다른 운영진이 **관리 → 기자 관리 → 정보 수정 → 활성 계정** 체크를 해제한 뒤 **정보 저장**을 눌러 비활성화합니다(`is_active = false`). 먼저 대상 아이디와 발행 기사 유무를 확인하세요. 이 마이그레이션은 계정 상태나 기사를 수정하지 않습니다. 익명 독자는 원본 계정 테이블을 읽을 수 없으므로 공개 뷰의 소유자 접근 방식과 `security_barrier = true`를 유지합니다.

## GA4 BigQuery 60일 만료 점검과 로컬 백업

[BigQuery 샌드박스](https://docs.cloud.google.com/bigquery/docs/sandbox)에서는 테이블과 파티션에 60일 만료 제한이 있습니다. 실제 남은 기간은 [테이블 목록 API](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/tables/list)의 `expirationTime`으로 확인합니다. 테이블 이름의 날짜는 이벤트 날짜입니다.

### 서비스 계정과 권한

저장소 루트의 `.env.scripts.local`에서 기존 `GA4_SERVICE_ACCOUNT_JSON`(한 줄 JSON 또는 base64)이나 `GA4_SERVICE_ACCOUNT_FILE`을 사용합니다. 둘 다 있으면 JSON을 우선합니다. 기본 프로젝트는 `german-magazine`, 데이터세트는 `analytics_563340664`입니다. 다른 대상은 `BQ_PROJECT_ID`, `BQ_DATASET_ID`로 지정하고 대상별로 백업 폴더를 분리하세요.

1. Google Cloud 콘솔에서 프로젝트와 **API 및 서비스 → 사용 설정된 API 및 서비스 → BigQuery API**를 확인합니다. GA4 속성 접근 권한과 BigQuery IAM은 별개입니다.
2. **BigQuery → Explorer → 프로젝트 → Datasets → 대상 데이터세트 → Share → Manage permissions**에서 서비스 계정을 주 구성원으로 추가합니다. [데이터세트 액세스 관리](https://docs.cloud.google.com/bigquery/docs/control-access-to-resources-iam)와 [사전 정의 역할](https://docs.cloud.google.com/bigquery/docs/access-control)을 참고해 아래 역할 중 하나를 해당 데이터세트에 부여합니다.

| 용도 | 필요한 권한 | 권장 역할 |
| --- | --- | --- |
| 만료 점검 | `bigquery.tables.list` | BigQuery Metadata Viewer (`roles/bigquery.metadataViewer`) |
| 스키마·행 백업 | 위 권한과 `bigquery.tables.get`, `bigquery.tables.getData` | BigQuery Data Viewer (`roles/bigquery.dataViewer`) |

HTTP 403이면 서비스 계정과 대상 ID, API 활성화 상태, 오류에 표시된 작업의 IAM 권한과 조직의 접근 제한을 확인합니다. 목록 요청이 거부되면 만료 현황은 알 수 없습니다. 이 스크립트는 `bigquery.readonly` 범위로 REST API를 호출하며 SQL 작업을 만들지 않습니다.

### 실행과 확인

Node.js 22 이상에서 저장소 루트에서 실행합니다. 처음 두 명령은 인증과 네트워크 요청, 파일 쓰기 없이 동작합니다.

```sh
node scripts/backup-bigquery-ga4.mjs --help
node scripts/backup-bigquery-ga4.mjs --dry-run
node --env-file=.env.scripts.local scripts/backup-bigquery-ga4.mjs --status
node --env-file=.env.scripts.local scripts/backup-bigquery-ga4.mjs --out .backups/bigquery
```

- `--status`는 행을 읽거나 파일을 쓰지 않습니다. `events_*` 테이블 수, 날짜 범위, 만료 시각(UTC), 현재부터 14일 이내 만료 건수와 가장 빠른 만료 시각을 표시합니다. 일중 테이블도 집계하며 비표준 접미사는 숨깁니다.
- 옵션 없이 실행하면 `.backups/bigquery`에 백업합니다. `events_YYYYMMDD`만 대상으로 [스키마](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/tables/get)는 `.schema.json`, [행](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/tabledata/list)은 한 줄에 한 객체씩 `.jsonl`로 저장합니다. 중첩 필드와 배열을 복원하고 큰 정수 등 API가 문자열로 전달한 값은 그대로 보존합니다. 완료 후 `manifest.json`에서 이번 실행의 저장 건수와 건너뛴 날짜를 확인하세요.
- 이미 있는 날짜별 JSONL은 건너뜁니다. [GA4 일별 테이블은 최대 3일간 갱신될 수 있으므로](https://support.google.com/analytics/answer/7029846) 늦게 도착한 이벤트 반영이나 손상 파일 복구가 필요할 때 백업 명령에 `--force`를 추가하세요. 대상 날짜 전체를 다시 내려받아 교체합니다.
- 원시 이벤트에는 사용자 식별자 등이 포함될 수 있습니다. 접근을 제한한 로컬 폴더에 보관하고 공개 저장소, CI 로그나 채팅에 올리지 마세요. `.backups/`는 Git에서 제외됩니다. 다른 경로를 지정할 때는 해당 경로의 공개 여부를 확인합니다.

### 콘솔에서 만료 해제

1. 만료가 가까운 데이터부터 백업합니다. 샌드박스라면 비용과 운영 승인을 확인한 뒤 프로젝트에 Cloud Billing을 연결해 업그레이드합니다. 업그레이드 후에도 기존 만료 설정을 확인하세요.
2. 새 테이블은 **데이터세트 → Details → Edit details → Default table expiration**에서 **Enable table expiration**을 해제하고 저장합니다. [데이터세트 기본값 변경](https://docs.cloud.google.com/bigquery/docs/updating-datasets)은 기존 테이블에 소급되지 않습니다.
3. 기존 테이블은 **Overview → Tables → 대상 테이블 → Edit → Edit details → Expiration time**에서 만료 없음을 선택해 저장합니다. 콘솔에 해제 옵션이 보이지 않으면 권한 있는 운영자가 Cloud Shell에서 `bq update --expiration 0 german-magazine:analytics_563340664.events_YYYYMMDD`의 날짜를 실제 값으로 바꿔 테이블별로 실행할 수 있습니다. [기존 테이블 만료 변경](https://docs.cloud.google.com/bigquery/docs/managing-tables)에 따라 과거 시각을 지정하면 즉시 삭제되므로 주의하세요.
4. `--status`로 대상 테이블에 **만료 없음**이 표시되는지 확인합니다. 별도 파티션 만료 정책이 있다면 콘솔에서 따로 확인합니다. 백업용 서비스 계정에는 설정 변경 권한을 추가할 필요가 없습니다.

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
