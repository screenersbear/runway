/* What he sees of the crew's logging: one line on the Income screen (on, off, or what
   went wrong), a short note when new entries land, a dot on the Income tab until he
   looks, and the CREW LOGGING sheet from the menu where a key can be pasted. Uses the
   app's hooks (window.RunwayApp) and the loop (window.AgentSync). */
(function (root) {
  'use strict';

  var doc = root.document;
  function el(id) { return doc.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function clock(d) {
    if (!d) return '';
    var h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
    return (h % 12 || 12) + ':' + m + (h < 12 ? ' AM' : ' PM');
  }

  /* The line on the Income screen. */
  function renderStatus(s) {
    var box = el('crewStatus');
    if (!box) return;
    var text, button = false;
    var fresh = s.newDevices && s.newDevices.length;
    if (fresh) { text = 'A new device can open the crew\'s entries: ' + s.newDevices.map(function (d) { return d.name; }).join(', ') + '. Check it\'s yours.'; button = 'Check'; }
    else if (s.state === 'on') text = 'Invoices and payments the crew logs arrive here on their own. Last checked ' + clock(s.at) + '.';
    else if (s.state === 'off') { text = 'Crew logging is off on this device.'; button = true; }
    else if (s.state === 'trouble') { text = s.error; button = true; }
    else if (s.state === 'unsupported') text = "This browser can't open the crew's entries.";
    else text = 'Checking for the crew\'s entries.';
    box.className = 'crew-status ' + (fresh ? 'trouble' : s.state);
    box.innerHTML = '<span class="crew-light" aria-hidden="true"></span><span class="crew-text">' + esc(text) + '</span>' +
      (button ? '<button class="btn secondary small" type="button" data-crew-setup>' + (button === true ? 'Set up' : button) + '</button>' : '');
    var b = box.querySelector('[data-crew-setup]');
    if (b) b.addEventListener('click', openSheet);
  }

  /* A short note at the top when entries land; it goes by itself. */
  var noteTimer = null;
  function showNote(notes) {
    if (!notes || !notes.length) return;
    var box = el('crewNote');
    box.textContent = notes.length === 1 ? notes[0] : notes.length + ' new from the crew. ' + notes[notes.length - 1];
    box.classList.add('show');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { box.classList.remove('show'); }, 6000);
  }

  /* The dot on the Income tab while something new waits there. */
  function renderDot(count) {
    var tab = doc.querySelector('#tabbar .tab[data-screen="income"]');
    if (!tab) return;
    tab.classList.toggle('has-new', count > 0);
    tab.setAttribute('aria-label', count > 0 ? 'Income, ' + count + ' new from the crew' : 'Income');
  }

  function devicesHtml(list, fresh) {
    if (!list || !list.length) return '';
    var isNew = function (d) { return (fresh || []).some(function (n) { return n.id === d.id; }); };
    return '<div class="section-title">DEVICES THAT CAN OPEN ENTRIES</div><ul class="crew-devices">' + list.map(function (d) {
      return '<li><span><strong>' + esc(d.name) + (d.mine ? ' (this one)' : '') + (isNew(d) ? ' (new)' : '') + (d.elsewhere ? ' (old address)' : '') + '</strong> added ' +
        esc(d.added || 'on an unknown day') + (d.seen ? ', last used ' + esc(d.seen) : '') + '</span>' +
        (d.mine ? '' : '<button class="btn secondary small" type="button" data-remove-device="' + esc(d.id) + '">Remove</button>') + '</li>';
    }).join('') + '</ul><p class="hint">Remove any device that isn\'t yours. The crew\'s next entries won\'t be locked for it.' +
      (list.some(function (d) { return d.elsewhere; }) ? ' A device marked old address is a copy of the app from before the move: remove it once that device has moved, or it goes by itself after a few months unused.' : '') + '</p>';
  }

  function sheetHtml(key, sync) {
    var from = key ? (key.from === 'here' ? 'the key pasted here' : 'the key ' + key.from + ' already has on this device') : '';
    return '<div class="form">' +
      '<div class="section-title" style="margin-top:0;">CREW LOGGING</div>' +
      '<p class="hint">When the crew logs an invoice or a payment in Dubsado, they add it here too. Each entry is locked for the devices listed below, and only they can open it. Nothing about your money is saved anywhere public. Anyone who can add to the repository could add a device of their own, so check the list holds only yours.</p>' +
      devicesHtml(sync.status().devices, sync.status().newDevices) +
      (key ? '<p class="hint"><strong>On.</strong> Using ' + esc(from) + ' for ' + esc(key.repo) + '.</p>'
           : '<p class="hint"><strong>Off on this device.</strong> If Rounds already syncs on this phone, it turns on by itself. If not, paste the same GitHub key Rounds uses (it starts with github_pat_). The repository is filled in.</p>') +
      '<div class="form-row"><label for="f-crew-repo">REPOSITORY</label><input type="text" id="f-crew-repo" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(key ? key.repo : 'screenersbear/rounds-data') + '"></div>' +
      '<div class="form-row"><label for="f-crew-token">GITHUB KEY</label><input type="password" id="f-crew-token" autocomplete="off" placeholder="' + (key ? 'Leave empty to keep the one in use' : 'Paste the key') + '"></div>' +
      '<p class="hint" id="f-crew-error" role="alert"></p>' +
      '<div class="form-actions" style="flex-direction:column;">' +
        '<button class="btn" id="f-crew-save" type="button">Save</button>' +
        (key && key.from === 'here' ? '<button class="btn secondary" id="f-crew-forget" type="button">Stop using the pasted key</button>' : '') +
        '<button class="btn secondary" id="f-crew-cancel" type="button">Cancel</button>' +
      '</div></div>';
  }

  function openSheet() {
    var app = root.RunwayApp, sync = root.AgentSync;
    var menu = el('menuDropdown');
    if (menu) menu.classList.remove('open');
    sync.findKey().catch(function () { return null; }).then(function (key) {
      el('modalCard').innerHTML = sheetHtml(key, sync);
      el('modalOverlay').classList.add('open');
      if ((sync.status().newDevices || []).length) sync.knowDevices();
      Array.prototype.forEach.call(el('modalCard').querySelectorAll('[data-remove-device]'), function (b) {
        b.addEventListener('click', function () {
          b.disabled = true;
          sync.removeDevice(b.getAttribute('data-remove-device')).then(function () { app.closeModal(); openSheet(); }, function (e) {
            b.disabled = false; el('f-crew-error').textContent = e.message;
          });
        });
      });
      el('f-crew-cancel').addEventListener('click', app.closeModal);
      var forget = el('f-crew-forget');
      if (forget) forget.addEventListener('click', function () { sync.setKey(null).then(function () { app.closeModal(); sync.tick(); }); });
      el('f-crew-save').addEventListener('click', function () {
        var token = el('f-crew-token').value;
        if (!token.trim()) { app.closeModal(); sync.tick(); return; }
        sync.setKey(el('f-crew-repo').value, token).then(function () { app.closeModal(); sync.tick(); }, function (e) {
          el('f-crew-error').textContent = e.message;
        });
      });
    });
  }

  /* A payment the crew logged: which account it went into, as when he ticks one received
     by hand. Adding puts the amount on that account's balance; either answer clears it. */
  function openAccountSheet(id) {
    var app = root.RunwayApp, data = app.data();
    var row = data.income.filter(function (i) { return i.id === id; })[0];
    if (!row) return;
    var amount = Number(row.agentToAccount) || 0;
    var accounts = data.accounts || [];
    el('modalCard').innerHTML = '<div class="form">' +
      '<div class="section-title" style="margin-top:0;">PICK THE ACCOUNT</div>' +
      '<p class="hint">' + esc(row.agentPaid || 'The crew') + ' logged ' + esc(app.money(amount)) + ' from ' + esc(row.name) + '. Pick the account it went into to add it to that balance. If you already counted it there, say so.</p>' +
      (accounts.length
        ? '<div class="form-row"><label for="f-crewacct-amount">AMOUNT</label><input type="number" step="0.01" id="f-crewacct-amount" value="' + amount + '"></div>' +
          '<div class="form-row"><label for="f-crewacct-account">BANK / ACCOUNT</label><select id="f-crewacct-account">' +
          accounts.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('') + '</select></div>'
        : '<p class="hint">Add an account on the Runway screen to add this amount there.</p>') +
      '<div class="form-actions" style="flex-direction:column;">' +
        (accounts.length ? '<button class="btn" id="f-crewacct-add" type="button">Add it to this account</button>' : '') +
        '<button class="btn secondary" id="f-crewacct-skip" type="button">I already counted it</button>' +
        '<button class="btn secondary" id="f-crewacct-cancel" type="button">Not now</button>' +
      '</div></div>';
    el('modalOverlay').classList.add('open');
    function done() { delete row.agentToAccount; app.closeModal(); app.save([]); }
    var add = el('f-crewacct-add');
    if (add) add.addEventListener('click', function () {
      var acct = accounts.filter(function (a) { return a.id === el('f-crewacct-account').value; })[0];
      var value = Number(el('f-crewacct-amount').value);
      if (acct && isFinite(value)) acct.balance = (Number(acct.balance) || 0) + value;
      done();
    });
    el('f-crewacct-skip').addEventListener('click', done);
    el('f-crewacct-cancel').addEventListener('click', app.closeModal);
  }

  root.AgentView = { renderStatus: renderStatus, showNote: showNote, renderDot: renderDot, openSheet: openSheet, openAccountSheet: openAccountSheet };
})(self);
