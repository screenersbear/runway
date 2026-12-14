# Let The King See (runway): notes for Claude

A small single-page web app (`index.html`, `sw.js`, `manifest.json`) published on GitHub Pages at
https://screenersbear.github.io/runway/ (the old address: it now only moves people to https://letthekingsee.github.io/). `deploy.command` is a Mac shortcut for add, commit, push.
His money numbers live only in the browser's storage on each device (`localStorage` key `runway_v1`).

## Files

- `index.html`: the screens and the app's main logic.
- `styles/look.css`, `styles/look-parts.css`: the JOB SYSTEM look (Figtree from `fonts/`, ink, paper, the green
  screen for cash on hand, tangerine buttons). Keep each file under 300 lines.
- `lib/agent-entries.js`: how a crew entry changes the money data (pure, unit tested).
- `lib/agent-crypto.js`: the device key pair and opening a locked entry (WebCrypto).
- `lib/agent-sync.js`: finding the GitHub key, sending the device's public key once, checking the inbox.
- `lib/agent-view.js`: the crew line on Income, the note, the tab dot and the Crew logging sheet.

## Crew logging

The crew (Rose, in JOB SYSTEM) logs each invoice sent and payment received here at the same time she logs it in
Dubsado, with `runway_log.py` from the studio's steps/tools. It goes through his private repo
`screenersbear/rounds-data`, folder `runway/`:

- `keys.json`: the public key of each of his devices (RSA-OAEP, SHA-256, 3072 bits). A device makes its own pair
  in the browser; the private key can't be taken out of it. A device adds its own key once, then writes only the
  day it was last used (`seen`, at most once a week) so the crew's script can skip devices gone for good. Anyone who
  can add to the repo could add a key of their own: the Crew logging sheet lists every device so he can check.
- `inbox.json`: `{version: 1, entries: [{id, at, for: {deviceId: [base64 blocks]}}]}`. Each entry is locked
  separately for every device listed then. The crew's script keeps no copy of what it locked, and nothing in either
  file is an amount, a name or a date of his money.

The app checks the inbox every 5 seconds while it is open (a "not modified" answer costs nothing), opens new entries,
adds them to Income and remembers their ids so a copy or a restored backup never adds them twice.
An entry with an invoice number (`ref`) only ever matches a row with that number. A payment smaller than what's owed
marks part paid and leaves the rest open. A payment the crew logs asks which account it went into ("Add to an
account"), so cash on hand stays right. It uses its own
pasted key first, then the key Rounds or the notebooks already keep on this site, so usually nothing needs pasting.
`sw.js` never caches GitHub answers.

Entries arrive only while the app is open (and the moment it opens); nothing is pushed to a closed app.
When a device not seen before appears in `keys.json`, the Income line says so until he opens the Crew logging sheet,
where he can remove any device that isn't his.

## The move to its own address (Starky, 2026-12-14: "Move it")

Every app on screenersbear.github.io shares one browser storage, so a script from any of those public repos could read
this app's data and use its device key. The app moves to an address of its own: a GitHub organization's site
(`<org>.github.io`), set as `NEW_HOME` in `lib/move-rules.js`. Empty means nothing moves. Since 2026-12-14 the
new address is https://letthekingsee.github.io/ (organization `letthekingsee`, repo `letthekingsee/letthekingsee.github.io`).

- At the old address (`movesFrom`), the app shows only the move screen (`lib/move-view.js`): save the move file (his
  data and the GitHub key crew logging uses, through the share sheet or a download), open the new address, then wipe
  this old copy (its data, the `runway-sync` store, its key on the crew's list, its `runway-*` caches and its worker;
  never Rounds' or the notebooks'). The crew's loop runs there only where logging was already on
  (`startIfSetUp`), so no new key is ever made at the old address.
- At the new address, an empty app offers MOVING IN? and brings the move file in (`bringIn`, also through Import),
  using its GitHub key only when this device has none. iPhone Home Screen apps keep their own storage, apart from
  Safari's, so the move goes through a file he picks inside the new Home Screen app.
- Keys in `runway/keys.json` note the address they were made at (`home`); the device list marks keys from elsewhere
  "(old address)".
- After the move, the app's code lives in the new repository (`letthekingsee/letthekingsee.github.io`): change the app
  there. This repository keeps the same code frozen so the old address can move people and wipe itself; change it only
  for the move screen.

Never write an amount, a client name, an invoice detail or a key into this repo: it is public.

## Checks from a cloud session (Linux)

- `npm test`: unit tests and page tests (the whole app in jsdom, with GitHub stood in for).
- `npm run test:e2e`: Playwright on a phone-sized screen with screenshots in `tests/e2e/shots/`; needs a browser
  (his Mac, or a cloud session that has Playwright's).
- `secondlook.json` plugs the app into Second Look.

If you change cached files, bump the cache name in `sw.js` so phones pick up the new version.

## Stays on the Mac

Nothing.

Public repo: no personal files. Cloud sessions are the backup for when the Mac is off.
