/* The move to the app's own address, on screen (the sums are move-rules.js).
   At the old, shared address the app shows only the move screen: save the move file,
   open the new address, then wipe this old copy. At the new address, an empty app
   offers to bring the move file in. Uses window.RunwayApp, window.AgentSync and
   window.MoveRules. Loaded as window.MoveView. */
(function (root) {
  'use strict';

  var doc = root.document;
  var rules = root.MoveRules;
  function el(id) { return doc.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function newHome() { return rules.NEW_HOME; }
  function shown(url) { return String(url).replace(/^https:\/\//, '').replace(/\/$/, ''); }

  /* True at the old address: the move screen is all there is. */
  function isOld() { return rules.movesFrom(root.location.origin, newHome()); }

  function screen() {
    var box = el('moveScreen');
    if (!box) {
      box = doc.createElement('div');
      box.id = 'moveScreen';
      box.className = 'move-screen';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      doc.body.appendChild(box);
    }
    doc.body.classList.add('moving');
    return box;
  }
  function link() {
    return '<a class="move-link" href="' + esc(newHome()) + '" target="_blank" rel="noopener">' + esc(shown(newHome())) + '</a>';
  }

  function emptyHtml(extra) {
    return '<div class="move-card"><div class="section-title">LET THE KING SEE HAS MOVED</div>' +
      '<p>Nothing of yours is kept at this address on this device. The app is now at ' + link() + '.</p>' +
      (extra || '') +
      '<p class="hint">You can delete this old Home Screen icon.</p></div>';
  }

  function stepsHtml(saved) {
    return '<div class="move-card"><div class="section-title">LET THE KING SEE HAS MOVED</div>' +
      '<p>To keep your money private, the app now has its own address: ' + link() + '. Three steps on this device:</p>' +
      '<ol class="move-steps">' +
        '<li><strong>Save the move file.</strong> It holds your numbers and the GitHub key the crew\'s logging uses.' +
          '<button class="btn" type="button" id="moveSave">' + (saved ? 'Save it again' : 'Save the move file') + '</button>' +
          (saved ? '<span class="move-done">Saved.</span>' : '') + '</li>' +
        '<li><strong>Open the new address</strong>, add it to your Home Screen, open it from there and pick the move file.' +
          '<a class="btn secondary" id="moveOpen" href="' + esc(newHome()) + '" target="_blank" rel="noopener">Open ' + esc(shown(newHome())) + '</a></li>' +
        '<li><strong>Wipe this old copy</strong> once the new address shows your numbers.' +
          '<button class="btn secondary" type="button" id="moveWipe">Wipe this old copy</button></li>' +
      '</ol></div>';
  }

  function confirmHtml(saved) {
    return '<div class="move-card"><div class="section-title">WIPE THIS OLD COPY?</div>' +
      (saved ? '' : '<p><strong>You haven\'t saved the move file on this visit.</strong> Without it, nothing here can be brought back.</p>') +
      '<p>This deletes everything Let the King See keeps at the old address on this device. Do it only once ' + link() + ' shows your numbers.</p>' +
      '<div class="form-actions" style="flex-direction:column;">' +
        (saved ? '' : '<button class="btn" type="button" id="moveSaveFirst">Save the move file</button>') +
        '<button class="btn danger" type="button" id="moveWipeYes">Wipe it</button>' +
        '<button class="btn secondary" type="button" id="moveWipeNo">Not yet</button>' +
      '</div></div>';
  }

  var saved = false;
  function showOld() {
    var box = screen();
    var app = root.RunwayApp;
    if (rules.isEmpty(app.data())) { box.innerHTML = emptyHtml(); return; }
    box.innerHTML = stepsHtml(saved);
    el('moveSave').addEventListener('click', save);
    el('moveWipe').addEventListener('click', function () {
      box.innerHTML = confirmHtml(saved);
      if (el('moveSaveFirst')) el('moveSaveFirst').addEventListener('click', save);
      el('moveWipeNo').addEventListener('click', showOld);
      el('moveWipeYes').addEventListener('click', wipe);
    });
  }

  /* The move file, through the share sheet where there is one (Save to Files), else a download. */
  function save() {
    var app = root.RunwayApp;
    root.AgentSync.findKey().catch(function () { return null; }).then(function (key) {
      var name = rules.fileName(app.today());
      var text = rules.makeMoveFile(app.data(), key, app.today());
      var file = typeof root.File === 'function' ? new root.File([text], name, { type: 'application/json' }) : null;
      var nav = root.navigator;
      if (file && nav.canShare && nav.share && nav.canShare({ files: [file] })) {
        return nav.share({ files: [file], title: name }).then(function () { return true; }, function (e) {
          return !(e && e.name === 'AbortError') && app.download(name, text, 'application/json');
        });
      }
      return app.download(name, text, 'application/json');
    }).then(function (ok) {
      if (ok !== false) { saved = true; showOld(); }
    });
  }

  /* Everything of this app at the old address on this device: its data, the crew-logging
     store (and this device's key off the crew's list), its cached files and its worker.
     Never another app's: Rounds and the notebooks keep theirs. */
  function wipe() {
    var box = screen();
    box.innerHTML = '<div class="move-card"><p>Wiping this old copy.</p></div>';
    root.AgentSync.leave().then(function (r) {
      root.RunwayApp.forgetAll();
      var c = root.caches;
      var cached = c ? c.keys().then(function (names) {
        return Promise.all(names.filter(function (n) { return /^runway-/.test(n); }).map(function (n) { return c.delete(n); }));
      }).catch(function () {}) : Promise.resolve();
      var sw = root.navigator.serviceWorker;
      var worker = sw && sw.getRegistrations ? sw.getRegistrations().then(function (list) {
        return Promise.all(list.filter(function (reg) { return /\/runway\/$/.test(reg.scope); }).map(function (reg) { return reg.unregister(); }));
      }).catch(function () {}) : Promise.resolve();
      return Promise.all([cached, worker]).then(function () { return r; });
    }).then(function (r) {
      box.innerHTML = emptyHtml(r.listGone ? '' : '<p class="hint">I couldn\'t reach GitHub to take this device off the crew\'s list. It can\'t open anything any more, and you can remove it from the list at the new address.</p>');
    });
  }

  /* At the new address: while the app is empty, a card offering to bring the move file in. */
  function renderCard() {
    var card = el('moveIn');
    if (!card) return;
    var home = rules.originOf(newHome());
    var show = !!home && root.location.origin === home && rules.isEmpty(root.RunwayApp.data());
    card.hidden = !show;
  }

  /* A file he picked (a move file or an ordinary backup). The key in a move file is used
     here only when crew logging has none on this device yet. */
  function bringIn(text) {
    var app = root.RunwayApp, sync = root.AgentSync, got;
    try { got = rules.readImport(text); } catch (e) { return Promise.reject(e); }
    app.replaceData(got.data);
    if (!got.github) return Promise.resolve(got);
    return sync.findKey().catch(function () { return null; }).then(function (key) {
      if (key) return got;
      return sync.setKey(got.github.repo, got.github.token).then(function () { sync.forget(); sync.tick(); return got; }, function () { return got; });
    });
  }

  root.MoveView = { isOld: isOld, showOld: showOld, renderCard: renderCard, bringIn: bringIn };
})(self);
