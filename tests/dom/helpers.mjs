// Shared by the page tests: the app opened in a stand-in page (jsdom) at any address, with its own
// storage, and GitHub stood in for.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { JSDOM, ResourceLoader, VirtualConsole } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(100); }
  throw new Error('timed out');
}

/* The app's files from this folder, wherever the page says it is (the old address serves them
   under /runway/). `newHome` stands in for the app's own address in move-rules.js (none given: no new address). */
class Disk extends ResourceLoader {
  constructor(newHome) { super(); this.newHome = newHome; }
  fetch(url) {
    const file = new URL(url).pathname.replace(/^\/runway\//, '/');
    let body = fs.readFileSync(path.join(ROOT, file));
    if (file === '/lib/move-rules.js') body = Buffer.from(String(body).replace(/var NEW_HOME = '[^']*';/, `var NEW_HOME = '${this.newHome || ''}';`));
    return Promise.resolve(body);
  }
}

/* GitHub, stood in for: one private repo's files, "not modified", and every write kept for checking. */
export function fakeGitHub(token = 'fake1') {
  const files = {}, writes = [];
  let version = 0;
  const reply = (status, body, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const fetch = async (url, opts = {}) => {
    const m = /\/repos\/screenersbear\/rounds-data\/contents\/(.+)$/.exec(new URL(url).pathname);
    if (!m || opts.headers.Authorization !== `Bearer ${token}`) return reply(401, {});
    const name = m[1];
    if (opts.method === 'PUT') {
      const body = JSON.parse(opts.body);
      const text = Buffer.from(body.content, 'base64').toString();
      if (files[name] && body.sha !== files[name].sha) return reply(409, {});
      writes.push({ name, text });
      files[name] = { text, sha: 's' + (++version) };
      return reply(200, { content: { sha: files[name].sha } });
    }
    const f = files[name];
    if (!f) return reply(404, {});
    if (opts.headers['If-None-Match'] === `"${f.sha}"`) return reply(304, null);
    if (opts.headers.Accept === 'application/vnd.github.raw+json') return reply(200, f.text, { etag: `"${f.sha}"` });
    return reply(200, { sha: f.sha, encoding: 'base64', content: Buffer.from(f.text).toString('base64') }, { etag: `"${f.sha}"` });
  };
  const add = (entry) => {
    const inbox = files['runway/inbox.json'] ? JSON.parse(files['runway/inbox.json'].text) : { version: 1, entries: [] };
    inbox.entries.push(entry);
    files['runway/inbox.json'] = { text: JSON.stringify(inbox), sha: 's' + (++version) };
  };
  return { files, writes, fetch, add };
}

export function lockForAll(keysText, payload) {
  const out = {};
  for (const k of JSON.parse(keysText).keys) {
    const key = crypto.createPublicKey({ key: { kty: 'RSA', n: k.jwk.n, e: k.jwk.e }, format: 'jwk' });
    out[k.id] = [crypto.publicEncrypt({ key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(JSON.stringify(payload))).toString('base64')];
  }
  return out;
}

export const SAMPLE = { accounts: [{ id: 'a1', name: 'Checking', balance: 2400 }], creditCards: [], debts: [], floatFloor: 500, billWindowDays: 30,
  bills: [{ id: 'b1', name: 'Studio rent', type: 'bill', amountFull: 900, amountMin: 900, dueDate: '2099-01-05', payMode: 'full', recurrence: 'monthly', paid: false }],
  income: [{ id: 'i1', name: 'Booking deposit', amount: 300, expectedDate: '2099-01-02', confidence: 'likely', recurrence: 'once', received: false }],
  priorityManualOverride: false, paymentHistory: [], lastWeeklyPopupWeek: '2099-W01', debtCatchUpDone: true };

/* One device: its own storage, the same GitHub. */
export async function open(gh, { idb = new IDBFactory(), before, url = 'http://127.0.0.1/index.html', newHome = null, sample = true, ready } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('error', (e) => errors.push(String(e)));
  vc.on('jsdomError', (e) => { if (!/Not implemented: window\.scrollTo/.test(e.message)) errors.push(e.message); });
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url, runScripts: 'dangerously', resources: new Disk(newHome), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      Object.defineProperty(w, 'crypto', { value: crypto.webcrypto });
      w.indexedDB = idb;
      w.fetch = gh.fetch;
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      w.alert = () => {};
      if (sample) w.localStorage.setItem('runway_v1', JSON.stringify(SAMPLE));
      if (before) before(w);
    },
  });
  await until(ready ? () => dom.window.MoveView && ready(dom.window) : () => dom.window.AgentSync && dom.window.document.querySelector('#crewStatus').className.includes(' '));
  return { w: dom.window, d: dom.window.document, errors, idb, close: () => dom.window.close() };
}
export const data = (w) => JSON.parse(w.localStorage.getItem('runway_v1'));
export const click = (d, sel) => d.querySelector(sel).dispatchEvent(new d.defaultView.MouseEvent('click', { bubbles: true }));
