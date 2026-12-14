/* What the crew's entries do to the app's data, once the phone has opened them.
   An invoice sent becomes upcoming income (the same invoice number again, with a new
   amount or date, corrects it while it is still open). A payment received pays its
   invoice: in full it is marked received, in part the invoice goes down by what came
   in and the part shows as received. Every payment then waits for him to say which
   account it went into, as when he ticks one by hand. The crew can log the same thing
   twice (two runs of one job), so each entry is only used once.
   Pure logic, no page or network: the browser loads it as window.AgentEntries and
   the tests load it with require(). */
(function (root) {
  'use strict';

  var KINDS = ['invoice', 'payment'];
  var KEEP_SEEN = 400;  // how many used keys and entry ids are remembered
  var STALE_DAYS = 7;   // a device says it is still in use at most this often
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  var CENT = 0.005;

  function clean(text, most) {
    return String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most);
  }
  function cents(n) { return Math.round(n * 100) / 100; }

  /* An opened entry made safe to use, or null when it can't be used. */
  function readPayload(p) {
    if (!p || typeof p !== 'object' || KINDS.indexOf(p.kind) === -1) return null;
    var amount = Number(p.amount);
    var name = clean(p.name, 80);
    if (!name || !isFinite(amount) || amount < 0 || amount > 10000000) return null;
    var date = DATE.test(String(p.date || '')) ? String(p.date) : '';
    return { kind: p.kind, name: name, amount: cents(amount), date: date,
      ref: clean(p.ref, 40), from: clean(p.from, 24) || 'the crew' };
  }

  /* The key that makes the same entry count once: what it is for, how much and when. */
  function usedKey(e) {
    return e.kind + ':' + (e.ref ? 'ref:' + e.ref.toLowerCase() : e.name.toLowerCase()) + '|' + e.amount + '|' + e.date;
  }

  function remember(list, key) {
    list.push(key);
    if (list.length > KEEP_SEEN) list.splice(0, list.length - KEEP_SEEN);
  }

  function sameName(a, b) { return clean(a, 80).toLowerCase() === clean(b, 80).toLowerCase(); }
  function withRef(income, ref) {
    return income.filter(function (i) { return i.agentRef && String(i.agentRef).toLowerCase() === ref.toLowerCase(); });
  }

  /* The open invoice a payment pays, or null. With an invoice number, only that
     invoice: if it is already received (he ticked it), nothing else is guessed. */
  function matchFor(income, e) {
    var open = function (i) { return !i.received; };
    if (e.ref) {
      var mine = withRef(income, e.ref);
      if (mine.length) return mine.filter(open)[0] || null;
    }
    var byName = income.filter(open).filter(function (i) { return sameName(i.name, e.name) && Math.abs(Number(i.amount) - e.amount) < CENT; });
    return byName.length === 1 ? byName[0] : null;
  }

  function addInvoice(data, e, makeId, when) {
    var had = e.ref ? withRef(data.income, e.ref).filter(function (i) { return !i.agentPart; })[0] : null;
    if (had) {
      if (had.received) return '';
      var paid = withRef(data.income, e.ref).filter(function (i) { return i.agentPart; })
        .reduce(function (sum, i) { return sum + (Number(i.amount) || 0); }, 0);
      had.amount = cents(Math.max(0, e.amount - paid));
      had.expectedDate = when;
      data.agentNew.push(had.id);
      return 'Invoice changed: ' + had.name;
    }
    var id = makeId();
    data.income.push({ id: id, name: e.name, amount: e.amount, expectedDate: when, confidence: 'confirmed',
      recurrence: 'once', received: false, agentRef: e.ref, agentFrom: e.from });
    data.agentNew.push(id);
    return 'Invoice added: ' + e.name;
  }

  function addPayment(data, e, makeId, when) {
    var match = matchFor(data.income, e);
    if (match && e.amount >= Number(match.amount) - CENT) {
      match.received = true;
      match.receivedDate = when;
      match.agentPaid = e.from;
      match.agentToAccount = e.amount;
      data.agentNew.push(match.id);
      return 'Marked received: ' + match.name;
    }
    var id = makeId();
    var row = { id: id, name: match ? match.name : e.name, amount: e.amount, expectedDate: when, confidence: 'confirmed',
      recurrence: 'once', received: true, receivedDate: when, agentRef: e.ref, agentFrom: e.from, agentPaid: e.from,
      agentToAccount: e.amount };
    if (match) {
      match.amount = cents(Number(match.amount) - e.amount);
      row.agentPart = true;
      data.agentNew.push(match.id);
    } else {
      row.agentUnmatched = true;
    }
    data.income.push(row);
    data.agentNew.push(id);
    return (match ? 'Part paid: ' : 'Payment added: ') + row.name;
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
    return e.kind === 'invoice' ? addInvoice(data, e, makeId, when) : addPayment(data, e, makeId, when);
  }

  /* The payments still waiting for him to say which account they went into. */
  function waitingForAccount(data) {
    return (data && Array.isArray(data.income) ? data.income : []).filter(function (i) { return Number(i.agentToAccount) > 0; });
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

  function readKeys(keysText) {
    try { var parsed = JSON.parse(keysText || '{"keys":[]}'); if (parsed && Array.isArray(parsed.keys)) return parsed; } catch (err) { /* broken: start over */ }
    return { keys: [] };
  }
  function daysBetween(a, b) { return (Date.parse(b) - Date.parse(a)) / 86400000; }

  /* The device's own key in the shared list of public keys, with the day it was last
     in use (the crew's script stops locking entries for a device unused for months).
     The list's new text, or null when nothing needs writing. */
  function withDeviceKey(keysText, device, today, home) {
    var list = readKeys(keysText);
    var had = list.keys.filter(function (k) { return k && k.id === device.id; })[0];
    var fresh = had && had.seen && !(daysBetween(had.seen, today) >= STALE_DAYS);
    var sameHome = !home || (had && had.home === home);
    if (had && had.jwk && had.jwk.n === device.jwk.n && fresh && sameHome) return null;
    list.keys = list.keys.filter(function (k) { return k && k.id !== device.id; });
    var row = { id: device.id, name: device.name, added: device.added, seen: today,
      jwk: { kty: 'RSA', n: device.jwk.n, e: device.jwk.e, alg: 'RSA-OAEP-256' } };
    if (home) row.home = String(home); // the address the app ran at, so an old copy can be told apart
    list.keys.push(row);
    return JSON.stringify(list, null, 2) + '\n';
  }

  /* The devices the crew's entries are locked for, for him to check: [{name, added, seen, mine, elsewhere}].
     `elsewhere`: the key was made by the app at another address than `home` (an old copy). */
  function devicesIn(keysText, myId, home) {
    return readKeys(keysText).keys.filter(function (k) { return k && k.id; }).map(function (k) {
      return { id: String(k.id), name: clean(k.name, 30) || 'a device', added: clean(k.added, 10), seen: clean(k.seen, 10), mine: k.id === myId,
        elsewhere: !!home && k.id !== myId && k.home !== home };
    });
  }

  /* The list of public keys without one device (he removed it), or null when it isn't there. */
  function withoutDevice(keysText, id) {
    var list = readKeys(keysText);
    var kept = list.keys.filter(function (k) { return !(k && k.id === id); });
    if (kept.length === list.keys.length) return null;
    list.keys = kept;
    return JSON.stringify(list, null, 2) + '\n';
  }

  /* Devices listed now that this device hadn't seen before (not itself). `known` null: the first look, nothing is new. */
  function newDevices(devices, known) {
    if (!Array.isArray(known)) return [];
    return (devices || []).filter(function (d) { return !d.mine && known.indexOf(d.id) === -1; });
  }

  var api = { readPayload: readPayload, usedKey: usedKey, applyEntry: applyEntry, waiting: waiting, waitingForAccount: waitingForAccount,
    withDeviceKey: withDeviceKey, devicesIn: devicesIn, withoutDevice: withoutDevice, newDevices: newDevices, KEEP_SEEN: KEEP_SEEN };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.AgentEntries = api;
})(this);
