# AGENTS.md — Meter Control

## Project rules

- The current application source of truth is `src/current/Meter-Control.html`.
- Keep the application as a self-contained HTML/CSS/JavaScript PWA unless a separately approved change introduces a build system.
- Preserve the existing IndexedDB database name (`MeterControlDB`), database schema compatibility, user data, apartments, meters, tariffs, reading history, photos, sync queue, and backup/restore behavior.
- Water is one meter type: `water` / «Вода». Do not split it into hot and cold water.
- Keep release snapshots under `releases/vX.Y.Z/`; do not overwrite older release snapshots.
- Keep `APP_VERSION`, the HTML title, and `version.json` in sync for every release.
- Update the Service Worker cache version for every application release. The deployment workflow also normalizes the cache name from `version.json`.
- Do not put API secrets, tokens, or private credentials in HTML, JavaScript, JSON, workflow files, or documentation. Server-side secrets belong in the backend's secret properties.

## Git workflow

- Never push directly to `main` and never rewrite its history.
- Work in a descriptive feature/fix branch and submit a Pull Request to `main`.
- Do not merge a Pull Request without the repository owner's explicit approval.
- A feature branch push must not publish the production PWA.
- GitHub Pages production deployment is triggered by a push to `main` after an approved merge, or by a manual workflow dispatch explicitly selected on `main`.

## PWA publication

- The permanent production URL is `https://shaman7.github.io/Meter-Control/`.
- Publish the latest accepted version, not version-specific URLs.
- The production entry point must be generated as root `index.html` from `src/current/Meter-Control.html`.
- The deploy workflow must rewrite nested development asset paths for root hosting, include the manifest, icons, Service Worker, and the current source snapshot required by the Service Worker's app shell.
- Keep the GitHub Pages artifact self-contained in `dist/`; do not publish repository documentation, source-control metadata, or secrets.
- Do not claim that a release is live until the GitHub Pages deployment workflow succeeds.
- The workflow validates that the HTML `APP_VERSION` matches `version.json`, creates build metadata, and aligns the Service Worker cache name with the version.
- GitHub Pages must use **GitHub Actions** as its deployment source. If Pages has not been configured, explain the one-time repository setting required; do not silently change repository settings.

## Validation and reporting

- Run syntax/static checks for inline JavaScript and the Service Worker when practical.
- Check that the deployment artifact contains `index.html`, `sw.js`, `manifest.webmanifest`, `version.json`, and the referenced icon.
- Distinguish static validation, successful GitHub Actions deployment, browser testing, and real-device testing. Never report one as another.
- Report the exact version and commit deployed, and whether the permanent URL was verified.
- For changes to application behavior, document manual browser/device checks that remain outstanding.
