// The move to the app's own address: where it applies, the move file and what can be brought in.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../../lib/move-rules.js');

const OLD = 'https://screenersbear.github.io';
const NEW = 'https://kingsee.example.github.io/';

test('movesFrom: only at the old address, and only once the new one is set', () => {
  assert.equal(M.movesFrom(OLD, NEW), true);
  assert.equal(M.movesFrom(OLD, ''), false, 'no new address yet: the app stays where it is');
  assert.equal(M.movesFrom(OLD, null), false);
  assert.equal(M.movesFrom('https://kingsee.example.github.io', NEW), false, 'at the new address: nothing to move');
  assert.equal(M.movesFrom('http://127.0.0.1', NEW), false);
  assert.equal(M.movesFrom(OLD, 'http://plain.example/'), false, 'never to an address that is not https');
  assert.equal(M.movesFrom(OLD, 'not a url'), false);
  assert.equal(M.movesFrom(OLD, OLD + '/runway/'), false, 'never to the same shared address');
});

test('isOldAddress: keys from the shared address, or from before addresses were noted', () => {
  assert.equal(M.isOldAddress(undefined), true);
  assert.equal(M.isOldAddress(OLD), true);
  assert.equal(M.isOldAddress('https://kingsee.example.github.io'), false);
});

test('isEmpty: true only when none of his lists holds anything', () => {
  assert.equal(M.isEmpty({ accounts: [], bills: [], income: [], debts: [], creditCards: [], paymentHistory: [] }), true);
  assert.equal(M.isEmpty({ accounts: [{ id: 'a' }] }), false);
  assert.equal(M.isEmpty({ paymentHistory: [{ id: 'h' }] }), false);
  assert.equal(M.isEmpty({ floatFloor: 500 }), true, 'settings alone are not his data');
  assert.equal(M.isEmpty(null), true);
  assert.equal(M.isEmpty('x'), true);
  assert.equal(M.isEmpty({ income: 'broken' }), true);
});

test('fileName: dated when the day is known', () => {
  assert.equal(M.fileName('2026-12-14'), 'let-the-king-see-move-2026-12-14.json');
  assert.equal(M.fileName('soon'), 'let-the-king-see-move-file.json');
  assert.equal(M.fileName(), 'let-the-king-see-move-file.json');
});

test('a move file carries the data and the key, and comes back as it went', () => {
  const data = { accounts: [{ id: 'a1', name: 'Checking', balance: 10 }], income: [] };
  const text = M.makeMoveFile(data, { repo: 'me/sync', token: 'fake1', from: 'Rounds' }, '2026-12-14');
  const back = M.readImport(text);
  assert.deepEqual(back, { data, github: { repo: 'me/sync', token: 'fake1' }, move: true });
  assert.equal(JSON.parse(text).made, '2026-12-14');
  const keyless = M.readImport(M.makeMoveFile(data, null));
  assert.equal(keyless.github, null, 'no key on the old device: none in the file');
  assert.equal(JSON.parse(M.makeMoveFile(data, { repo: 'me/sync' })).github, null, 'half a key is no key');
  assert.throws(() => M.makeMoveFile(null), /nothing to move/);
});

test('readImport: an ordinary backup still comes in, with no key', () => {
  const backup = { accounts: [], bills: [{ id: 'b' }] };
  assert.deepEqual(M.readImport(JSON.stringify(backup)), { data: backup, github: null, move: false });
});

test('readImport: anything else is turned down in words he can read', () => {
  assert.throws(() => M.readImport('not json'), /could not be read/);
  assert.throws(() => M.readImport('[]'), /could not be read/);
  assert.throws(() => M.readImport('null'), /could not be read/);
  assert.throws(() => M.readImport('{"hello":1}'), /could not be read/);
  assert.throws(() => M.readImport(JSON.stringify({ kind: M.KIND, version: 2, data: {} })), /newer version/);
  assert.throws(() => M.readImport(JSON.stringify({ kind: M.KIND, version: 1 })), /no data/);
  assert.throws(() => M.readImport(JSON.stringify({ kind: M.KIND, version: 1, data: [] })), /no data/);
  const odd = M.readImport(JSON.stringify({ kind: M.KIND, version: 1, data: { accounts: [] }, github: { repo: 5, token: 'x' } }));
  assert.equal(odd.github, null, 'a key that is not two words is left out');
});

test('originOf: the address part of a link, or nothing', () => {
  assert.equal(M.originOf(NEW), 'https://kingsee.example.github.io');
  assert.equal(M.originOf('nope'), '');
});

test('the new address is the organization site of the app', () => {
  assert.equal(M.NEW_HOME, 'https://letthekingsee.github.io/');
  assert.equal(M.OLD_ORIGIN, OLD);
  assert.equal(M.movesFrom(OLD, M.NEW_HOME), true, 'the old address moves');
  assert.equal(M.movesFrom('https://letthekingsee.github.io', M.NEW_HOME), false, 'the new address stays');
});
