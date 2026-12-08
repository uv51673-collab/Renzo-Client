'use strict';
// The launcher opens only a short list of outside links (the community Discord), always in the user's own browser.
const HOSTS = new Set(['discord.gg', 'discord.com']);

function isAllowedLink(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  if (!HOSTS.has(u.hostname)) return false;
  return u.hostname === 'discord.gg' ? u.pathname.length > 1 : u.pathname.startsWith('/invite/') && u.pathname.length > 8;
}

module.exports = { isAllowedLink };
