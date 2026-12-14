/* The move to the app's own address. Every app on screenersbear.github.io shares one
   browser storage, so the app moved to an address of its own (Starky, 2026-12-14).
   At the old address it only hands his data over, in a move file he saves, and then
   wipes itself. At the new address the move file is brought in like a backup, with the
   GitHub key the crew's logging uses. The sums only: the screens are move-view.js.
   Loaded as window.MoveRules, or required by the tests. */
(function (root) {
  'use strict';

  var OLD_ORIGIN = 'https://screenersbear.github.io';
  // The app's own address. Empty until it exists: then nothing moves.
  var NEW_HOME = 'https://letthekingsee.github.io/';
  var KIND = 'let-the-king-see-move';
  var LISTS = ['accounts', 'creditCards', 'bills', 'income', 'debts', 'paymentHistory'];

  function originOf(url) {
    try { return new URL(url).origin; } catch (e) { return ''; }
  }

  /* True at the old, shared address once the new one is set. */
  function movesFrom(origin, newHome) {
    var to = originOf(newHome);
    return !!to && /^https:\/\//.test(to) && origin === OLD_ORIGIN && to !== origin;
  }

  /* A key in the crew's list from the old address (or from before addresses were noted). */
  function isOldAddress(home) {
    return !home || home === OLD_ORIGIN;
  }

  /* Nothing of his in the data: no account, card, bill, income, debt or history. */
  function isEmpty(data) {
    if (!data || typeof data !== 'object') return true;
    return LISTS.every(function (k) { return !Array.isArray(data[k]) || data[k].length === 0; });
  }

  function fileName(today) {
    return 'let-the-king-see-move-' + (/^\d{4}-\d{2}-\d{2}$/.test(today) ? today : 'file') + '.json';
  }

  /* The move file's text: everything in the app, and the GitHub key it uses if any. */
  function makeMoveFile(data, key, today) {
    if (!data || typeof data !== 'object') throw new Error('There is nothing to move.');
    var github = key && key.repo && key.token ? { repo: String(key.repo), token: String(key.token) } : null;
    return JSON.stringify({ kind: KIND, version: 1, made: today || null, data: data, github: github }, null, 2);
  }

  /* A file he picked: a move file or an ordinary backup. {data, github}, or an error he can read. */
  function readImport(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { throw new Error('That file could not be read as Let the King See data.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('That file could not be read as Let the King See data.');
    if (parsed.kind === KIND) {
      if (parsed.version !== 1) throw new Error('That move file is from a newer version of the app. Open the app once more to update it, then try again.');
      if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) throw new Error('That move file has no data in it.');
      var g = parsed.github;
      var github = g && typeof g.repo === 'string' && typeof g.token === 'string' && g.repo && g.token ? { repo: g.repo, token: g.token } : null;
      return { data: parsed.data, github: github, move: true };
    }
    if (!LISTS.some(function (k) { return Array.isArray(parsed[k]); })) throw new Error('That file could not be read as Let the King See data.');
    return { data: parsed, github: null, move: false };
  }

  var api = { OLD_ORIGIN: OLD_ORIGIN, NEW_HOME: NEW_HOME, KIND: KIND, movesFrom: movesFrom, isOldAddress: isOldAddress,
    isEmpty: isEmpty, fileName: fileName, makeMoveFile: makeMoveFile, readImport: readImport, originOf: originOf };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MoveRules = api;
})(this);
