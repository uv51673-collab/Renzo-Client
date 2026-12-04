// Small update pill (bottom-right). Shows only when there is something to say.
// Click the version label in the left bar to check for updates yourself.
(function () {
  'use strict';
  var api = window.frostUpdate;
  if (!api) return;
  var pill = document.createElement('div');
  pill.id = 'upd'; pill.className = 'upd'; pill.hidden = true;
  pill.setAttribute('role', 'status'); pill.setAttribute('aria-live', 'polite');
  document.body.appendChild(pill);
  var hideTimer = null, dismissedFor = '';

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(label, fn, cls) { var b = el('button', 'upd-btn ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; }

  function render(s) {
    clearTimeout(hideTimer);
    pill.replaceChildren();
    var key = s.status + '|' + (s.version || '');
    var row = el('div', 'upd-row');
    var show = true;
    if (s.status === 'available') {
      if (dismissedFor === key) show = false;
      row.append(el('span', 'upd-text', 'Update ' + s.version + ' is available'));
      row.append(btn(s.mode === 'auto' ? 'Update now' : 'Open download page', function () { api.download().then(note); }));
      row.append(btn('✕', function () { dismissedFor = key; pill.hidden = true; }, 'upd-x'));
    } else if (s.status === 'downloading') {
      row.append(el('span', 'upd-text', 'Downloading update… ' + s.progress + '%'));
      var bar = el('div', 'upd-bar'), fill = el('div', 'upd-fill'); fill.style.width = s.progress + '%'; bar.append(fill);
      pill.append(row, bar); pill.hidden = false; return;
    } else if (s.status === 'ready') {
      row.append(el('span', 'upd-text', 'Update ' + s.version + ' is ready'));
      row.append(btn('Restart and update', function () { api.install().then(note); }));
    } else if (s.manual && s.status === 'checking') {
      row.append(el('span', 'upd-text', 'Checking for updates…'));
    } else if (s.manual && s.status === 'uptodate') {
      row.append(el('span', 'upd-text', 'You are up to date (v' + s.current + ')'));
      hideTimer = setTimeout(function () { pill.hidden = true; }, 4000);
    } else if (s.manual && (s.status === 'error' || s.status === 'unavailable')) {
      row.append(el('span', 'upd-text upd-err', s.message || 'Update check failed.'));
      row.append(btn('✕', function () { pill.hidden = true; }, 'upd-x'));
    } else { show = false; }
    pill.append(row);
    pill.hidden = !show;
  }
  function note(r) {
    if (r && r.ok === false && r.message) {
      pill.replaceChildren(); var row = el('div', 'upd-row');
      row.append(el('span', 'upd-text upd-err', r.message), btn('✕', function () { pill.hidden = true; }, 'upd-x'));
      pill.append(row); pill.hidden = false;
    }
  }

  api.onState(render);
  api.get().then(render).catch(function () {});

  // Click the version label (bottom of the left bar) to check now.
  document.addEventListener('click', function (e) {
    var t = e.target; if (t && t.closest && t.closest('.ver')) { dismissedFor = ''; api.check().then(render).catch(function () {}); }
  });
  var nav = document.getElementById('nav');
  if (nav) {
    var tag = function () { var v = nav.querySelector('.ver'); if (v && v.title !== 'Click to check for updates') v.title = 'Click to check for updates'; };
    new MutationObserver(tag).observe(nav, { childList: true }); tag();
  }
})();
