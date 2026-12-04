'use strict';
// Called by the main process (splash.js) to update the text and the bar, and to fade out.
let swapTimer = null;
window.__setSplash = function (text, percent) {
  const st = document.getElementById('st');
  const bar = document.getElementById('bar');
  const next = String(text).slice(0, 60);
  if (st && st.textContent !== next) {
    st.classList.add('swap');                       // quick cross-fade between messages
    clearTimeout(swapTimer);
    swapTimer = setTimeout(() => { st.textContent = next; st.classList.remove('swap'); }, 140);
  }
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  if (bar) bar.style.width = `${p}%`;
};
window.__fadeOutSplash = function () { document.body.classList.add('out'); };
