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
  assert.deepEqual([d.income[0].received, d.income[0].receivedDate, d.income[0].agentPaid, d.income[0].agentToAccount], [true, '2026-12-22', 'Rose', 1234.56]);
  assert.deepEqual(E.waitingForAccount(d).map((i) => i.id), [d.income[0].id], 'it waits for him to say which account');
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
  assert.equal(d.income[2].agentUnmatched, true, 'tagged so he can check it');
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
  assert.equal(d.agentSeen[0], 'invoice:ref:r20|1234.56|2026-12-20');
});

test('waiting: only entries locked for this device that it has not used yet', () => {
  const inbox = { entries: [{ id: 'a', for: { me: ['x'] } }, { id: 'b', for: { other: ['y'] } }, { id: 'c', for: { me: ['z'] } }, null, { for: { me: [] } }] };
  assert.deepEqual(E.waiting(inbox, 'me', ['a']), [{ id: 'c', chunks: ['z'] }]);
  assert.deepEqual(E.waiting(null, 'me', []), []);
  assert.deepEqual(E.waiting({ entries: 'no' }, 'me', null), []);
});

test('withDeviceKey: adds this device, replaces its old key, and leaves the list alone when it is already there', () => {
  const dev = { id: 'd1', name: 'iPhone', added: '2026-12-14', jwk: { n: 'NNN', e: 'AQAB' } };
  const first = E.withDeviceKey(null, dev, '2026-12-14');
  assert.deepEqual(JSON.parse(first).keys.map((k) => [k.id, k.jwk.n, k.jwk.alg, k.seen]), [['d1', 'NNN', 'RSA-OAEP-256', '2026-12-14']]);
  assert.equal(E.withDeviceKey(first, dev, '2026-12-20'), null, 'used within the week: nothing to write');
  const week = E.withDeviceKey(first, dev, '2026-12-21');
  assert.equal(JSON.parse(week).keys[0].seen, '2026-12-21', 'a week on, it says it is still in use');
  const both = E.withDeviceKey(first, { ...dev, id: 'd2', name: 'Mac' }, '2026-12-14');
  const renewed = E.withDeviceKey(both, { ...dev, jwk: { n: 'MMM', e: 'AQAB' } }, '2026-12-14');
  assert.deepEqual(JSON.parse(renewed).keys.map((k) => [k.id, k.jwk.n]), [['d2', 'NNN'], ['d1', 'MMM']]);
  assert.equal(JSON.parse(E.withDeviceKey('not json', dev, '2026-12-14')).keys.length, 1);
  const old = JSON.stringify({ keys: [{ id: 'd1', name: 'iPhone', added: '2026-12-01', jwk: { n: 'NNN', e: 'AQAB' } }] });
  assert.ok(E.withDeviceKey(old, dev, '2026-12-14'), 'a key written before the seen day gets one');
});

test('devicesIn: every device in the list, for him to check, with this one marked', () => {
  const text = JSON.stringify({ keys: [{ id: 'd1', name: 'iPhone', added: '2026-12-14', seen: '2026-12-14' }, { id: 'd2', name: '', added: '2026-12-15' }, null] });
  const list = E.devicesIn(text, 'd2');
  assert.deepEqual(list, [
    { id: 'd1', name: 'iPhone', added: '2026-12-14', seen: '2026-12-14', mine: false, elsewhere: false },
    { id: 'd2', name: 'a device', added: '2026-12-15', seen: '', mine: true, elsewhere: false }]);
  assert.deepEqual(E.devicesIn('broken', 'd1'), []);
  assert.deepEqual(E.newDevices(list, null), [], 'the first look: nothing is new');
  assert.deepEqual(E.newDevices(list, ['d2']).map((x) => x.id), ['d1']);
  assert.deepEqual(E.newDevices(list, ['d1']), [], 'this device is never new to itself');
});

test('withDeviceKey with an address: noted on the key, written again when the app runs somewhere new', () => {
  const dev = { id: 'd1', name: 'iPhone', added: '2026-12-14', jwk: { n: 'NNN', e: 'AQAB' } };
  const here = E.withDeviceKey(null, dev, '2026-12-14', 'https://new.example');
  assert.equal(JSON.parse(here).keys[0].home, 'https://new.example');
  assert.equal(E.withDeviceKey(here, dev, '2026-12-15', 'https://new.example'), null, 'same address, used this week: nothing to write');
  assert.equal(E.withDeviceKey(here, dev, '2026-12-15'), null, 'no address given: the one noted stands');
  const before = E.withDeviceKey(null, dev, '2026-12-14');
  assert.equal(JSON.parse(E.withDeviceKey(before, dev, '2026-12-15', 'https://new.example')).keys[0].home, 'https://new.example', 'a key from before addresses gets one');
  assert.equal(JSON.parse(E.withDeviceKey(here, dev, '2026-12-15', 'https://other.example')).keys[0].home, 'https://other.example');
});

test('devicesIn with an address: a key made at another address, or before addresses, is marked elsewhere', () => {
  const text = JSON.stringify({ keys: [{ id: 'me', home: 'https://old.example' }, { id: 'a', home: 'https://new.example' }, { id: 'b', home: 'https://old.example' }, { id: 'c' }] });
  assert.deepEqual(E.devicesIn(text, 'me', 'https://new.example').map((x) => [x.id, x.elsewhere]), [['me', false], ['a', false], ['b', true], ['c', true]],
    'this device is never elsewhere to itself');
  assert.ok(E.devicesIn(text, 'me').every((x) => x.elsewhere === false), 'no address: nothing marked');
});

test('withoutDevice: takes one device off the list, or says nothing changed', () => {
  const text = JSON.stringify({ keys: [{ id: 'd1' }, { id: 'd2' }] });
  assert.deepEqual(JSON.parse(E.withoutDevice(text, 'd1')).keys, [{ id: 'd2' }]);
  assert.equal(E.withoutDevice(text, 'nope'), null);
});

test('a deposit then the balance: part paid first, then the rest marks the invoice received', () => {
  const d = fresh();
  E.applyEntry(d, invoice({ amount: 1000 }), makeId, '2026-12-14');
  assert.equal(E.applyEntry(d, payment({ amount: 400, date: '2026-12-15' }), makeId, '2026-12-15'), 'Part paid: Sample Client, Example Studio');
  const open = d.income.find((i) => !i.received);
  const part = d.income.find((i) => i.agentPart);
  assert.deepEqual([open.amount, part.amount, part.received, part.agentToAccount], [600, 400, true, 400]);
  assert.equal(E.applyEntry(d, payment({ amount: 600, date: '2026-12-22' }), makeId, '2026-12-22'), 'Marked received: Sample Client, Example Studio');
  assert.deepEqual([open.received, open.amount, open.agentToAccount], [true, 600, 600]);
  assert.equal(d.income.length, 2);
  assert.equal(E.waitingForAccount(d).length, 2);
});

test('an invoice number only ever matches that invoice: a received one is never swapped for another with the same name', () => {
  const d = { income: [
    { id: 'a', name: 'Sample Client, Example Studio', amount: 1234.56, received: true, agentRef: '9001' },
    { id: 'b', name: 'Sample Client, Example Studio', amount: 1234.56, received: false, agentRef: '9002' }] };
  assert.equal(E.applyEntry(d, payment(), makeId, '2026-12-22'), 'Payment added: Sample Client, Example Studio');
  assert.equal(d.income[1].received, false, 'the other invoice stays open');
  assert.equal(d.income[2].agentUnmatched, true);
});

test('the same invoice number with a new amount or date corrects it while it is open, net of parts paid', () => {
  const d = fresh();
  E.applyEntry(d, invoice({ amount: 1000 }), makeId, '2026-12-14');
  E.applyEntry(d, payment({ amount: 400 }), makeId, '2026-12-15');
  assert.equal(E.applyEntry(d, invoice({ amount: 1200, date: '2026-12-30' }), makeId, '2026-12-16'), 'Invoice changed: Sample Client, Example Studio');
  const open = d.income.find((i) => !i.received);
  assert.deepEqual([open.amount, open.expectedDate, d.income.length], [800, '2026-12-30', 2]);
  open.received = true;
  assert.equal(E.applyEntry(d, invoice({ amount: 1300 }), makeId, '2026-12-17'), '', 'once received it is left alone');
});
