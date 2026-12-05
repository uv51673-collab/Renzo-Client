'use strict';
const fs = require('fs'), path = require('path');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
class El { constructor(tag) { this.tag = tag; this.children = []; this.cls = new Set(); this.attrs = {}; this.l = {}; this.textContent = ''; this.className = '';
  this.classList = { add: (c) => this.cls.add(c), remove: (c) => this.cls.delete(c), contains: (c) => this.cls.has(c) }; }
  append(...k) { this.children.push(...k); } setAttribute(k, v) { this.attrs[k] = v; } addEventListener(e, f) { this.l[e] = f; } }
const body = new El('body'); const doc = { body, createElement: (t) => new El(t) };
let now = 0; let timers = []; let id = 0;
const fake = { setTimeout: (f, ms) => { timers.push({ id: ++id, at: now + ms, f }); return id; }, clearTimeout: (i) => { timers = timers.filter((x) => x.id !== i); } };
const tick = (ms) => { now += ms; for (;;) { const d = timers.filter((x) => x.at <= now).sort((a, b) => a.at - b.at)[0]; if (!d) break; timers = timers.filter((x) => x !== d); d.f(); } };
const { create } = require('../renderer/launch-anim.js');
const a = create({ document: doc, ...fake });
const overlay = () => body.children[0];
const texts = () => overlay().children[1].children;               // logo, text, sub, hide
a.status({ state: 'running' }); t('status events are ignored while idle (no overlay built)', body.children.length === 0 && a.phase === 'idle');
a.show('1.21.11'); t('show builds one overlay and shows it', body.children.length === 1 && overlay().cls.has('on') && a.phase === 'launching');
t('text follows launch phase and shows the version', texts()[1].textContent === 'Preparing Minecraft' && texts()[2].textContent === 'Version 1.21.11');
t('accessible: role=status, logo has empty alt', overlay().attrs.role === 'status' && texts()[0].children[1].attrs.alt === '');
a.show('1.20.1'); t('show twice reuses the same overlay', body.children.length === 1 && texts()[2].textContent === 'Version 1.20.1');
a.status({ state: 'preparing', message: 'Downloading Java 21: 42%' }); t('preparing status shows the Java download text', a.phase === 'preparing' && texts()[1].textContent === 'Getting Java ready' && texts()[2].textContent === 'Downloading Java 21: 42%');
a.status({ state: 'starting' }); t('starting status updates the text', a.phase === 'starting' && texts()[1].textContent === 'Starting the game');
a.status({ state: 'running' }); t('running status says so and keeps it briefly', a.phase === 'running' && overlay().cls.has('on') && !overlay().cls.has('out'));
tick(1200); t('then fades out', overlay().cls.has('out') && a.phase === 'idle');
tick(300); t('and is removed from the layout after the fade', !overlay().cls.has('on'));
a.show('1.21.11'); a.status({ state: 'failed', message: 'x' }); tick(10); t('failed hides right away (normal error panel takes over)', overlay().cls.has('out') && a.phase === 'idle');
tick(300); a.show('1.21.11'); a.status({ state: 'crashed' }); t('crashed hides right away', a.phase === 'idle');
tick(300); a.show('1.21.11'); a.hide(); t('hide() works (launch error path)', a.phase === 'idle'); tick(300);
a.show('1.21.11'); texts()[3].l.click(); t('Hide button hides it', a.phase === 'idle'); tick(300);
a.show('1.21.11'); tick(301000); t('never stuck: auto-hides after 5 minutes (long enough for a first-time Java download)', a.phase === 'idle' && overlay().cls.has('out')); tick(300);
a.show('x'.repeat(200)); t('long version text is cut', texts()[2].textContent.length < 60); a.hide(); a.hide(); t('hide twice is safe', true);
const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'launch-anim.css'), 'utf8');
t('css respects reduced motion and only loads bundled images', /prefers-reduced-motion/.test(css) && !/url\((?!["']?\.\.\/assets\/)/.test(css) && !/https?:/.test(css));
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
