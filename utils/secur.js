// Les protections de +secur sont passées du bot Gestion au bot Shield. Ici, ce que les deux doivent savoir l’un de l’autre,
// toujours limité aux bots présents sur le serveur en question :
// - ours : ce compte est-il un bot du manager ? (jamais puni par Shield) ;
// - gestion : les anciens réglages de Gestion, que Shield reprend une seule fois (rien n’est effacé dans Gestion) ;
// - noderank : les rôles que Gestion garde lors d’un derank ;
// - shieldOn : y a-t-il un Shield sur ce serveur ?
const path = require('path');
const { data } = require('./db');
const memory = require('./memory');
const permbots = require('./permbots');

const here = (gid, product) => permbots.live().filter(b => product.test(b.sub.product || '') && b.client.isReady?.() && b.client.guilds.cache.has(gid));
const gestions = gid => here(gid, /^Gestion( publique)?$/);
const own = (b, file) => require(path.join(b.dir, 'src', file));

function ours(id) {
  const v = String(id);
  return memory.ids().includes(v) || permbots.live().some(b => b.client.user?.id === v) || (data.subs || []).some(s => s.appId === v);
}

// null : aucun Gestion ici n’avait réglé quelque chose.
function gestion(gid) {
  const out = { flags: {}, antilink: 'off', antiscam: true, punition: 'derank', locked: false, minAge: 0, trusted: [] };
  const staff = [];
  let found = false;
  for (const b of gestions(gid)) {
    try {
      const store = own(b, 'store.js'), raid = store.peek(gid, 'raid') || {}, am = store.peek(gid, 'automod') || {};
      const on = Object.keys(raid.flags || {}).filter(k => raid.flags[k]);
      for (const k of on) out.flags[k] = true;
      if (am.antilink) out.antilink = 'all';
      else if (am.antiinvite && out.antilink === 'off') out.antilink = 'invite';
      if (am.antiscam === false) out.antiscam = false;
      if (raid.punition && raid.punition !== 'derank') out.punition = raid.punition;
      if (raid.locked) out.locked = true;
      out.minAge = Math.max(out.minAge, Number(raid.minAge) || 0);
      out.trusted.push(...(raid.whitelist || []));
      found ||= Boolean(on.length || am.antilink || am.antiinvite || am.antiscam === false || out.punition !== 'derank' || raid.locked || raid.minAge || raid.whitelist?.length);
      staff.push(b.sub.ownerId, ...own(b, 'owners.js').list(), ...own(b, 'buyers.js').list().map(x => x.id));
    } catch (e) { console.error('[secur] réglages de Gestion :', e.message); }
  }
  if (!found) return null;
  // Les owners et acheteurs de Gestion n’étaient jamais punis : ils le restent.
  out.trusted = [...new Set([...out.trusted, ...staff].filter(Boolean).map(String))];
  return out;
}

function noderank(gid) {
  return gestions(gid).flatMap(b => {
    try { return own(b, 'store.js').peek(gid, 'salonsroles')?.noderank || []; } catch { return []; }
  });
}

const shieldOn = gid => here(gid, /^Shield$/).length > 0;

globalThis.__glowSecur = { ours, gestion, noderank, shieldOn };
module.exports = globalThis.__glowSecur;
