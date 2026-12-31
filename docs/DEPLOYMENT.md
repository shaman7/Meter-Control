# PWA deployment

## Production address

The application uses one permanent URL:

`https://shaman7.github.io/Meter-Control/`

It always serves the latest version accepted into `main`. Do not create a new public URL for every application version.

## Source and publication layout

- Application source: `src/current/Meter-Control.html`
- Version metadata: `version.json`
- PWA manifest: `manifest.webmanifest`
- Service Worker source: `sw.js`
- Icons: `icons/`
- Published artifact: generated `dist/` directory (not committed)

The GitHub Actions workflow creates `dist/index.html` from the current application source. It rewrites the manifest, icon, and Service Worker URLs from the nested source layout to the repository root. It also copies the manifest, icons, Service Worker, version metadata, and the source HTML path used by the Service Worker's offline app shell.

No bundler, npm install, or native compilation is required for the current self-contained HTML application. The workflow performs a packaging/build step and validation before uploading the GitHub Pages artifact.

## Versioning

For every release:

1. Update the `APP_VERSION` constant and HTML title in `src/current/Meter-Control.html`.
2. Update the `version` value in `version.json`.
3. Update `CHANGELOG.md` and create an immutable snapshot in `releases/vX.Y.Z/`.
4. Keep `sw.js` cache naming aligned with the release. The workflow normalizes the cache name using `version.json` during packaging.
5. Confirm that the workflow's version check passes.

The workflow fails if the HTML application version and `version.json` disagree.

## Normal release flow

1. Develop on a feature branch. Do not push directly to `main`.
2. Open a Pull Request to `main`.
3. Review and test the changes. Merge only after the repository owner's approval.
4. A push to `main` starts `.github/workflows/deploy.yml`.
5. GitHub Actions packages and validates the application, then deploys it to GitHub Pages.
6. Confirm the deployment job is successful and open the permanent URL.
7. Check the visible application version and `version.json` at the production URL.

A push to a feature branch does not publish production.

## Manual deployment

The workflow supports **Actions → Deploy Meter Control PWA → Run workflow**. Production deployment is permitted only when the selected ref is `main`. A manual run from another branch may validate/package the candidate but will not publish it.

## One-time GitHub Pages configuration

In the repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The workflow cannot deploy through the Pages deployment API while Pages is configured to publish from a branch. Repository settings may require an owner to make this one-time change.

## Offline behavior and updates

- GitHub Pages serves the PWA over HTTPS, which is required for Service Worker and installation support.
- The Service Worker cache name changes with the application version.
- On activation, the Service Worker removes older `meter-control-pwa-*` caches and claims open clients.
- A browser may briefly continue displaying an already-open cached page. Reload after the new deployment completes; if necessary, close and reopen the installed PWA.
- Offline operation is available only after the application shell has been loaded successfully at least once.
- Local readings remain in the browser's IndexedDB. Do not clear browser site data without exporting a backup.
- OCR and remote synchronization still require their configured network services.

## What each status means

- **Packaged/validated:** static build checks passed; not proof that Pages is live.
- **Deployment successful:** GitHub Pages accepted and published the artifact.
- **Browser verified:** the permanent URL was opened and the served version checked.
- **Device verified:** camera, installation, offline behavior, and relevant workflows were tested on a real phone.

Never describe the PWA as device-tested based only on a successful Actions run.
