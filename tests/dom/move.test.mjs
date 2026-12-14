// The move to the app's own address, in a stand-in page: at the old, shared address the app shows only the move
// screen, still takes in the crew's entries waiting for it, saves a move file with the data and the GitHub key, and
// wipes itself (its data, its store, its key on the crew's list) without ever making a new key there. At the new
// address an empty app brings the move file in, crew logging turns on with its key, and the old copy is marked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { sleep, until, fakeGitHub, lockForAll, open, data, click } from './helpers.mjs';

const OLD = 'https://screenersbear.github.io/runway/index.html';
const NEW = 'https://kingsee-test.github.io/';
const moving = (w) => w.document.querySelector('#moveScreen');
const keys = (gh) => JSON.parse(gh.files['runway/keys.json'].text).keys;

function plantRounds(idb) {
  return new Promise((ok) => {
    const r = idb.open('rounds-device', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('meta', { keyPath: 'key' });
    r.onsuccess = () => { const tx = r.result.transaction('meta', 'readwrite'); tx.objectStore('meta').put({ key: 'sync', value: { repo: 'screenersbear/rounds-data', token: 'fake1' } }); tx.oncomplete = () => { r.result.close(); ok(); }; };
  });
}
const names = async (idb) => (await idb.databases()).map((x) => x.name);

test('the move: old address hands over and wipes itself, new address brings it in', { timeout: 120000 }, async () => {
  const gh = fakeGitHub();
  const oldDb = new IDBFactory();

  // Before the move: crew logging on at the old address.
  const before = await open(gh, { idb: oldDb, url: OLD });
  assert.equal(moving(before.w), null, 'no new address yet: the app works as it always has');
  click(before.d, '#btnCrew');
  await until(() => before.d.querySelector('#f-crew-token'));
  before.d.querySelector('#f-crew-token').value = 'fake1';
  click(before.d, '#f-crew-save');
  await until(() => before.d.querySelector('#crewStatus.on'));
  assert.equal(keys(gh)[0].home, 'https://screenersbear.github.io', 'the key says where it was made');
  before.close();

  // The old address once the new one is set: only the move screen.
  const old = await open(gh, { idb: oldDb, url: OLD, newHome: NEW, ready: moving });
  const screen = moving(old.w).textContent;
  assert.match(screen, /LET THE KING SEE HAS MOVED/);
  assert.match(screen, /kingsee-test\.github\.io/);
  assert.equal(old.d.querySelector('.move-link').getAttribute('href'), NEW);
  assert.ok(old.d.body.classList.contains('moving'));

  // An entry still waiting for this device comes in before the move file is made.
  gh.add({ id: 'e1', at: '2026-12-14T21:00:00Z', for: lockForAll(gh.files['runway/keys.json'].text, { kind: 'invoice', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2099-01-10', ref: '9001', from: 'Rose' }) });
  await until(() => data(old.w).income.some((i) => i.name === 'Sample Client, Example Studio'));

  let file = null;
  old.w.RunwayApp.download = (name, text) => { file = { name, text }; return true; };
  click(old.d, '#moveSave');
  await until(() => file && /Saved\./.test(moving(old.w).textContent));
  assert.match(file.name, /^let-the-king-see-move-\d{4}-\d{2}-\d{2}\.json$/);
  const moved = JSON.parse(file.text);
  assert.equal(moved.kind, 'let-the-king-see-move');
  assert.deepEqual(moved.github, { repo: 'screenersbear/rounds-data', token: 'fake1' }, 'the key the crew logging uses goes with it');
  assert.ok(moved.data.income.some((i) => i.name === 'Sample Client, Example Studio'), 'with the entry that just came in');
  assert.deepEqual(old.errors, []);

  // The new address: empty, it offers the move file, and brings it in.
  const fresh = await open(gh, { url: NEW + 'index.html', newHome: NEW, sample: false });
  assert.equal(moving(fresh.w), null, 'never the move screen at the new address');
  assert.equal(fresh.d.querySelector('#moveIn').hidden, false, 'an empty app offers the move file');
  await until(() => fresh.d.querySelector('#crewStatus.off'));
  const got = await fresh.w.MoveView.bringIn(file.text);
  assert.equal(got.move, true);
  assert.equal(data(fresh.w).accounts[0].name, 'Checking');
  assert.ok(fresh.d.querySelector('#moveIn').hidden, 'the offer goes once his numbers are in');
  await until(() => fresh.d.querySelector('#crewStatus.on'));
  await until(() => keys(gh).length === 2);
  assert.equal(keys(gh)[1].home, 'https://kingsee-test.github.io', 'its own key, made at the new address');
  click(fresh.d, '#btnCrew');
  await until(() => fresh.d.querySelector('.crew-devices'));
  assert.match(fresh.d.querySelector('.crew-devices').textContent, /\(old address\)/, 'the old copy is marked in the device list');
  assert.match(fresh.d.querySelector('#modalCard').textContent, /copy of the app from before the move/);
  fresh.w.RunwayApp.closeModal();

  // Back at the old address: wipe. Its data, its store and its key go; nothing else does.
  click(old.d, '#moveWipe');
  await until(() => old.d.querySelector('#moveWipeYes'));
  assert.match(moving(old.w).textContent, /Do it only once/);
  click(old.d, '#moveWipeYes');
  await until(() => /Nothing of yours is kept at this address/.test(moving(old.w).textContent));
  assert.equal(old.w.localStorage.getItem('runway_v1'), null, 'his numbers are gone from the old address');
  assert.ok(!(await names(oldDb)).includes('runway-sync'), 'the old private key is gone');
  assert.deepEqual(keys(gh).map((k) => k.home), ['https://kingsee-test.github.io'], 'only the new copy is left on the crew\'s list');
  const writes = gh.writes.length;
  old.w.RunwayApp.save([]);
  await sleep(6000);
  assert.equal(old.w.localStorage.getItem('runway_v1'), null, 'nothing is written there again');
  assert.equal(gh.writes.length, writes, 'and the old copy never checks in again');
  assert.deepEqual(old.errors, []);
  old.close();

  // The old address opened again: still nothing, still no key made.
  const after = await open(gh, { idb: oldDb, url: OLD, newHome: NEW, sample: false, ready: moving });
  assert.match(moving(after.w).textContent, /Nothing of yours is kept at this address/);
  await sleep(1500);
  assert.equal(keys(gh).length, 1);
  after.close();

  // A new entry reaches the new copy.
  gh.add({ id: 'e2', at: '2026-12-15T09:00:00Z', for: lockForAll(gh.files['runway/keys.json'].text, { kind: 'invoice', name: 'Made-up Family Session', amount: 600, date: '2099-01-05', ref: '9002', from: 'Rose' }) });
  await until(() => data(fresh.w).income.some((i) => i.name === 'Made-up Family Session'));
  assert.deepEqual(fresh.errors, []);
  fresh.close();
});

test('the old address never makes a key there, even where Rounds has one', { timeout: 60000 }, async () => {
  const gh = fakeGitHub();
  const idb = new IDBFactory();
  await plantRounds(idb);
  const old = await open(gh, { idb, url: OLD, newHome: NEW, ready: moving });
  await sleep(1500);
  assert.equal(gh.files['runway/keys.json'], undefined, 'no device key written');
  assert.ok(!(await names(idb)).includes('runway-sync'));
  // A move file still carries Rounds' key, so the new address can turn logging on.
  let file = null;
  old.w.RunwayApp.download = (name, text) => { file = { name, text }; return true; };
  click(old.d, '#moveSave');
  await until(() => file);
  assert.equal(JSON.parse(file.text).github.token, 'fake1');
  // The wipe leaves Rounds' own store alone.
  click(old.d, '#moveWipe');
  await until(() => old.d.querySelector('#moveWipeYes'));
  click(old.d, '#moveWipeYes');
  await until(() => /Nothing of yours is kept/.test(moving(old.w).textContent));
  assert.ok((await names(idb)).includes('rounds-device'), 'Rounds keeps its key');
  assert.deepEqual(old.errors, []);
  old.close();
});

test('a backup or a broken file at the new address', { timeout: 60000 }, async () => {
  const gh = fakeGitHub();
  const fresh = await open(gh, { url: NEW + 'index.html', newHome: NEW, sample: false });
  await assert.rejects(fresh.w.MoveView.bringIn('not json'), /could not be read/);
  assert.equal(fresh.d.querySelector('#moveIn').hidden, false, 'nothing changed');
  const got = await fresh.w.MoveView.bringIn(JSON.stringify({ accounts: [{ id: 'a', name: 'Savings', balance: 5 }] }));
  assert.equal(got.move, false);
  assert.equal(data(fresh.w).accounts[0].name, 'Savings');
  assert.ok(fresh.d.querySelector('#crewStatus.off'), 'a backup carries no key');
  fresh.close();
});

test('wiping before the file is saved warns and offers the save first; Not yet goes back', { timeout: 60000 }, async () => {
  const gh = fakeGitHub();
  const old = await open(gh, { url: OLD, newHome: NEW, ready: moving });
  assert.ok(old.d.querySelector('#moveOpen').getAttribute('href') === NEW, 'step 2 has its own link');
  click(old.d, '#moveWipe');
  await until(() => old.d.querySelector('#moveWipeYes'));
  assert.match(moving(old.w).textContent, /haven't saved the move file/);
  click(old.d, '#moveWipeNo');
  await until(() => old.d.querySelector('#moveSave'));
  assert.ok(data(old.w).accounts.length > 0, 'Not yet keeps everything');
  let file = null;
  old.w.RunwayApp.download = (name, text) => { file = text; return true; };
  click(old.d, '#moveWipe');
  await until(() => old.d.querySelector('#moveSaveFirst'));
  click(old.d, '#moveSaveFirst');
  await until(() => file && old.d.querySelector('.move-done'));
  click(old.d, '#moveWipe');
  await until(() => old.d.querySelector('#moveWipeYes'));
  assert.doesNotMatch(moving(old.w).textContent, /haven't saved/, 'saved: no warning');
  assert.equal(old.d.querySelector('#moveSaveFirst'), null);
  assert.deepEqual(old.errors, []);
  old.close();
});

test('picking a move file with no key says nothing about a key', { timeout: 60000 }, async () => {
  const gh = fakeGitHub();
  const fresh = await open(gh, { url: NEW + 'index.html', newHome: NEW, sample: false });
  const said = [];
  fresh.w.alert = (t) => said.push(t);
  const text = fresh.w.MoveRules.makeMoveFile({ accounts: [{ id: 'a', name: 'Savings', balance: 5 }] }, null, '2026-12-14');
  const input = fresh.d.getElementById('importFile');
  Object.defineProperty(input, 'files', { value: [new fresh.w.File([text], 'move.json', { type: 'application/json' })], configurable: true });
  input.dispatchEvent(new fresh.w.Event('change'));
  await until(() => said.length);
  assert.match(said[0], /Your numbers are here/);
  assert.doesNotMatch(said[0], /GitHub key/);
  assert.equal(data(fresh.w).accounts[0].name, 'Savings');
  fresh.close();
});
