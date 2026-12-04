'use strict';
// Start-up splash: a small frameless window with the logo and a progress bar, shown while the main window loads.
// It never blocks the launcher: if anything here fails, the main window simply opens without a splash.
const path = require('path');
const fs = require('fs');

const MIN_MS = 700;            // show it at least this long so it does not flicker
const FADE_MS = 240;           // fade-out time before the window is removed
let win = null;
let openedAt = 0;
let pct = 0;
let closing = false;
let held = false;             // while an update is downloading, only the updater may change the text

function open() {
  if (win && !win.isDestroyed()) return;
  try {
    const { BrowserWindow } = require('electron');
    const icon = path.join(__dirname, 'assets', 'icon.png');
    win = new BrowserWindow({
      width: 520, height: 320, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      show: false, center: true, skipTaskbar: true, title: 'Renzo Client', backgroundColor: '#050a12',
      ...(fs.existsSync(icon) ? { icon } : {}),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    const w = win;
    w.once('ready-to-show', () => { if (!w.isDestroyed()) w.show(); });
    w.on('closed', () => { if (win === w) win = null; });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.loadFile(path.join(__dirname, 'renderer', 'splash.html')).catch(() => close());
    openedAt = Date.now(); pct = 0; closing = false;
  } catch { win = null; }
}

// Status text + progress (0-100). The bar only moves forward.
function step(text, percent, force) {
  if (!win || win.isDestroyed() || (held && !force)) return;
  pct = Math.max(pct, Math.min(100, Number(percent) || 0));
  const js = `window.__setSplash && window.__setSplash(${JSON.stringify(String(text).slice(0, 60))}, ${pct})`;
  try { win.webContents.executeJavaScript(js).catch(() => {}); } catch { /* window is going away */ }
}

function hold(b) { held = Boolean(b); }

function close() {
  const w = win; win = null; closing = false; held = false;
  try { if (w && !w.isDestroyed()) w.destroy(); } catch { /* already gone */ }
}

// Fade the splash out, then remove it. Safe to call many times.
function closeSoon() {
  if (!win || win.isDestroyed() || closing) return;
  closing = true;
  const w = win;
  try { w.webContents.executeJavaScript('window.__fadeOutSplash && window.__fadeOutSplash()').catch(() => {}); } catch { /* going away */ }
  setTimeout(() => { if (win === w) close(); }, FADE_MS);
}

// Calls cb (show the main window) after the minimum time, then fades the splash out. cb always runs.
function finish(cb) {
  step('Ready', 100, true);
  const wait = win ? Math.max(0, MIN_MS - (Date.now() - openedAt)) : 0;
  setTimeout(() => { try { cb(); } finally { closeSoon(); } }, wait);
}

module.exports = { open, step, hold, finish, close, closeSoon, _state: () => ({ open: Boolean(win), pct }) };
