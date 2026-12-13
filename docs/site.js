/* Renzo Client website: theme, menu, scroll reveal, preview tabs, real release info from GitHub. */
(function () {
  var d = document, r = d.documentElement, $ = function (i) { return d.getElementById(i); };
  r.classList.add('js');
  /* theme */
  var K = 'renzo-theme', t = null;
  try { t = localStorage.getItem(K); } catch (e) {}
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  function setTheme(v) { r.setAttribute('data-theme', v); var b = $('themeBtn'); if (b) { b.textContent = v === 'dark' ? '☀' : '☾'; b.setAttribute('aria-label', v === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); } try { localStorage.setItem(K, v); } catch (e) {} }
  setTheme(t);
  $('themeBtn').onclick = function () { setTheme(r.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); };
  /* menu */
  var m = $('menu'), mb = $('menuBtn');
  mb.onclick = function () { mb.setAttribute('aria-expanded', m.classList.toggle('open')); };
  m.addEventListener('click', function () { m.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape') { m.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); } });
  /* scroll reveal */
  var els = d.querySelectorAll('.rv');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { threshold: .12 });
    els.forEach(function (e) { io.observe(e); });
  } else els.forEach(function (e) { e.classList.add('in'); });
  /* preview tabs */
  var tabs = d.querySelectorAll('.tab');
  tabs.forEach(function (tb) {
    tb.onclick = function () {
      tabs.forEach(function (x) { x.setAttribute('aria-selected', x === tb ? 'true' : 'false'); var p = $(x.getAttribute('aria-controls')); if (p) p.hidden = x !== tb; });
    };
  });
  /* downloads: real files from the latest GitHub release */
  var REPO = 'uv51673-collab/renzo-client', base = 'https://github.com/' + REPO + '/releases/latest/download/';
  var ua = navigator.userAgent || '', win = /Windows/i.test(ua), lin = /Linux|X11/i.test(ua) && !/Android/i.test(ua);
  var main = $('mainBtn'), nav = $('navBtn');
  if (win) { main.textContent = 'Download for Windows'; main.href = base + 'RenzoClient-Setup.exe'; $('winTag').hidden = false; $('winCard').classList.add('rec'); }
  else if (lin) { main.textContent = 'Download for Linux'; main.href = base + 'RenzoClient.AppImage'; $('linTag').hidden = false; $('linCard').classList.add('rec'); }
  else { $('meta').textContent = 'Renzo Client is for Windows and Linux computers.'; }
  if (nav) nav.href = main.getAttribute('href');
  function sha(x) { return x && /^sha256:[0-9a-f]{64}$/.test(x) ? 'SHA-256: ' + x.slice(7) : ''; }
  try {
    fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (x) { return x.ok ? x.json() : null; })
      .then(function (rel) {
        if (!rel || !rel.tag_name) return;
        var v = String(rel.tag_name).replace(/^v/, '');
        $('ver').textContent = 'Version ' + v + ' · ' + new Date(rel.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        if (win || lin) $('meta').textContent = 'Version ' + v + ' · Free · No account needed';
        (rel.assets || []).forEach(function (a) {
          if (a.name === 'RenzoClient-Setup.exe') $('winHash').textContent = sha(a.digest);
          if (a.name === 'RenzoClient.AppImage') $('linHash').textContent = sha(a.digest);
        });
      }).catch(function () {});
  } catch (e) {}
})();
