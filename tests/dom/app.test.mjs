// The whole app run in a stand-in page (jsdom), for machines with no browser: it opens with no errors, the crew's
// logging turns on with a pasted key and with the key Rounds already has, the phone's public key goes up once, an
// invoice and a payment locked the standard way land on the Income screen within seconds, a copy is never used twice,
// a backup brought in can't bring them in again, and nothing about money ever goes to GitHub. Layout and tap sizes
// need a real browser: tests/e2e/run.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { ROOT, sleep, until, fakeGitHub, lockForAll, SAMPLE, open, data, click } from './helpers.mjs';


test('crew logging: off, a pasted key, entries landing, used once, nothing about money sent', { timeout: 120000 }, async () => {
  const gh = fakeGitHub();
  const phoneDb = new IDBFactory();
  const phone = await open(gh, { idb: phoneDb });
  const { w, d } = phone;
  await until(() => d.querySelector('#crewStatus.off'));
  assert.match(d.querySelector('#crewStatus').textContent, /off on this device/);

  click(d, '#btnCrew');
  await until(() => d.querySelector('#f-crew-token'));
  assert.match(d.querySelector('#modalCard').textContent, /only they can open it/);
  d.querySelector('#f-crew-token').value = 'fake1';
  click(d, '#f-crew-save');
  await until(() => d.querySelector('#crewStatus.on'));
  const keyWrites = gh.writes.filter((x) => x.name === 'runway/keys.json');
  assert.equal(keyWrites.length, 1, 'the public key goes up once');
  assert.equal(JSON.parse(keyWrites[0].text).keys[0].jwk.alg, 'RSA-OAEP-256');
  assert.match(JSON.parse(keyWrites[0].text).keys[0].seen, /^\d{4}-\d{2}-\d{2}$/, 'with the day it was last used');
  click(d, '#btnCrew');
  await until(() => /DEVICES THAT CAN OPEN ENTRIES/.test(d.querySelector('#modalCard').textContent));
  assert.match(d.querySelector('.crew-devices').textContent, /\(this one\)/, 'he can check which devices are listed');
  w.RunwayApp.closeModal();
  const early = data(w); // a backup from before the crew's entries

  const keys = gh.files['runway/keys.json'].text;
  gh.add({ id: 'e1', at: '2026-12-14T21:00:00Z', for: lockForAll(keys, { kind: 'invoice', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2099-01-10', ref: '9001', from: 'Rose' }) });
  const t0 = Date.now();
  await until(() => d.querySelector('#income-pending .item.is-new'));
  assert.ok(Date.now() - t0 < 7000, `shows within seconds (${Date.now() - t0} ms)`);
  const row = d.querySelector('#income-pending .item.is-new').textContent;
  assert.match(row, /Sample Client, Example Studio/);
  assert.match(row, /\$1,234\.56/);
  assert.match(row, /FROM ROSE/);
  assert.match(row, /CONFIRMED/);
  assert.ok(d.querySelector('#crewNote').classList.contains('show'), 'a note says it arrived');
  assert.ok(d.querySelector('#tabbar .tab[data-screen="income"]').classList.contains('has-new'));

  gh.add({ id: 'e2', at: '2026-12-14T21:01:00Z', for: lockForAll(keys, { kind: 'payment', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2026-12-15', ref: '9001', from: 'Rose' }) });
  gh.add({ id: 'e3', at: '2026-12-14T21:02:00Z', for: lockForAll(keys, { kind: 'invoice', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2099-01-10', ref: '9001', from: 'Rose' }) });
  gh.add({ id: 'e4', at: '2026-12-14T21:03:00Z', for: { 'dev-someone-else': ['bm9wZQ=='] } });
  await until(() => data(w).agentApplied && data(w).agentApplied.length === 3);
  const mine = data(w).income.filter((i) => i.agentRef === '9001');
  assert.equal(mine.length, 1, 'the second copy of the invoice adds nothing');
  assert.equal(mine[0].received, true, 'the payment marks it received');
  assert.equal(mine[0].receivedDate, '2026-12-15');
  assert.equal(data(w).accounts[0].balance, 2400, 'nothing goes into an account by itself');

  // The payment asks which account it went into, as when he ticks one by hand.
  await until(() => d.querySelector('#income-came-in [data-act="crew-to-account"]'));
  assert.match(d.querySelector('#income-came-in').textContent, /CAME IN, PICK THE ACCOUNT \(1\)/);
  assert.match(d.querySelector('#income-came-in').textContent, /Which account did it go into\?/);
  assert.equal(d.querySelector('#income-pending [data-act="crew-to-account"]'), null, 'not listed as pending');
  click(d, '#income-came-in [data-act="crew-to-account"]');
  await until(() => d.querySelector('#f-crewacct-add'));
  assert.equal(d.querySelector('#f-crewacct-amount').value, '1234.56');
  click(d, '#f-crewacct-add');
  await until(() => !data(w).income.find((i) => i.agentRef === '9001').agentToAccount);
  assert.equal(data(w).accounts[0].balance, 3634.56, 'added to Checking');
  assert.match(d.querySelector('#income-received').textContent, /Sample Client, Example Studio/);
  assert.equal(d.querySelector('#income-came-in').textContent, '', 'answered: the heading goes');

  click(d, '#tabbar .tab[data-screen="income"]');
  click(d, '#tabbar .tab[data-screen="bills"]');
  assert.equal(data(w).agentNew.length, 0, 'leaving Income clears the new marks');

  // A backup brought in can't bring the crew's entries in again, and one from before they came gets them back.
  const input = d.querySelector('#importFile');
  Object.defineProperty(input, 'files', { value: [{}] });
  const bringIn = async (backup) => {
    w.FileReader = class { readAsText() { this.result = JSON.stringify(backup); this.onload(); } };
    input.dispatchEvent(new w.Event('change'));
    await sleep(6500);
  };
  await bringIn(data(w));
  assert.equal(data(w).income.filter((i) => i.agentRef === '9001').length, 1, 'a backup from now adds nothing twice');
  await bringIn(early);
  const back = data(w).income.filter((i) => i.agentRef === '9001');
  assert.equal(back.length, 1, 'a backup from before: the entries come back once');
  assert.equal(back[0].received, true);

  const sent = () => gh.writes.map((x) => x.text).join('\n');
  assert.doesNotMatch(sent(), /1234|1,234|3634|Sample Client|2400|Studio rent|Booking deposit|Checking/);
  assert.equal(gh.writes.filter((x) => x.name === 'runway/inbox.json').length, 0, 'a device never writes the inbox');
  assert.deepEqual(phone.errors, []);
  phone.close();

  // A second device that already has Rounds set up turns on by itself and adds its own key.
  const idb = new IDBFactory();
  await new Promise((ok) => {
    const r = idb.open('rounds-device', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('meta', { keyPath: 'key' });
    r.onsuccess = () => { const tx = r.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put({ key: 'sync', value: { repo: 'screenersbear/rounds-data', token: 'fake1' } }); tx.oncomplete = () => { r.result.close(); ok(); }; };
  });
  const mac = await open(gh, { idb });
  await until(() => mac.d.querySelector('#crewStatus.on'));
  assert.equal(JSON.parse(gh.files['runway/keys.json'].text).keys.length, 2);
  assert.deepEqual(mac.errors, []);
  mac.close();

  // Back on the phone, the new device is pointed out until he looks, and he can take one off the list.
  const again = await open(gh, { idb: phoneDb });
  await until(() => /A new device can open the crew's entries: browser\. Check it's yours\./.test(again.d.querySelector('#crewStatus').textContent));
  click(again.d, '#crewStatus [data-crew-setup]');
  await until(() => again.d.querySelector('[data-remove-device]'));
  assert.match(again.d.querySelector('.crew-devices').textContent, /\(new\)/);
  await until(() => !/A new device/.test(again.d.querySelector('#crewStatus').textContent));
  click(again.d, '[data-remove-device]');
  await until(() => JSON.parse(gh.files['runway/keys.json'].text).keys.length === 1);
  assert.doesNotMatch(sent(), /1234|Sample Client|2400/);
  assert.deepEqual(again.errors, []);
  again.close();
});

test('a key GitHub turns down shows what to do, in plain words', { timeout: 60000 }, async () => {
  const gh = fakeGitHub('the-right-key');
  const idb = new IDBFactory();
  const app = await open(gh, { idb });
  click(app.d, '#btnCrew');
  await until(() => app.d.querySelector('#f-crew-token'));
  app.d.querySelector('#f-crew-token').value = 'an-old-key';
  click(app.d, '#f-crew-save');
  await until(() => app.d.querySelector('#crewStatus.trouble'));
  assert.match(app.d.querySelector('#crewStatus').textContent, /turned the key down/);
  assert.ok(app.d.querySelector('#crewStatus [data-crew-setup]'), 'with a way to paste a new one');
  app.close();
});
