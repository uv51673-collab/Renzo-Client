'use strict';
// Launch animation: a full-window overlay shown from "Play" until the game is really running (or failed).
// It shows no fake percentages: the ring only says "working", the text follows the real game status.
(function () {
  function create(deps) {
    const doc = deps.document;
    const st = deps.setTimeout, ct = deps.clearTimeout;
    const FADE = 260, DONE_HOLD = 1100, MAX = 300000;
    let el = null, textEl = null, subEl = null, phase = 'idle', timers = [];

    const later = (fn, ms) => { const t = st(fn, ms); timers.push(t); return t; };
    const clear = () => { timers.forEach((t) => ct(t)); timers = []; };

    function build() {
      if (el) return;
      const mk = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
      el = mk('div', 'fl'); el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      const snow = mk('div', 'fl-snow'); for (let i = 0; i < 14; i++) snow.append(mk('i'));
      const box = mk('div', 'fl-box');
      const logo = mk('div', 'fl-logo'); const ring = mk('div', 'fl-ring'); const img = mk('img'); img.setAttribute('src', '../assets/renzo/logo-128.png'); img.setAttribute('alt', '');
      logo.append(ring, img);
      textEl = mk('div', 'fl-text', ''); subEl = mk('div', 'fl-sub', '');
      const hide = mk('button', 'fl-hide', 'Hide'); hide.setAttribute('type', 'button'); hide.addEventListener('click', () => api.hide());
      box.append(logo, textEl, subEl, hide);
      el.append(snow, box);
      doc.body.append(el);
    }

    function set(text, sub) { if (textEl) textEl.textContent = text; if (subEl) subEl.textContent = sub || ''; }

    const api = {
      get phase() { return phase; },
      show(id) {
        clear(); build();
        phase = 'launching';
        set('Preparing Minecraft', id ? `Version ${String(id).slice(0, 40)}` : '');
        el.classList.remove('out'); el.classList.add('on');
        later(() => api.hide(), MAX);            // never stuck on screen
      },
      status(s) {
        if (phase === 'idle' || !s) return;
        if (s.state === 'starting') { phase = 'starting'; set('Starting the game', 'The window can take a moment to appear'); }
        else if (s.state === 'preparing') { phase = 'preparing'; set('Getting Java ready', String(s.message || '').slice(0, 80)); }
        else if (s.state === 'running') {
          phase = 'running'; set('Minecraft is running', 'Have fun!');
          clear(); later(() => api.hide(), DONE_HOLD);
        } else if (s.state === 'failed' || s.state === 'crashed' || s.state === 'exited') api.hide();   // the normal message panel shows what happened
      },
      hide() {
        if (phase === 'idle' || !el) return;
        clear(); phase = 'idle';
        el.classList.add('out');
        later(() => { if (phase === 'idle' && el) el.classList.remove('on'); }, FADE);
      },
    };
    return api;
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined' && window.frost) {
    const a = create({ document, setTimeout: window.setTimeout ? window.setTimeout.bind(window) : setTimeout, clearTimeout: window.clearTimeout ? window.clearTimeout.bind(window) : clearTimeout });
    window.FrostLaunchAnim = { show: (id) => a.show(id), hide: () => a.hide() };
    try { if (window.frost.game && window.frost.game.onStatus) window.frost.game.onStatus((s) => a.status(s)); } catch { /* the animation is optional */ }
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') a.hide(); });
  }
  if (typeof module !== 'undefined') module.exports = { create };
})();
