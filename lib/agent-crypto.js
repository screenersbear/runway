/* The lock on the crew's entries. Each of his devices makes its own key pair here:
   the private half never leaves the device (it can't even be read out, only used),
   the public half goes in the private sync repository so the crew can lock an entry
   for that device. The crew can add entries but never read them back.
   RSA-OAEP with SHA-256, 3072 bits; an entry is one or more locked blocks, joined
   after opening. The crew's side is steps/tools/runway_log.py in JOB SYSTEM.
   Loaded as window.AgentCrypto in the browser, with require() in the tests. */
(function (root) {
  'use strict';

  var ALG = { name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

  function subtle() { return (root.crypto || globalThis.crypto).subtle; }

  function fromBase64(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* A new key pair; the private half can be used but never exported. */
  function makeKeyPair() {
    return subtle().generateKey(ALG, false, ['encrypt', 'decrypt']);
  }

  /* The public half as the crew's script reads it: {n, e} in base64url. */
  function publicJwk(pair) {
    return subtle().exportKey('jwk', pair.publicKey).then(function (j) { return { n: j.n, e: j.e }; });
  }

  /* An entry's blocks opened with this device's private key, as the object the crew wrote. */
  function openEntry(privateKey, chunks) {
    if (!Array.isArray(chunks) || !chunks.length || chunks.length > 16) return Promise.reject(new Error('bad entry'));
    return Promise.all(chunks.map(function (c) {
      return subtle().decrypt({ name: 'RSA-OAEP' }, privateKey, fromBase64(c)).then(function (b) { return new Uint8Array(b); });
    })).then(function (parts) {
      var size = parts.reduce(function (s, p) { return s + p.length; }, 0);
      var all = new Uint8Array(size), at = 0;
      parts.forEach(function (p) { all.set(p, at); at += p.length; });
      return JSON.parse(new TextDecoder().decode(all));
    });
  }

  var api = { makeKeyPair: makeKeyPair, publicJwk: publicJwk, openEntry: openEntry, fromBase64: fromBase64 };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.AgentCrypto = api;
})(typeof self !== 'undefined' ? self : this);
