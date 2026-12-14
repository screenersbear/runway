# Runway: notes for Claude

A small single-page web app (`index.html`, `sw.js`, `manifest.json`) published on GitHub Pages at
https://screenersbear.github.io/runway/. `deploy.command` is a Mac shortcut for add, commit, push.

## Checks from a cloud session (Linux)

No test suite yet. Before pushing, open `index.html` with Playwright (preinstalled in cloud sessions)
and check it loads with no console errors. If you change cached files, bump the cache name in `sw.js`
so phones pick up the new version.

## Stays on the Mac

Nothing.

Public repo: no personal files. Cloud sessions are the backup for when the Mac is off.
