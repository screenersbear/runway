// The lock (lib/agent-crypto.js): an entry locked the standard way (RSA-OAEP, SHA-256, as the crew's
// runway_log.py does) opens on the device, in one block or several; a wrong key or a broken entry never opens.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const C = require('../../lib/agent-crypto.js');

function lockFor(jwk, payload, room) {
  const key = crypto.createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
  const bytes = Buffer.from(JSON.stringify(payload));
  const out = [];
  for (let i = 0; i < bytes.length; i += room) {
    out.push(crypto.publicEncrypt({ key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, bytes.subarray(i, i + room)).toString('base64'));
  }
  return out;
}

test('a device key pair: 3072 bits, private half never exportable', async () => {
  const pair = await C.makeKeyPair();
  assert.equal(pair.privateKey.extractable, false);
  const jwk = await C.publicJwk(pair);
  assert.equal(Buffer.from(jwk.n, 'base64url').length, 384);
  assert.equal(jwk.e, 'AQAB');
});

test('an entry in one block and one in three blocks both open', async () => {
  const pair = await C.makeKeyPair();
  const jwk = await C.publicJwk(pair);
  const payload = { kind: 'invoice', name: 'Ada Lane', amount: 400, date: '2026-12-20', ref: '1130', from: 'Rose' };
  assert.deepEqual(await C.openEntry(pair.privateKey, lockFor(jwk, payload, 318)), payload);
  const split = lockFor(jwk, payload, 40);
  assert.ok(split.length >= 3);
  assert.deepEqual(await C.openEntry(pair.privateKey, split), payload);
});

test('another device\'s key, a broken block, or no blocks never open', async () => {
  const mine = await C.makeKeyPair();
  const theirs = await C.makeKeyPair();
  const locked = lockFor(await C.publicJwk(theirs), { kind: 'payment' }, 318);
  await assert.rejects(C.openEntry(mine.privateKey, locked));
  await assert.rejects(C.openEntry(mine.privateKey, ['bm90IGEgYmxvY2s=']));
  await assert.rejects(C.openEntry(mine.privateKey, []));
  await assert.rejects(C.openEntry(mine.privateKey, new Array(17).fill(locked[0])));
});
