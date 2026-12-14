// The app in a phone-sized browser with GitHub stood in for: it opens with no errors, the crew's logging turns on with
// a pasted key (and on its own with the key Rounds has), its public key goes up once, an invoice and a payment locked
// the standard way land on the Income screen within seconds, nothing about money is ever sent out, and every button
// is big enough to tap. Pictures of each screen go to tests/e2e/shots/ for the fresh-eyes review.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(ROOT, 'tests/e2e/shots');
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const URL_ = `http://127.0.0.1:${server.address().port}/index.html`;

const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok' : 'FAIL'} - ${what}`); };

/* GitHub, stood in for: one repo's files, versions, "not modified", and every write kept for checking. */
function fakeGitHub() {
  const files = {}, writes = [];
  let version = 0;
  const handle = async (route) => {
    const req = route.request();
    const m = /\/repos\/screenersbear\/rounds-data\/contents\/(.+)$/.exec(new URL(req.url()).pathname);
    if (!m || req.headers().authorization !== 'Bearer fake1') return route.fulfill({ status: 401, body: '{}' });
    const name = m[1];
    if (req.method() === 'PUT') {
      const body = JSON.parse(req.postData());
      const text = Buffer.from(body.content, 'base64').toString();
      writes.push({ name, text });
      files[name] = { text, sha: 's' + (++version) };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: { sha: files[name].sha } }) });
    }
    const f = files[name];
    if (!f) return route.fulfill({ status: 404, body: '{}' });
    if (req.headers()['if-none-match'] === `"${f.sha}"`) return route.fulfill({ status: 304, body: '' });
    if (req.headers().accept === 'application/vnd.github.raw+json') {
      return route.fulfill({ status: 200, contentType: 'text/plain', headers: { etag: `"${f.sha}"`, 'Access-Control-Expose-Headers': 'ETag' }, body: f.text });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { etag: `"${f.sha}"`, 'Access-Control-Expose-Headers': 'ETag' },
      body: JSON.stringify({ sha: f.sha, encoding: 'base64', content: Buffer.from(f.text).toString('base64') }) });
  };
  const add = (entry) => {
    const inbox = files['runway/inbox.json'] ? JSON.parse(files['runway/inbox.json'].text) : { version: 1, entries: [] };
    inbox.entries.push(entry);
    files['runway/inbox.json'] = { text: JSON.stringify(inbox), sha: 's' + (++version) };
  };
  return { files, writes, handle, add };
}

function lockForAll(keysText, payload) {
  const out = {};
  for (const k of JSON.parse(keysText).keys) {
    const key = crypto.createPublicKey({ key: { kty: 'RSA', n: k.jwk.n, e: k.jwk.e }, format: 'jwk' });
    out[k.id] = [crypto.publicEncrypt({ key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(JSON.stringify(payload))).toString('base64')];
  }
  return out;
}

const SAMPLE = { accounts: [{ id: 'a1', name: 'Checking', balance: 2400 }], creditCards: [], debts: [], floatFloor: 500, billWindowDays: 30,
  bills: [{ id: 'b1', name: 'Studio rent', type: 'bill', amountFull: 900, amountMin: 900, dueDate: '2099-01-05', payMode: 'full', recurrence: 'monthly', paid: false }],
  income: [{ id: 'i1', name: 'Booking deposit', amount: 300, expectedDate: '2099-01-02', confidence: 'likely', recurrence: 'once', received: false }],
  priorityManualOverride: false, paymentHistory: [], lastWeeklyPopupWeek: '2099-W01', debtCatchUpDone: true };

const browser = await pw.chromium.launch();
fs.mkdirSync(SHOTS, { recursive: true });
try {
  const gh = fakeGitHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  await ctx.route('https://api.github.com/**', gh.handle);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((data) => { if (!localStorage.getItem('runway_v1')) localStorage.setItem('runway_v1', JSON.stringify(data)); }, SAMPLE);
  await page.goto(URL_);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, '1-runway.png') });

  await page.click('#tabbar .tab[data-screen="income"]');
  await page.waitForSelector('#crewStatus.off');
  check(/off on this device/.test(await page.textContent('#crewStatus')), 'with no key anywhere, the Income line says crew logging is off');
  await page.screenshot({ path: path.join(SHOTS, '2-income-off.png') });

  await page.click('#crewStatus [data-crew-setup]');
  await page.waitForSelector('#f-crew-token');
  await page.screenshot({ path: path.join(SHOTS, '3-crew-sheet.png') });
  await page.fill('#f-crew-token', 'fake1');
  await page.click('#f-crew-save');
  await page.waitForSelector('#crewStatus.on', { timeout: 20000 });
  const keyWrites = gh.writes.filter((w) => w.name === 'runway/keys.json');
  check(keyWrites.length === 1 && JSON.parse(keyWrites[0].text).keys[0].jwk.alg === 'RSA-OAEP-256', 'the phone puts its public key in runway/keys.json once');

  const keys = gh.files['runway/keys.json'].text;
  gh.add({ id: 'e1', at: '2026-12-14T21:00:00Z', for: lockForAll(keys, { kind: 'invoice', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2099-01-10', ref: '9001', from: 'Rose' }) });
  const t0 = Date.now();
  await page.waitForSelector('#income-pending .item.is-new', { timeout: 15000 });
  check(Date.now() - t0 < 7000, `a new invoice shows within seconds (${Date.now() - t0} ms)`);
  const row = await page.textContent('#income-pending .item.is-new');
  check(/Sample Client, Example Studio/.test(row) && /\$1,234\.56/.test(row) && /FROM ROSE/.test(row) && /CONFIRMED/.test(row), 'it is upcoming, confirmed income, marked from Rose');
  check(await page.isVisible('#crewNote.show'), 'a note says it arrived');
  check(await page.$eval('#tabbar .tab[data-screen="income"]', (t) => t.classList.contains('has-new')), 'the Income tab has a dot while it is new');
  await page.screenshot({ path: path.join(SHOTS, '4-income-new.png') });

  gh.add({ id: 'e2', at: '2026-12-14T21:01:00Z', for: lockForAll(keys, { kind: 'payment', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2026-12-15', ref: '9001', from: 'Rose' }) });
  gh.add({ id: 'e3', at: '2026-12-14T21:02:00Z', for: lockForAll(keys, { kind: 'invoice', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2099-01-10', ref: '9001', from: 'Rose' }) });
  await page.waitForSelector('#income-came-in [data-act="crew-to-account"]', { timeout: 15000 });
  await page.screenshot({ path: path.join(SHOTS, '4b-which-account.png') });
  await page.click('#income-came-in [data-act="crew-to-account"]');
  await page.waitForSelector('#f-crewacct-add');
  await page.screenshot({ path: path.join(SHOTS, '4c-account-sheet.png') });
  await page.click('#f-crewacct-add');
  await page.waitForFunction(() => document.querySelectorAll('#income-received .item').length === 1, null, { timeout: 15000 });
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('runway_v1')));
  check(data.accounts[0].balance === 3634.56, 'the payment goes into the account he picks');
  check(data.income.filter((i) => i.agentRef === '9001').length === 1 && data.income.find((i) => i.agentRef === '9001').received, 'the payment marks invoice 9001 received, and its second copy adds nothing');
  check(data.agentApplied.length === 3, 'each entry is used once');

  await page.click('#tabbar .tab[data-screen="bills"]');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('runway_v1')).agentNew.length === 0), 'leaving Income clears the new marks');
  await page.screenshot({ path: path.join(SHOTS, '5-bills.png') });
  await page.click('#tabbar .tab[data-screen="priority"]');
  await page.screenshot({ path: path.join(SHOTS, '6-priority.png') });
  await page.click('#tabbar .tab[data-screen="floor"]');
  await page.screenshot({ path: path.join(SHOTS, '7-floor.png') });
  await page.click('#tabbar .tab[data-screen="income"]');
  await page.click('#income-pending .item [data-act="edit-income"]');
  await page.screenshot({ path: path.join(SHOTS, '8-income-edit.png') });
  await page.click('#f-inc-cancel');
  await page.click('#menuBtn');
  await page.screenshot({ path: path.join(SHOTS, '9-menu.png') });
  await page.click('#menuBtn');

  const sent = gh.writes.map((w) => w.text).join('\n');
  check(!/1234|1,234|Sample Client|2400|Studio rent/.test(sent), 'nothing about money or clients is ever written to GitHub');

  const small = await page.$$eval('button:not([hidden]), select, .paid-check', (els) => els.filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (r.height < 36 || r.width < 36);
  }).map((e) => e.id || e.className || e.textContent.trim()));
  check(small.length === 0, `every visible button is big enough to tap (${small.join(', ') || 'all'})`);
  check(errors.length === 0, `no errors on the page (${errors.join(' | ') || 'none'})`);

  /* A second device that already has Rounds set up: no paste needed. */
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx2.route('https://api.github.com/**', gh.handle);
  const page2 = await ctx2.newPage();
  await page2.goto(URL_);
  await page2.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('rounds-device', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('meta', { keyPath: 'key' });
    r.onsuccess = () => { const tx = r.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put({ key: 'sync', value: { repo: 'screenersbear/rounds-data', token: 'fake1' } }); tx.oncomplete = () => { r.result.close(); ok(); }; };
  }));
  await page2.reload();
  await page2.click('#tabbar .tab[data-screen="income"]');
  await page2.waitForSelector('#crewStatus.on', { timeout: 20000 });
  check(JSON.parse(gh.files['runway/keys.json'].text).keys.length === 2, 'a second device with Rounds set up turns on by itself and adds its own key');
  check(gh.writes.filter((w) => w.name === 'runway/inbox.json').length === 0, 'no device ever writes the inbox');
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log('\nAll browser checks passed');
