// What the crew's entries do to the data (lib/agent-entries.js): invoices become upcoming income, payments mark their
// invoice received, nothing is used twice, and anything odd is left out.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../lib/agent-entries.js');

let n = 0;
const makeId = () => 'id' + (++n);
const fresh = () => ({ income: [] });
const invoice = (extra) => Object.assign({ kind: 'invoice', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2026-12-20', ref: '9001', from: 'Rose' }, extra);
const payment = (extra) => Object.assign({ kind: 'payment', name: 'Sample Client, Example Studio', amount: 1234.56, date: '2026-12-22', ref: '9001', from: 'Rose' }, extra);

test('an invoice becomes confirmed upcoming income, marked new and from the crew', () => {
  const d = fresh();
  assert.equal(E.applyEntry(d, invoice(), makeId, '2026-12-14'), 'Invoice added: Sample Client, Example Studio');
  assert.equal(d.income.length, 1);
  const i = d.income[0];
  assert.deepEqual([i.amount, i.expectedDate, i.confidence, i.received, i.recurrence, i.agentRef, i.agentFrom], [1234.56, '2026-12-20', 'confirmed', false, 'once', '9001', 'Rose']);
  assert.deepEqual(d.agentNew, [i.id]);
});

test('the same invoice twice is used once, by its number', () => {
  const d = fresh();
  E.applyEntry(d, invoice(), makeId, '2026-12-14');
  assert.equal(E.applyEntry(d, invoice({ name: 'Sample Client' }), makeId, '2026-12-14'), '');
  assert.equal(d.income.length, 1);
});

test('without a number, the same name, amount and date count once; another amount is another invoice', () => {
  const d = fresh();
  E.applyEntry(d, invoice({ ref: '' }), makeId, '2026-12-14');
  assert.equal(E.applyEntry(d, invoice({ ref: '', name: 'sample client, example studio' }), makeId, '2026-12-14'), '');
  assert.notEqual(E.applyEntry(d, invoice({ ref: '', amount: 50 }), makeId, '2026-12-14'), '');
  assert.equal(d.income.length, 2);
});

test('a payment marks its invoice received by number, on the day it came in', () => {
  const d = fresh();
  E.applyEntry(d, invoice(), makeId, '2026-12-14');
  assert.equal(E.applyEntry(d, payment(), makeId, '2026-12-22'), 'Marked received: Sample Client, Example Studio');
  assert.equal(d.income.length, 1);
  assert.deepEqual([d.income[0].received, d.income[0].receivedDate, d.income[0].agentPaid], [true, '2026-12-22', 'Rose']);
  assert.equal(E.applyEntry(d, payment(), makeId, '2026-12-22'), '', 'a second copy of the payment does nothing');
});

test('a payment with no number finds the one open invoice with that name and amount', () => {
  const d = { income: [{ id: 'a', name: 'Jane Ramos', amount: 175, received: false }] };
  assert.equal(E.applyEntry(d, { kind: 'payment', name: 'jane  ramos', amount: 175 }, makeId, '2026-12-14'), 'Marked received: Jane Ramos');
  assert.equal(d.income[0].receivedDate, '2026-12-14', 'no date: the day it arrived');
});

test('two open invoices that both fit are never guessed between: the payment is added on its own', () => {
  const d = { income: [{ id: 'a', name: 'Jane', amount: 100, received: false }, { id: 'b', name: 'Jane', amount: 100, received: false }] };
  assert.equal(E.applyEntry(d, { kind: 'payment', name: 'Jane', amount: 100, date: '2026-12-01' }, makeId, '2026-12-14'), 'Payment added: Jane');
  assert.equal(d.income.filter((i) => i.received).length, 1);
  assert.equal(d.income[0].received, false);
});

test('a payment with no invoice in the app is added as received income', () => {
  const d = fresh();
  E.applyEntry(d, payment({ ref: '', name: 'Kristen Fiori', amount: 600 }), makeId, '2026-12-14');
  assert.deepEqual([d.income[0].received, d.income[0].amount, d.income[0].confidence], [true, 600, 'confirmed']);
});

test('odd entries are left out: unknown kind, no name, a bad amount, a bad date', () => {
  const d = fresh();
  assert.equal(E.applyEntry(d, { kind: 'refund', name: 'x', amount: 1 }, makeId, '2026-12-14'), '');
  assert.equal(E.applyEntry(d, invoice({ name: '   ' }), makeId, '2026-12-14'), '');
  assert.equal(E.applyEntry(d, invoice({ amount: 'lots' }), makeId, '2026-12-14'), '');
  assert.equal(E.applyEntry(d, invoice({ amount: -5 }), makeId, '2026-12-14'), '');
  assert.equal(E.applyEntry(d, null, makeId, '2026-12-14'), '');
  assert.equal(d.income.length, 0);
  E.applyEntry(d, invoice({ date: 'soon', ref: '9' }), makeId, '2026-12-14');
  assert.equal(d.income[0].expectedDate, '2026-12-14', 'a date it can\'t read becomes the day it arrived');
});

test('names are cleaned and cut, amounts rounded to cents', () => {
  const p = E.readPayload(invoice({ name: 'A\u0000B\n  C' + 'x'.repeat(200), amount: '12.345' }));
  assert.equal(p.name.slice(0, 5), 'A B C');
  assert.equal(p.name.length, 80);
  assert.equal(p.amount, 12.35);
  assert.equal(E.readPayload(invoice({ from: '' })).from, 'the crew');
});

test('only so much is remembered', () => {
  const d = fresh();
  for (let i = 0; i < E.KEEP_SEEN + 20; i++) E.applyEntry(d, invoice({ ref: 'r' + i }), makeId, '2026-12-14');
  assert.equal(d.agentSeen.length, E.KEEP_SEEN);
  assert.equal(d.agentSeen[0], 'invoice:ref:r20');
});

test('waiting: only entries locked for this device that it has not used yet', () => {
  const inbox = { entries: [{ id: 'a', for: { me: ['x'] } }, { id: 'b', for: { other: ['y'] } }, { id: 'c', for: { me: ['z'] } }, null, { for: { me: [] } }] };
  assert.deepEqual(E.waiting(inbox, 'me', ['a']), [{ id: 'c', chunks: ['z'] }]);
  assert.deepEqual(E.waiting(null, 'me', []), []);
  assert.deepEqual(E.waiting({ entries: 'no' }, 'me', null), []);
});

test('withDeviceKey: adds this device, replaces its old key, and leaves the list alone when it is already there', () => {
  const dev = { id: 'd1', name: 'iPhone', added: '2026-12-14', jwk: { n: 'NNN', e: 'AQAB' } };
  const first = E.withDeviceKey(null, dev);
  assert.deepEqual(JSON.parse(first).keys.map((k) => [k.id, k.jwk.n, k.jwk.alg]), [['d1', 'NNN', 'RSA-OAEP-256']]);
  assert.equal(E.withDeviceKey(first, dev), null);
  const both = E.withDeviceKey(first, { ...dev, id: 'd2', name: 'Mac' });
  const renewed = E.withDeviceKey(both, { ...dev, jwk: { n: 'MMM', e: 'AQAB' } });
  assert.deepEqual(JSON.parse(renewed).keys.map((k) => [k.id, k.jwk.n]), [['d2', 'NNN'], ['d1', 'MMM']]);
  assert.equal(JSON.parse(E.withDeviceKey('not json', dev)).keys.length, 1);
});
