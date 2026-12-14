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
    if (s.state === 'on') text = 'Invoices and payments the crew logs arrive here on their own. Last checked ' + clock(s.at) + '.';
    else if (s.state === 'off') { text = 'Crew logging is off on this device.'; button = true; }
    else if (s.state === 'trouble') { text = s.error; button = true; }
    else if (s.state === 'unsupported') text = "This browser can't open the crew's entries.";
    else text = 'Checking for the crew\'s entries.';
    box.className = 'crew-status ' + s.state;
    box.innerHTML = '<span class="crew-light" aria-hidden="true"></span><span class="crew-text">' + esc(text) + '</span>' +
      (button ? '<button class="btn secondary small" type="button" data-crew-setup>Set up</button>' : '');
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

  function sheetHtml(key) {
    var from = key ? (key.from === 'here' ? 'the key pasted here' : 'the key ' + key.from + ' already has on this device') : '';
    return '<div class="form">' +
      '<div class="section-title" style="margin-top:0;">CREW LOGGING</div>' +
      '<p class="hint">When the crew logs an invoice or a payment in Dubsado, they add it here too. Each entry is locked so only your own devices can open it. The crew can add entries but can never read them back, and no amounts are ever saved anywhere public.</p>' +
      (key ? '<p class="hint"><strong>On.</strong> Using ' + esc(from) + ' for ' + esc(key.repo) + '.</p>'
           : '<p class="hint"><strong>Off on this device.</strong> Set up Rounds sync on this device, or paste the same key here.</p>') +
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
      el('modalCard').innerHTML = sheetHtml(key);
      el('modalOverlay').classList.add('open');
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

  root.AgentView = { renderStatus: renderStatus, showNote: showNote, renderDot: renderDot, openSheet: openSheet };
})(self);
