/* The crew's entries reaching this device. Every few seconds while the app is open it
   asks the private sync repository (screenersbear/rounds-data, the one Rounds uses)
   whether runway/inbox.json changed; "not modified" answers cost nothing. New entries
   locked for this device are opened here and used on the data (agent-entries.js).
   Nothing about money is ever written back: the device only adds its public key to
   runway/keys.json, once. The GitHub key is the one Rounds or the notebooks already
   have on this device (same site), or one pasted in here. Kept in its own database,
   runway-sync, so it is never in an export. Loaded as window.AgentSync. */
(function (root) {
  'use strict';

  var DB = 'runway-sync', KEYS = 'runway/keys.json', INBOX = 'runway/inbox.json';
  var EVERY = 5000, GITHUB = 'https://api.github.com';
  var ask = function (r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); };

  /* ---------- this device's own store ---------- */
  var opening = null;
  function openDb() {
    if (!opening) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('meta', { keyPath: 'key' }); };
      // Another copy deleting the store (the old address wiping itself) is never held up by this one.
      opening = ask(r).then(function (db) { db.onversionchange = function () { db.close(); opening = null; }; return db; })
        .catch(function (e) { opening = null; throw e; });
    }
    return opening;
  }
  function getMeta(key) {
    return openDb().then(function (db) { return ask(db.transaction('meta').objectStore('meta').get(key)); }).then(function (row) { return row ? row.value : null; });
  }
  function setMeta(key, value) {
    return openDb().then(function (db) {
      var tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key: key, value: value });
      return new Promise(function (ok, no) { tx.oncomplete = ok; tx.onerror = tx.onabort = function () { no(tx.error); }; });
    });
  }

  /* Another app's key on this site, read without ever making its database. */
  function otherKey(dbName, metaKey) {
    if (!indexedDB.databases) return Promise.resolve(null);
    return indexedDB.databases().then(function (known) {
      if (!known.some(function (d) { return d.name === dbName; })) return null;
      return ask(indexedDB.open(dbName)).then(function (db) {
        try {
          if (!db.objectStoreNames.contains('meta')) { db.close(); return null; }
          return ask(db.transaction('meta').objectStore('meta').get(metaKey)).then(function (row) {
            db.close();
            var v = row && row.value;
            return v && v.repo && v.token ? { repo: v.repo, token: v.token } : null;
          });
        } catch (e) { db.close(); return null; }
      });
    }).catch(function () { return null; });
  }

  /* {repo, token, from} or null: pasted here first, then Rounds', then the notebooks'. */
  function findKey() {
    return getMeta('key').then(function (own) {
      if (own && own.repo && own.token) return { repo: own.repo, token: own.token, from: 'here' };
      return otherKey('rounds-device', 'sync').then(function (k) {
        if (k) return { repo: k.repo, token: k.token, from: 'Rounds' };
        return otherKey('df-sync', 'key').then(function (d) { return d ? { repo: d.repo, token: d.token, from: 'the notebooks' } : null; });
      });
    });
  }
  function setKey(repo, token) {
    if (repo == null) return setMeta('key', null);
    var r = String(repo).trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
    var t = String(token || '').trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(r) || !t) return Promise.reject(new Error('Give the repository (owner/name) and the key.'));
    return setMeta('key', { repo: r, token: t });
  }

  function deviceName(ua) {
    return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Macintosh/.test(ua) ? 'Mac' : 'browser';
  }

  /* This device: {id, name, pair, jwk}, made once. */
  function device() {
    return getMeta('device').then(function (d) {
      if (d && d.pair) return d;
      return root.AgentCrypto.makeKeyPair().then(function (pair) {
        return root.AgentCrypto.publicJwk(pair).then(function (jwk) {
          var made = { id: 'dev-' + Math.random().toString(36).slice(2, 10), name: deviceName(navigator.userAgent),
            added: new Date().toISOString().slice(0, 10), pair: pair, jwk: jwk };
          return setMeta('device', made).then(function () { return made; });
        });
      });
    });
  }

  /* ---------- GitHub ---------- */
  var seen = {};
  function call(key, path, opts) {
    opts = opts || {};
    var headers = { Authorization: 'Bearer ' + key.token, Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28' };
    if (opts.etag) headers['If-None-Match'] = opts.etag;
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch(GITHUB + '/repos/' + key.repo + '/contents/' + path, { method: opts.method || 'GET', body: opts.body, headers: headers, cache: 'no-store' })
      .catch(function () { throw new Error("Couldn't reach GitHub. It tries again once you're online."); });
  }
  function problem(res, key) {
    if (res.status === 401) return new Error('GitHub turned the key down. If it expired, make a new one and paste it in.');
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) return new Error('GitHub asked to slow down. It tries again by itself.');
    if (res.status === 403) return new Error("The key can't add to " + key.repo + '. It needs read and write access to the contents.');
    if (res.status === 404) return new Error("GitHub can't find " + key.repo + ', or the key can\'t see it.');
    return new Error('GitHub answered with an error (' + res.status + '). It tries again by itself.');
  }
  /* {sha, text, same}: same is true when nothing changed since the last look. `raw`:
     the file's text as it is (any size; no sha, for a file this device never writes). */
  function readFile(key, path, raw) {
    var was = seen[path];
    return call(key, path, { etag: was && was.etag, raw: raw }).then(function (res) {
      if (res.status === 304 && was) return { sha: was.sha, text: was.text, same: true };
      if (res.status === 404) return { sha: null, text: null, same: false };
      if (!res.ok) throw problem(res, key);
      if (raw) return res.text().then(function (text) { seen[path] = { etag: res.headers.get('etag'), sha: null, text: text }; return { sha: null, text: text, same: false }; });
      return res.json().then(function (meta) {
        var text = new TextDecoder().decode(root.AgentCrypto.fromBase64(meta.content || ''));
        seen[path] = { etag: res.headers.get('etag'), sha: meta.sha, text: text };
        return { sha: meta.sha, text: text, same: false };
      });
    });
  }
  function writeFile(key, path, text, sha, message) {
    var bytes = new TextEncoder().encode(text), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var body = { message: message, content: btoa(bin) };
    if (sha) body.sha = sha;
    return call(key, path, { method: 'PUT', body: JSON.stringify(body) }).then(function (res) {
      delete seen[path];
      if (res.status === 409 || res.status === 422) return false;
      if (!res.ok) throw problem(res, key);
      return true;
    });
  }

  /* ---------- the loop ---------- */
  var app = null, timer = null, busy = false, listed = false, gone = false;
  var status = { state: 'starting', at: null, error: null, from: null, last: '' };
  function tell(changes) { Object.assign(status, changes); if (app && app.onStatus) app.onStatus(status); }

  /* The device's public key in runway/keys.json, and the day it was last in use
     (checked once each time the app opens). Also notes which devices are listed. */
  function listDevice(key, me) {
    if (listed) return Promise.resolve();
    return readFile(key, KEYS).then(function (f) {
      var home = root.location.origin;
      var text = root.AgentEntries.withDeviceKey(f.text, me, app.today(), home);
      status.devices = root.AgentEntries.devicesIn(text || f.text, me.id, home);
      // A device he hasn't seen in the list before is pointed out until he looks.
      return getMeta('knownDevices').then(function (known) {
        status.newDevices = root.AgentEntries.newDevices(status.devices, known);
        if (!known) return setMeta('knownDevices', status.devices.map(function (d) { return d.id; }));
      }).then(function () {
        if (!text) { listed = true; return; }
        return writeFile(key, KEYS, text, f.sha, 'Let the King See: ' + me.name + ' can be sent entries').then(function (ok) { listed = ok; });
      });
    });
  }


  function useNew(key, me) {
    return readFile(key, INBOX, true).then(function (f) {
      if (f.same || !f.text) return;
      var inbox; try { inbox = JSON.parse(f.text); } catch (e) { return; }
      var list = root.AgentEntries.waiting(inbox, me.id, app.data().agentApplied);
      if (!list.length) return;
      // Every entry is opened first, then all are used at once on the data as it is
      // then, so nothing he changes while they open is lost.
      return Promise.all(list.map(function (item) {
        return root.AgentCrypto.openEntry(me.pair.privateKey, item.chunks).catch(function () { return null; }); // can't be opened here: skipped for good
      })).then(function (payloads) {
        var data = app.data(), notes = [];
        data.agentApplied = Array.isArray(data.agentApplied) ? data.agentApplied : [];
        list.forEach(function (item, n) {
          if (data.agentApplied.indexOf(item.id) !== -1) return;
          var note = payloads[n] ? root.AgentEntries.applyEntry(data, payloads[n], app.makeId, app.today()) : '';
          if (note) notes.push(note);
          data.agentApplied.push(item.id);
        });
        if (data.agentApplied.length > root.AgentEntries.KEEP_SEEN) data.agentApplied.splice(0, data.agentApplied.length - root.AgentEntries.KEEP_SEEN);
        app.save(notes);
        if (notes.length) tell({ last: notes[notes.length - 1] });
      });
    });
  }

  function tick() {
    clearTimeout(timer);
    if (gone) return Promise.resolve();
    if (busy || document.visibilityState === 'hidden') { timer = setTimeout(tick, EVERY); return Promise.resolve(); }
    busy = true;
    return findKey().then(function (key) {
      if (!key) { tell({ state: 'off', from: null, error: null }); return; }
      return device().then(function (me) {
        // A key that can't write still reads: the inbox is checked either way.
        var keyTrouble = null;
        return listDevice(key, me).catch(function (e) { keyTrouble = e; }).then(function () { return useNew(key, me); })
          .then(function () { if (keyTrouble) throw keyTrouble; });
      }).then(function () { tell({ state: 'on', at: new Date(), error: null, from: key.from }); });
    }).catch(function (e) {
      tell({ state: 'trouble', error: (e && e.message) || 'Something went wrong. It tries again by itself.' });
    }).then(function () {
      busy = false;
      if (!gone) timer = setTimeout(tick, status.state === 'trouble' ? EVERY * 6 : EVERY);
    });
  }

  function start(hooks) {
    app = hooks;
    if (!root.indexedDB || !root.crypto || !root.crypto.subtle) { tell({ state: 'unsupported' }); return; }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') tick(); });
    root.addEventListener('online', tick);
    tick();
  }

  /* At the old address after the move: the loop runs only where logging was already on,
     so no new device key is ever made there. */
  function startIfSetUp(hooks) {
    if (!root.indexedDB || !indexedDB.databases) return Promise.resolve(false);
    return indexedDB.databases().then(function (known) {
      if (!known.some(function (d) { return d.name === DB; })) return false;
      return getMeta('device').then(function (me) { if (!me || gone) return false; start(hooks); return true; });
    }).catch(function () { return false; });
  }

  /* He has looked at the device list: what's there now is known, nothing is new. */
  function knowDevices() {
    status.newDevices = [];
    tell({});
    return setMeta('knownDevices', (status.devices || []).map(function (d) { return d.id; }));
  }

  /* He removed a device that isn't his: entries are no longer locked for it. */
  function removeDevice(id) {
    return findKey().then(function (key) {
      if (!key) throw new Error('Crew logging is off on this device.');
      return device().then(function (me) {
        if (id === me.id) throw new Error("This device can't remove itself.");
        return readFile(key, KEYS).then(function (f) {
          var text = root.AgentEntries.withoutDevice(f.text, id);
          if (!text) return true;
          return writeFile(key, KEYS, text, f.sha, 'Let the King See: a device removed');
        }).then(function (ok) {
          if (!ok) throw new Error('The list changed while saving. Try again.');
          status.devices = (status.devices || []).filter(function (d) { return d.id !== id; });
          return knowDevices();
        });
      });
    });
  }

  /* After a backup is brought in: read everything again on the next check. */
  function forget() { seen = {}; listed = false; }

  /* The old address wiping itself after the move: no more checks, this device's key off the
     crew's list (if GitHub can be reached; if not, the key is useless once its private half
     is gone below, and the crew's script drops it after months unused), then this
     device's own store deleted. Resolves {listGone: true|false}. */
  function idle() {
    return busy ? new Promise(function (ok) { setTimeout(ok, 50); }).then(idle) : Promise.resolve();
  }
  function leave() {
    gone = true; clearTimeout(timer); timer = null;
    var listGone = idle().then(function () { return Promise.all([findKey(), getMeta('device')]); }).then(function (both) {
      var key = both[0], me = both[1];
      if (!key || !me) return true;
      return readFile(key, KEYS).then(function (f) {
        var text = root.AgentEntries.withoutDevice(f.text, me.id);
        if (!text) return true;
        return writeFile(key, KEYS, text, f.sha, 'Let the King See: an old copy wiped itself');
      });
    }).catch(function () { return false; });
    return listGone.then(function (off) {
      return (opening || Promise.resolve(null)).then(function (db) { if (db) db.close(); }, function () {}).then(function () {
        opening = null;
        return new Promise(function (ok) {
          var r = indexedDB.deleteDatabase(DB);
          r.onsuccess = r.onerror = r.onblocked = function () { ok(); };
        });
      }).then(function () { return { listGone: off }; });
    });
  }

  root.AgentSync = { start: start, tick: tick, setKey: setKey, findKey: findKey, forget: forget, knowDevices: knowDevices, removeDevice: removeDevice, leave: leave, startIfSetUp: startIfSetUp, status: function () { return status; }, deviceName: deviceName };
})(self);
