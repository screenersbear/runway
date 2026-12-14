/* What the crew's entries do to the app's data, once the phone has opened them.
   An entry is an invoice sent (it becomes upcoming income) or a payment received
   (it marks the matching invoice received, or adds a received line). The crew can
   log the same thing twice (two runs of one job), so each one is only used once:
   an invoice by its number, a payment by its number or by who, how much and when.
   Pure logic, no page or network: the browser loads it as window.AgentEntries and
   the tests load it with require(). */
(function (root) {
  'use strict';

  var KINDS = ['invoice', 'payment'];
  var KEEP_SEEN = 400;  // how many used keys and entry ids are remembered
  var DATE = /^\d{4}-\d{2}-\d{2}$/;

  function clean(text, most) {
    return String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most);
  }

  /* An opened entry made safe to use, or null when it can't be used. */
  function readPayload(p) {
    if (!p || typeof p !== 'object' || KINDS.indexOf(p.kind) === -1) return null;
    var amount = Number(p.amount);
    var name = clean(p.name, 80);
    if (!name || !isFinite(amount) || amount < 0 || amount > 10000000) return null;
    var date = DATE.test(String(p.date || '')) ? String(p.date) : '';
    return { kind: p.kind, name: name, amount: Math.round(amount * 100) / 100, date: date,
      ref: clean(p.ref, 40), from: clean(p.from, 24) || 'the crew' };
  }

  /* The key that makes the same invoice or payment count once. */
  function usedKey(e) {
    return e.kind + ':' + (e.ref ? 'ref:' + e.ref.toLowerCase() : e.name.toLowerCase() + '|' + e.amount + '|' + e.date);
  }

  function remember(list, key) {
    list.push(key);
    if (list.length > KEEP_SEEN) list.splice(0, list.length - KEEP_SEEN);
  }

  function sameName(a, b) { return clean(a, 80).toLowerCase() === clean(b, 80).toLowerCase(); }

  /* The upcoming invoice a payment pays: its number first, then the same name and amount. */
  function matchFor(income, e) {
    var open = income.filter(function (i) { return !i.received; });
    if (e.ref) {
      var byRef = open.filter(function (i) { return i.agentRef && i.agentRef.toLowerCase() === e.ref.toLowerCase(); });
      if (byRef.length) return byRef[0];
    }
    var byName = open.filter(function (i) { return sameName(i.name, e.name) && Math.abs(Number(i.amount) - e.amount) < 0.005; });
    return byName.length === 1 ? byName[0] : null;
  }

  /* Uses one opened entry on the data. Returns what happened, in a few words for the
     app's note, or '' when nothing changed (already used, or not usable). */
  function applyEntry(data, payload, makeId, today) {
    var e = readPayload(payload);
    if (!e) return '';
    data.agentSeen = Array.isArray(data.agentSeen) ? data.agentSeen : [];
    data.agentNew = Array.isArray(data.agentNew) ? data.agentNew : [];
    var key = usedKey(e);
    if (data.agentSeen.indexOf(key) !== -1) return '';
    remember(data.agentSeen, key);
    var when = e.date || today;
    if (e.kind === 'invoice') {
      var id = makeId();
      data.income.push({ id: id, name: e.name, amount: e.amount, expectedDate: when, confidence: 'confirmed',
        recurrence: 'once', received: false, agentRef: e.ref, agentFrom: e.from });
      data.agentNew.push(id);
      return 'Invoice added: ' + e.name;
    }
    var match = matchFor(data.income, e);
    if (match) {
      match.received = true;
      match.receivedDate = when;
      match.agentPaid = e.from;
      data.agentNew.push(match.id);
      return 'Marked received: ' + match.name;
    }
    var newId = makeId();
    data.income.push({ id: newId, name: e.name, amount: e.amount, expectedDate: when, confidence: 'confirmed',
      recurrence: 'once', received: true, receivedDate: when, agentRef: e.ref, agentFrom: e.from, agentPaid: e.from });
    data.agentNew.push(newId);
    return 'Payment added: ' + e.name;
  }

  /* The entries in the shared inbox file this device hasn't used yet and can open:
     [{id, chunks}] in the order they were added. */
  function waiting(inbox, deviceId, applied) {
    var entries = inbox && Array.isArray(inbox.entries) ? inbox.entries : [];
    var done = Array.isArray(applied) ? applied : [];
    return entries.filter(function (x) {
      return x && typeof x.id === 'string' && done.indexOf(x.id) === -1 && x.for && Array.isArray(x.for[deviceId]);
    }).map(function (x) { return { id: x.id, chunks: x.for[deviceId] }; });
  }

  /* The device's own key added to the shared list of public keys (replacing an older
     one of the same device); the list's text, or null when it is already there. */
  function withDeviceKey(keysText, device) {
    var list = { keys: [] };
    try { var parsed = JSON.parse(keysText || '{"keys":[]}'); if (parsed && Array.isArray(parsed.keys)) list = parsed; } catch (err) { list = { keys: [] }; }
    var had = list.keys.filter(function (k) { return k && k.id === device.id; })[0];
    if (had && had.jwk && had.jwk.n === device.jwk.n) return null;
    list.keys = list.keys.filter(function (k) { return k && k.id !== device.id; });
    list.keys.push({ id: device.id, name: device.name, added: device.added, jwk: { kty: 'RSA', n: device.jwk.n, e: device.jwk.e, alg: 'RSA-OAEP-256' } });
    return JSON.stringify(list, null, 2) + '\n';
  }

  var api = { readPayload: readPayload, usedKey: usedKey, applyEntry: applyEntry, waiting: waiting, withDeviceKey: withDeviceKey, KEEP_SEEN: KEEP_SEEN };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.AgentEntries = api;
})(this);
