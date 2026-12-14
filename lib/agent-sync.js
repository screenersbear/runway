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
      opening = ask(r).catch(function (e) { opening = null; throw e; });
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
    var headers = { Authorization: 'Bearer ' + key.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (opts.etag) headers['If-None-Match'] = opts.etag;
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch(GITHUB + '/repos/' + key.repo + '/contents/' + path, { method: opts.method || 'GET', body: opts.body, headers: headers, cache: 'no-store' })
      .catch(function () { throw new Error("Couldn't reach GitHub. It tries again once you're online."); });
  }
  function problem(res, key) {
    if (res.status === 401) return new Error('GitHub turned the key down. If it expired, make a new one and paste it in.');
    if (res.status === 403 || res.status === 429) return new Error('GitHub asked to slow down. It tries again by itself.');
    if (res.status === 404) return new Error("GitHub can't find " + key.repo + ', or the key can\'t see it.');
    return new Error('GitHub answered with an error (' + res.status + '). It tries again by itself.');
  }
  /* {sha, text, same}: same is true when nothing changed since the last look. */
  function readFile(key, path) {
    var was = seen[path];
    return call(key, path, { etag: was && was.etag }).then(function (res) {
      if (res.status === 304 && was) return { sha: was.sha, text: was.text, same: true };
      if (res.status === 404) return { sha: null, text: null, same: false };
      if (!res.ok) throw problem(res, key);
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
  var app = null, timer = null, busy = false, listed = false;
  var status = { state: 'starting', at: null, error: null, from: null, last: '' };
  function tell(changes) { Object.assign(status, changes); if (app && app.onStatus) app.onStatus(status); }

  /* The device's public key in runway/keys.json (checked once each time the app opens). */
  function listDevice(key, me) {
    if (listed) return Promise.resolve();
    return readFile(key, KEYS).then(function (f) {
      var text = root.AgentEntries.withDeviceKey(f.text, me);
      if (!text) { listed = true; return; }
      return writeFile(key, KEYS, text, f.sha, 'Let the King See: ' + me.name + ' can now be sent entries').then(function (ok) { listed = ok; });
    });
  }

  function useNew(key, me) {
    return readFile(key, INBOX).then(function (f) {
      if (f.same || !f.text) return;
      var inbox; try { inbox = JSON.parse(f.text); } catch (e) { return; }
      var data = app.data();
      data.agentApplied = Array.isArray(data.agentApplied) ? data.agentApplied : [];
      var list = root.AgentEntries.waiting(inbox, me.id, data.agentApplied);
      if (!list.length) return;
      var notes = [];
      return list.reduce(function (chain, item) {
        return chain.then(function () {
          return root.AgentCrypto.openEntry(me.pair.privateKey, item.chunks).then(function (payload) {
            var note = root.AgentEntries.applyEntry(data, payload, app.makeId, app.today());
            if (note) notes.push(note);
          }, function () { /* can't be opened by this device: skipped for good */ }).then(function () {
            data.agentApplied.push(item.id);
            if (data.agentApplied.length > root.AgentEntries.KEEP_SEEN) data.agentApplied.splice(0, data.agentApplied.length - root.AgentEntries.KEEP_SEEN);
          });
        });
      }, Promise.resolve()).then(function () { app.save(notes); if (notes.length) tell({ last: notes[notes.length - 1] }); });
    });
  }

  function tick() {
    clearTimeout(timer);
    if (busy || document.visibilityState === 'hidden') { timer = setTimeout(tick, EVERY); return Promise.resolve(); }
    busy = true;
    return findKey().then(function (key) {
      if (!key) { tell({ state: 'off', from: null, error: null }); return; }
      return device().then(function (me) {
        return listDevice(key, me).then(function () { return useNew(key, me); });
      }).then(function () { tell({ state: 'on', at: new Date(), error: null, from: key.from }); });
    }).catch(function (e) {
      tell({ state: 'trouble', error: (e && e.message) || 'Something went wrong. It tries again by itself.' });
    }).then(function () {
      busy = false;
      timer = setTimeout(tick, status.state === 'trouble' ? EVERY * 6 : EVERY);
    });
  }

  function start(hooks) {
    app = hooks;
    if (!root.indexedDB || !root.crypto || !root.crypto.subtle) { tell({ state: 'unsupported' }); return; }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') tick(); });
    root.addEventListener('online', tick);
    tick();
  }

  root.AgentSync = { start: start, tick: tick, setKey: setKey, findKey: findKey, status: function () { return status; }, deviceName: deviceName };
})(self);
