// Server Manager page. Loaded before app.js; uses its helpers (h, icon, toast, render) and instDialog from instances.js.
'use strict';

const sv = { list: null, error: null, status: {}, busy: false };
const svAddr = (s) => (s.explicitPort ? `${s.host}:${s.port}` : s.host);

async function svLoad() {
  const r = await window.frost.servers.list();
  if (r.ok) { sv.list = r.servers; sv.error = null; } else sv.error = r.error;
  render();
}

function svApply(r, okMsg) {
  if (!r.ok) { toast(r.error); return false; }
  sv.list = r.servers;
  if (okMsg && !r.cancelled) toast(okMsg);
  render();
  return true;
}

// Only runs when a button is pressed; never on a timer.
async function svCheck(s) {
  sv.status[s.id] = { state: 'checking' }; render();
  const r = await window.frost.servers.ping({ id: s.id });
  sv.status[s.id] = r.ok ? { state: r.status.online ? 'online' : 'offline', ...r.status } : { state: 'offline', error: r.error };
  render();
}

async function svCheckAll() {
  if (sv.busy || !sv.list) return;
  sv.busy = true; render();
  for (const s of sv.list) await svCheck(s);          // one after another, never all at once
  sv.busy = false; render();
}

function svDialog(existing) {
  const dlg = instDialog(existing ? 'Edit server' : 'Add a server');
  const name = h('input', { class: 'input wide', type: 'text', maxlength: '40', value: existing ? existing.name : '', placeholder: 'My server', 'aria-label': 'Server name' });
  const addr = h('input', { class: 'input wide', type: 'text', maxlength: '260', value: existing ? svAddr(existing) : '', placeholder: 'play.example.com or play.example.com:25565', 'aria-label': 'Server address', autocomplete: 'off', spellcheck: 'false' });
  const hint = h('div', { class: 'hint' }, 'The port is optional (25565 is normal).');
  dlg.body.append(h('label', { class: 'field' }, 'Name', name), h('label', { class: 'field' }, 'Address', addr), hint);
  const save = h('button', { class: 'btn primary', onclick: async () => {
    const payload = { name: name.value, address: addr.value };
    const r = existing ? await window.frost.servers.update({ id: existing.id, ...payload }) : await window.frost.servers.add(payload);
    if (!r.ok) { hint.className = 'hint bad'; hint.textContent = r.error; return; }
    dlg.close(); svApply(r, existing ? 'Server saved.' : 'Server added.');
  } }, existing ? 'Save' : 'Add');
  dlg.setButtons(h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'), save);
  name.focus();
}

function svStatus(s) {
  const st = sv.status[s.id];
  if (!st) return h('span', { class: 'tag' }, 'Not checked');
  if (st.state === 'checking') return h('span', { class: 'tag' }, 'Checking...');
  if (st.state === 'online') return h('span', { class: 'tag ok' }, 'Online');
  return h('span', { class: 'tag bad' }, 'Offline');
}

function svCard(s) {
  const st = sv.status[s.id] || {};
  const online = st.state === 'online';
  return h('article', { class: 'mr-card sv-card' },
    h('div', { class: 'inst-head' },
      h('button', { class: `star${s.favorite ? ' on' : ''}`, 'aria-label': s.favorite ? 'Remove from favorites' : 'Add to favorites', 'aria-pressed': String(s.favorite),
        onclick: async () => svApply(await window.frost.servers.update({ id: s.id, favorite: !s.favorite })) }, s.favorite ? '★' : '☆'),
      h('b', {}, s.name), svStatus(s)),
    h('small', { class: 'muted' }, svAddr(s)),
    online ? h('div', {}, h('div', { class: 'sv-motd' }, st.motd || '(no description)'),
      h('small', { class: 'muted' }, [st.players && st.players.online != null ? `${st.players.online}${st.players.max != null ? ` / ${st.players.max}` : ''} players` : null, st.latencyMs ? `${st.latencyMs} ms` : null, st.version].filter(Boolean).join(' · ')))
      : st.state === 'offline' ? h('small', { class: 'sv-error' }, st.error || 'No answer.') : null,
    st.checkedAt ? h('small', { class: 'muted' }, `Checked ${new Date(st.checkedAt).toLocaleTimeString()}`) : null,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', disabled: st.state === 'checking', onclick: () => svCheck(s) }, 'Check status'),
      h('button', { class: 'btn', onclick: () => svDialog(s) }, 'Edit'),
      h('button', { class: 'btn danger', onclick: async () => svApply(await window.frost.servers.remove({ id: s.id }), 'Server removed.') }, 'Remove')));
}

function serversPage() {
  if (!sv.list && !sv.error) setTimeout(svLoad, 0);
  const head = [h('h1', {}, 'Server Manager'), h('p', { class: 'sub' }, 'Save servers and check if they are online. A check happens only when you press a button.')];
  const note = h('div', { class: 'note' }, 'Renzo Client has no Microsoft sign-in yet, so you play with an offline profile. Most public servers check accounts and will refuse it. LAN worlds and servers that allow offline players work.');
  if (sv.error) return h('div', {}, ...head, h('div', { class: 'note error' }, `Could not read your server list: ${sv.error}`, h('div', {}, h('button', { class: 'btn', onclick: () => { sv.error = null; svLoad(); } }, 'Try again'))));
  if (!sv.list) return h('div', {}, ...head, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
  return h('div', {}, ...head, note,
    h('div', { class: 'toolbar' }, h('button', { class: 'btn primary', onclick: () => svDialog(null) }, 'Add server'),
      h('button', { class: 'btn', disabled: sv.busy || !sv.list.length, onclick: svCheckAll }, sv.busy ? 'Checking...' : 'Check all')),
    sv.list.length ? h('div', { class: 'mr-grid' }, ...sv.list.map(svCard))
      : h('div', { class: 'empty' }, h('span', { class: 'empty-ico' }, icon('servers')), h('b', {}, 'No servers yet'), h('p', {}, 'Add a server by its address, for example play.example.com.'), h('button', { class: 'btn primary', onclick: () => svDialog(null) }, 'Add server')));
}
