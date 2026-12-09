# Repository Guidelines

## Project Structure & Module Organization

`g-mag/` contains the React 18 magazine app, built with Create React App, React Router 6, and Bootstrap 5.

- `g-mag/src/pages/`: route components, reporter metadata, and article folders containing JSX, images, and original manuscripts.
- `g-mag/src/components/`: shared navigation and analytics components.
- `g-mag/src/articlePaths.js`: shared article-directory, URL, and lookup helpers.
- `g-mag/src/styles.css` and `article.css`: site theme and article styles.
- `g-mag/public/`: static assets and the HTML shell. Tests sit beside source files.
- `docs/`: proposed designs; these are not finalized requirements.

## Build, Test, and Development Commands

Run `cd g-mag` first; the root lockfile is unused.

- `npm ci`: install dependencies from the app lockfile.
- `npm start`: launch the development server at `localhost:3000`.
- `npm run build`: produce the deployment bundle in `g-mag/build/`.
- `npm test`: run tests in watch mode.
- `npm test -- --watchAll=false`: run tests once.
- `npm test -- --watchAll=false articlePaths`: run matching tests only.

## Coding Style & Naming Conventions

Follow surrounding code; newer JavaScript/JSX uses two-space indentation, double quotes, and semicolons. Use PascalCase for components and camelCase for functions and variables. CRA supplies ESLint through `react-app` and `react-app/jest`; there is no separate lint script or configured formatter. Use the `.article-body` classes in `article.css` for new articles.

## Article Content & Routing

Store articles under `src/pages/<reporter>/<id>/` or `src/pages/<cohort>/<reporter>/<id>/`, relative to `g-mag/`. Preserve exact filenames: `Content.jsx`, required `배경.png`, and optional `미리보기.png`. Register articles in reporter metadata and new reporters in `reporters.jsx`. Use `articlePaths.js` helpers, including cohort-aware `findArticle`, and preserve existing public URLs. Consult `CLAUDE.md` for the full registration workflow.

## Testing Guidelines

Use Jest and React Testing Library; colocate tests as `*.test.js` or `*.test.jsx` with descriptive behavior-based names. No coverage threshold is configured. Cover affected routing, rendering, and analytics behavior. When adding articles, update content-dependent expectations in `articlePaths.test.js`. Also add the article to `src/articleMeta.json` under its `articleDirectory` key with `{ category, tags }` (category ids `life`/`arts`/`society`/`language`, 1–5 tags without `#`); `articleMeta.test.js` fails on missing entries. Before submitting code changes, run tests and the production build; inspect responsive layouts and article images for visual changes.

## Commit & Pull Request Guidelines

Follow recent history with concise imperative subjects, such as `Fix mobile layout overflow` or `Add fourth-cohort articles`. Keep commits focused. Pull requests should explain the change, link related issues when applicable, record validation commands/results, and include desktop/mobile screenshots for visible changes.
