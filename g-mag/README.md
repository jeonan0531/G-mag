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
