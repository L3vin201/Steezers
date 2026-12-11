// ==========================================================================
// domain.js – Umzug auf die neue Adresse (steezers.app)
//
// Läuft als normales Skript ganz am Anfang (vor allen Modulen):
//  - Auf der ALTEN Adresse kommt bei jedem Start ein Popup "Neue Adresse".
//    Der Knopf öffnet die neue Adresse und nimmt die gespeicherten Sachen
//    mit (Outfit, Einstellungen, Tasten, Stats, eigene Parks …). Die stehen
//    im Teil nach dem # der Adresse – der wird nie an einen Server geschickt.
//    Login-Daten werden NICHT mitgenommen (man meldet sich drüben neu an).
//  - Auf der NEUEN Adresse werden mitgebrachte Sachen übernommen, bevor das
//    Spiel sie liest, danach verschwindet der # wieder aus der Adresse.
// Test: ?moved=1 an eine beliebige Adresse hängen zeigt das Popup.
// ==========================================================================
(function () {
  var OLD_HOSTS = ['steezersdev.vercel.app'];
  var NEW_URL = 'https://steezers.app/';
  var NEW_HOST = 'steezers.app';
  var PREFIX = 'steezers.';
  var SKIP = { 'steezers.party.v1': 1 };          // laufende Party-Session nicht mitnehmen
  var DONE = 'steezers.migrated.v1';

  var ls = null;
  try { ls = window.localStorage; } catch (e) { /* kein Speicher */ }

  // ---- neue Adresse: mitgebrachte Sachen übernehmen ----------------------
  var m = /[#&]move=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (m && ls) {
    try {
      var b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var json = decodeURIComponent(escape(atob(b64)));
      var data = JSON.parse(json);
      // Beim ersten Umzug alles übernehmen, danach nur noch Fehlendes
      // (sonst würde altes Zeug neuere Fortschritte hier überschreiben)
      var first = !ls.getItem(DONE);
      for (var k in data) {
        if (!Object.prototype.hasOwnProperty.call(data, k) || k.indexOf(PREFIX) !== 0 || SKIP[k] || k === DONE) continue;
        if (first || ls.getItem(k) == null) ls.setItem(k, String(data[k]));
      }
      ls.setItem(DONE, '1');
    } catch (e) { /* kaputter Link: einfach normal starten */ }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* egal */ }
  }

  // ---- alte Adresse: Popup -----------------------------------------------
  var force = /[?&]moved=1\b/.test(location.search);
  if (OLD_HOSTS.indexOf(location.hostname) < 0 && !force) return;
  if (location.hostname === NEW_HOST) return;

  function moveUrl() {
    var data = {};
    if (ls) {
      for (var i = 0; i < ls.length; i++) {
        var k = ls.key(i);
        if (k && k.indexOf(PREFIX) === 0 && !SKIP[k] && k !== DONE) data[k] = ls.getItem(k);
      }
    }
    var json = JSON.stringify(data);
    if (json === '{}') return NEW_URL;
    var b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return NEW_URL + '#move=' + b64;
  }

  function show() {
    var box = document.createElement('div');
    box.className = 'moved';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'moved-title');
    box.innerHTML =
      '<div class="moved__card">' +
        '<span class="moved__tag mono">New address</span>' +
        '<h2 class="moved__title" id="moved-title">Steezers moved</h2>' +
        '<p class="moved__text">The game now lives at <b>steezers.app</b>. Your outfit, settings and stats come with you. If you have an account, just sign in again over there.</p>' +
        '<a class="moved__go" href="' + NEW_URL + '">Go to steezers.app<span aria-hidden="true">→</span></a>' +
        '<button class="moved__stay mono" type="button">Stay here for now</button>' +
      '</div>';
    var go = box.querySelector('.moved__go');
    // Link erst beim Klick bauen: dann ist der neueste Stand dabei
    go.addEventListener('click', function (e) { e.preventDefault(); location.href = moveUrl(); });
    box.querySelector('.moved__stay').addEventListener('click', function () { box.remove(); });
    // Tasten (Enter/Leertaste/Esc) nicht ans Spiel durchreichen, solange das Popup offen ist
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') box.remove();
      e.stopPropagation();
    });
    document.body.appendChild(box);
    setTimeout(function () { go.focus(); }, 50);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
