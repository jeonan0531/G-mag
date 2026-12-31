# Repository Guidelines

## Project Structure & Module Organization

`g-mag/` contains the React 18 magazine app, built with Create React App, React Router 6, Bootstrap 5, Supabase, and Tiptap v2.

- `g-mag/src/pages/`: route components (reader pages, `/reporters`, `/reporter/:username`, `/login`, `/studio*`, `/admin`) and preserved legacy static article folders used for static fallback.
- `g-mag/src/components/`: shared UI (`SeriesNav`, `ShareButton`, `ScrollToTopButton`, `CategoryTabs`, `ViewCount`, `ArticleInfo`), analytics, route guards (`ProtectedRoute`, `AdminRoute`), WYSIWYG editor (`ArticleEditor`, `ArticleMetadata`), and admin tab panels.
- `g-mag/src/contexts/`, `hooks/`, `lib/`, `services/`: auth state, data fetching/CRUD services (`articles`, `reporters`, `admin`), Supabase client, HTML sanitization (`sanitizeHtml`), safe URL validation (`safeLinks`), WebP image compression/upload (`imageUpload`), and Tiptap extensions.
- `g-mag/src/styles.css`, `home.css`, `article.css`, `reporter.css`, `studio.css`, `admin.css`: theme, home, article, reporter, studio, and admin styles.
- `g-mag/public/`: static assets and the HTML shell. Tests sit beside source files.
- `supabase/`: PostgreSQL/RLS/Storage migrations (`migrations/001_gmag_init.sql`, additive security audit migration `migrations/002_gmag_audit_logs.sql`, additive article views migration `migrations/003_gmag_article_views.sql`, additive public reporters visibility migration `migrations/004_gmag_public_reporters_visibility.sql`), function config (`config.toml`), and `functions/gmag-admin/` Edge Function.
- `scripts/`: operator CLI (`manage-reporter.mjs`), legacy migration script (`migrate-legacy-articles.mjs`), GA4 view backfill (`backfill-article-views.mjs`), BigQuery 60-day expiry check/backup (`backup-bigquery-ga4.mjs`), Telegram/GA4/security monitoring & reporting scripts (`scripts/monitoring/`), and Node.js regression tests.
- `.github/workflows/`: scheduled GitHub Actions for daily Telegram briefing (`daily-monitor.yml`) and weekly summary + HTML dashboard report (`weekly-report.yml`).
- `docs/`: proposed designs and analytics reports; these are not finalized requirements.

## Build, Test, and Development Commands

Run `cd g-mag` first (Node 22+, see `g-mag/.nvmrc`); the root lockfile is unused.

- `npm ci`: install dependencies from the app lockfile.
- `npm start`: launch the development server at `localhost:3000`.
- `npm run build`: produce the deployment bundle in `g-mag/build/`.
- `npm test`: run tests in watch mode.
- `$env:CI='true'; npm test` (PowerShell) or `npm test -- --watchAll=false`: run Jest tests once.
- `npm test -- --watchAll=false articlePaths`: run matching tests only.
- Inside hidden-folder worktrees (such as `.paseo`), CRA's default Jest glob may report `No tests found`; run `$env:CI='true'; cmd /c 'npm test -- --testMatch "**/src/**/*.test.{js,jsx}"'` instead.
- From repo root (Node 22+): `node --test scripts/article-views.test.mjs scripts/backfill-article-views.test.mjs scripts/migrate-legacy-articles.test.mjs scripts/legacy-editor.test.mjs scripts/gmag-admin.test.mjs scripts/public-reporters.test.mjs scripts/backup-bigquery-ga4.test.mjs scripts/monitoring/monitoring.test.mjs scripts/monitoring/securityCheck.test.mjs scripts/monitoring/reports.test.mjs`.

## Coding Style & Naming Conventions

Follow surrounding code; newer JavaScript/JSX uses two-space indentation, double quotes, and semicolons. Use PascalCase for components and camelCase for functions and variables. CRA supplies ESLint through `react-app` and `react-app/jest`; there is no separate lint script or configured formatter. Use `.article-body` classes in `article.css` for article content.

## Backend, Security & Routing Rules

- **Shared Supabase project**: Keep all database objects prefixed with `gmag_` and Storage buckets prefixed with `gmag-`. Never relax `AS RESTRICTIVE` Storage guards or RLS checks verifying active `gmag_reporters` membership.
- **Secrets**: Only `REACT_APP_SUPABASE_URL` and the publishable key (`sb_publishable_...`) may appear in frontend code or `.env.production`. Never commit `.env.local`, `.env.scripts.local`, `sb_secret_...` keys, Google service account JSON files, or Telegram/Gemini tokens. Keep public GitHub Actions logs free of usernames, article titles, report bodies, and credentials.
- **URL compatibility**: Preserve existing public URLs (`/post/:name/:id`, `/post/:cohort/:name/:id`) alongside new numeric article URLs (`/post/:id`), `/reporters`, and `/reporter/:username` via `articlePaths.js`.
- **Analytics**: Keep `/login`, `/studio*`, `/admin*`, and 404 routes excluded from GA4 `page_view` tracking in `AnalyticsTracker.jsx`.
- **Production data**: The 64 legacy articles are already migrated to Supabase. Do not re-run `001_gmag_init.sql` or `scripts/migrate-legacy-articles.mjs` against production after web edits/deletions. Consult `CLAUDE.md` and `g-mag/README.md` for full operational details.

## Testing Guidelines

Use Jest and React Testing Library; colocate tests as `*.test.js` or `*.test.jsx` with descriptive behavior-based names. Cover affected routing, auth/RLS guards, sanitization, editor behavior, rendering, and analytics behavior. When modifying legacy static fallback data, keep `articlePaths.test.js` and `articleMeta.test.js` passing (categories `life`/`arts`/`society`/`language`, 1–5 tags without `#`). Before submitting code changes, run Jest tests and the production build; inspect desktop and mobile (`375px`) responsive layouts for visual changes.

## Commit & Pull Request Guidelines

Follow recent history with concise imperative subjects, such as `Fix mobile layout overflow` or `Add admin dashboard and gmag-admin Edge Function`. Keep commits focused and avoid committing untracked draft manuscripts (`*.docx`) or exploratory `docs/` files unless explicitly intended. Pull requests should explain the change, record validation commands/results, and include desktop/mobile screenshots for visible changes.
