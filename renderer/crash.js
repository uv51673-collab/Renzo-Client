// Crash Analyzer page. Loaded before app.js; uses its helpers (h, toast, render).
'use strict';

const cz = { list: null, error: null, selected: null, report: null, summary: '', busy: false };
const czDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };

async function czLoad() {
  const r = await window.frost.crash.list();
  if (r.ok) { cz.list = r.items; cz.error = null; } else cz.error = r.error;
  render();
  if (r.ok && r.items.length && !cz.selected) czOpen(r.items[0].id);
}

async function czOpen(id) {
  cz.selected = id; cz.busy = true; cz.report = null; render();
  const r = await window.frost.crash.analyze(id);
  cz.busy = false;
  if (r.ok) { cz.report = r.report; cz.summary = r.summary; } else { cz.report = { error: r.error }; }
  render();
}

async function czCopy() {
  try { await navigator.clipboard.writeText(cz.summary); toast('Summary copied. Secrets and your home folder are already hidden.'); } catch { toast('Could not copy. Use Export report instead.'); }
}

async function czExport() {
  const r = await window.frost.crash.export(cz.selected);
  toast(r.ok ? `Report saved: ${r.file}` : `Could not export: ${r.error}`);
}

function czFinding(f) {
  const status = { confirmed: ['Confirmed in the log', 'ok'], possible: ['Possible cause', 'warn'], unknown: ['Not recognised', ''] }[f.status];
  return h('article', { class: `cz-finding ${f.status}` },
    h('div', { class: 'cz-head' }, h('b', {}, f.problem), h('span', { class: `tag ${status[1]}` }, status[0]), h('span', { class: 'tag' }, `${f.confidence} confidence`)),
    f.evidence ? h('pre', { class: 'game-log cz-evidence' }, f.evidence) : null,
    h('p', { class: 'cz-next' }, h('b', {}, 'What to try: '), f.next));
}

function crashPage() {
  if (!cz.list && !cz.error) setTimeout(czLoad, 0);
  const head = [h('h1', {}, 'Crash Analyzer'), h('p', { class: 'sub' }, 'Reads your game logs and crash reports and explains known problems. Everything stays on this PC.')];
  if (cz.error) return h('div', {}, ...head, h('div', { class: 'note error' }, `Could not read logs: ${cz.error}`, h('div', {}, h('button', { class: 'btn', onclick: () => { cz.error = null; czLoad(); } }, 'Try again'))));
  if (!cz.list) return h('div', {}, ...head, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
  if (!cz.list.length) {
    return h('div', {}, ...head, h('div', { class: 'empty' }, h('span', { class: 'empty-ico' }, icon('crash')), h('b', {}, 'No logs yet'),
      h('p', {}, 'Play Minecraft once. If it crashes or closes with an error, its log and crash report show up here, with an explanation.'),
      h('button', { class: 'btn', onclick: () => window.frost.crash.openLogs() }, 'Open log folder')));
  }
  const list = h('div', { class: 'panel cz-list' }, h('h2', {}, 'Logs'), ...cz.list.map((it) => h('button', { class: 'prof-row', 'aria-pressed': String(it.id === cz.selected), onclick: () => czOpen(it.id) },
    h('span', {}, h('b', {}, it.label), h('small', { class: 'muted cz-sub' }, `${it.instance ? it.instance.replace('-', ' ') : 'Renzo Client'} · ${it.name}`)), h('small', {}, czDay(it.mtime)))));
  let detail;
  if (cz.busy || !cz.report) detail = h('div', { class: 'panel' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
  else if (cz.report.error) detail = h('div', { class: 'note error' }, cz.report.error);
  else {
    const r = cz.report;
    detail = h('div', { class: 'cz-detail' },
      h('div', { class: 'toolbar' }, h('button', { class: 'btn primary', onclick: czCopy }, 'Copy summary'), h('button', { class: 'btn', onclick: czExport }, 'Export report'), h('button', { class: 'btn', onclick: () => window.frost.crash.openLogs() }, 'Open log folder'), h('button', { class: 'btn', onclick: () => czOpen(cz.selected) }, 'Analyze again')),
      h('h2', {}, 'What the analyzer found'), ...r.findings.map(czFinding),
      h('h2', {}, `The end of the log${r.truncated ? ' (a long log was cut to its last part)' : ''}`),
      h('pre', { class: 'game-log cz-log' }, r.text || '(empty)'));
  }
  return h('div', {}, ...head, h('div', { class: 'cz-grid' }, list, detail));
}
