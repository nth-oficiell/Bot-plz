'use strict';

// Page « Manager » (owners) : config.js du manager, codes promo et redémarrage, avec le même schéma que les réglages des bots.
// Le code, lui, se met toujours à jour avec /sync. Le token du manager ne se voit pas et ne se change pas ici.
const fs = require('fs');
const path = require('path');
const { data, save, flush } = require('./db');
const { cleanValues, publicSections, BLOCKED } = require('./botsettings');
const { RESTART_CODE } = require('./supervisor');
const maj = require('./maj');

const FILE = path.join(__dirname, '..', 'config.js');
const BACKUP = path.join(__dirname, '..', 'data', 'config-avant.js');
const fail = (status, message) => Object.assign(new Error(message), { status });

function read() {
  delete require.cache[require.resolve(FILE)];
  return require(FILE);
}
const at = (o, key) => key.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
function put(o, key, value) {
  const keys = key.split('.');
  const last = keys.pop();
  for (const k of keys) o = o[k] = o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? { ...o[k] } : {};
  o[last] = value;
}

const EMOJIS = { title: 'Titre', crown: 'Couronne', gear: 'Réglages', back: 'Retour', invite: 'Inviter', on: 'En ligne', off: 'Arrêté', start: 'Démarrer', restart: 'Redémarrer', stop: 'Arrêter', link: 'Lien', cart: 'Panier', renew: 'Renouveler', update: 'Mise à jour', status: 'Statut', token: 'Token', add: 'Ajouter', trash: 'Supprimer', minus: 'Enlever', error: 'Erreur', success: 'Réussi' };

function guildOf(client, cfg) {
  const all = client?.guilds?.cache;
  return (cfg.guildId && all?.get(String(cfg.guildId))) || (all?.size === 1 ? all.first() : null) || null;
}
const CH = { text: [0, 5], forum: [15] };

// Salon ou rôle : une liste si on connaît le serveur, sinon l'identifiant à écrire. Une valeur introuvable se garde et se voit.
function place(guild, key, label, value, kind, hint) {
  const f = { key, label, value: value ? String(value) : '', hint };
  if (!guild) return { ...f, type: 'id', maxLength: 22, hint: hint || 'Identifiant Discord' };
  const list = kind === 'role'
    ? [...guild.roles.cache.values()].filter(r => r.id !== guild.id).sort((a, b) => b.position - a.position).map(r => ({ value: r.id, label: `@${r.name}` }))
    : [...guild.channels.cache.values()].filter(c => CH[kind].includes(c.type)).sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0)).map(c => ({ value: c.id, label: `#${c.name}` }));
  if (f.value && !list.some(o => o.value === f.value)) list.unshift({ value: f.value, label: `Introuvable (${f.value})` });
  return { ...f, type: 'select', options: [{ value: '', label: 'Aucun' }, ...list] };
}

function sections(client) {
  const cfg = read();
  const guild = guildOf(client, cfg);
  const text = (key, label, extra) => ({ key, label, type: 'text', maxLength: 200, value: at(cfg, key) ?? '', ...extra });
  const link = (key, label, extra) => text(key, label, { type: 'url', maxLength: 300, ...extra });
  const durations = (cfg.durations || []).map(d => ({ _id: String(d.months), months: Number(d.months), label: d.label }));
  const products = Object.keys(cfg.prices || {}).filter(p => !BLOCKED.has(p));
  const coupons = Object.values(data.coupons || {}).map(c => ({
    _id: c.code, code: c.code, type: c.type === 'percent' ? 'percent' : 'fixed', value: Number(c.value) || 0, maxUses: c.maxUses || 0,
    until: c.expiresAt ? new Date(c.expiresAt).toISOString().slice(0, 10) : '', active: c.active !== false,
  }));
  return [
    { id: 'prix', group: 'Boutique', title: 'Prix', desc: 'En euros. À 0, la durée ne s’affiche plus sur le site. Appliqué tout de suite.',
      fields: products.flatMap(p => durations.map(d => ({ key: `prices.${p}.${d.months}`, row: p, label: d.label, type: 'number', decimals: true, min: 0, max: 10000, value: Number(cfg.prices[p]?.[d.months]) || 0 }))) },
    { id: 'promo', group: 'Boutique', title: 'Codes promo', desc: 'Les mêmes que /coupon. Retirer un code le supprime.',
      fields: [{ key: 'coupons', label: 'Codes promo', type: 'list', itemLabel: 'Code', addLabel: 'Ajouter un code', maxItems: 200, value: coupons, fields: [
        { key: 'code', label: 'Code', type: 'text', maxLength: 32, required: true, noSpace: true },
        { key: 'type', label: 'Réduction', type: 'select', value: 'percent', options: [{ value: 'percent', label: 'En %' }, { value: 'fixed', label: 'En euros' }] },
        { key: 'value', label: 'Valeur', type: 'number', decimals: true, min: 0.01, max: 10000, value: 10 },
        { key: 'maxUses', label: 'Utilisations (0 = sans limite)', type: 'number', min: 0, max: 100000, value: 0 },
        { key: 'until', label: 'Dernier jour (vide = jamais)', type: 'text', maxLength: 10, placeholder: '2027-01-31' },
        { key: 'active', label: 'Activé', type: 'bool', value: true },
      ] }] },
    { id: 'durees', group: 'Boutique', title: 'Durées et paiement', desc: 'Les durées proposées et les moyens de paiement du panier.',
      fields: [
        { key: 'durations', label: 'Durées', type: 'list', itemLabel: 'Durée', addLabel: 'Ajouter une durée', maxItems: 10, compact: true, value: durations, fields: [
          { key: 'months', label: 'Mois', type: 'number', min: 1, max: 60, value: 1 }, { key: 'label', label: 'Nom', type: 'text', maxLength: 40, required: true }] },
        { key: 'paymentMethods', label: 'Moyens de paiement', type: 'list', itemLabel: 'Paiement', addLabel: 'Ajouter un paiement', maxItems: 10, value: (cfg.paymentMethods || []).map(m => ({ _id: m.id, id: m.id, label: m.label, link: m.link || '' })), fields: [
          { key: 'id', label: 'Nom court', type: 'text', maxLength: 30, required: true, noSpace: true, placeholder: 'paypal' }, { key: 'label', label: 'Nom affiché', type: 'text', maxLength: 60, required: true }, { key: 'link', label: 'Lien de paiement', type: 'url', maxLength: 300, placeholder: 'https://paypal.me/…' }] },
        { key: 'maxBotsPerOrder', label: 'Bots maximum par commande', type: 'number', min: 1, max: 25, value: Number(cfg.maxBotsPerOrder) || 3 },
      ] },
    { id: 'faq', group: 'Boutique', title: 'Questions fréquentes', desc: 'Affichées sur le site et avec /faq.',
      fields: [{ key: 'faq', label: 'Questions', type: 'list', itemLabel: 'Question', addLabel: 'Ajouter une question', maxItems: 25, value: (cfg.faq || []).map((f, i) => ({ _id: String(i), q: f.q, a: f.a })), fields: [
        { key: 'q', label: 'Question', type: 'text', maxLength: 200, required: true }, { key: 'a', label: 'Réponse', type: 'textarea', maxLength: 1000, required: true }] }] },
    { id: 'salons', group: 'Discord', title: 'Salons', desc: guild ? `Salons du serveur ${guild.name}.` : 'Écris les identifiants des salons.',
      fields: [
        place(guild, 'channels.avis', 'Avis des clients', at(cfg, 'channels.avis'), 'text'),
        place(guild, 'channels.paiement', 'Preuves de paiement', at(cfg, 'channels.paiement'), 'text', 'Où arrivent les captures à accepter ou refuser'),
        place(guild, 'channels.ticketLogs', 'Logs des tickets', at(cfg, 'channels.ticketLogs'), 'text'),
        place(guild, 'channels.errors', 'Erreurs des bots', at(cfg, 'channels.errors'), 'text'),
        place(guild, 'channels.github', 'Logs GitHub', at(cfg, 'channels.github'), 'text'),
        place(guild, 'channels.updates', 'Annonces des mises à jour', at(cfg, 'channels.updates') ?? maj.CHANNEL, 'text', 'Un message après chaque /sync qui change un bot. Vide = pas d’annonce'),
        place(guild, 'support.forumId', 'Forum de support', at(cfg, 'support.forumId'), 'forum'),
      ] },
    { id: 'roles', group: 'Discord', title: 'Owners et rôles', desc: 'Un owner voit et règle tout, partout. Donne ce droit seulement à des gens sûrs.',
      fields: [
        { key: 'ownerIds', label: 'Owners (identifiants Discord)', type: 'lines', format: 'id', maxItems: 20, maxLength: 22, value: (cfg.ownerIds || []).map(String) },
        place(guild, 'clientRoleId', 'Rôle des clients', cfg.clientRoleId, 'role'),
        place(guild, 'staffRoleId', 'Rôle du staff', cfg.staffRoleId, 'role'),
        place(guild, 'updatesRoleId', 'Rôle mentionné dans les mises à jour', cfg.updatesRoleId ?? maj.ROLE, 'role'),
        place(guild, 'support.helperRoleId', 'Rôle appelé dans le forum de support', at(cfg, 'support.helperRoleId'), 'role'),
        text('guildId', 'Serveur principal', { type: 'id', maxLength: 22, hint: 'Identifiant du serveur où les commandes du manager s’affichent' }),
      ] },
    { id: 'tickets', group: 'Discord', title: 'Tickets et statut',
      fields: [
        { key: 'ticket.maxOpenPerUser', label: 'Tickets ouverts par personne', type: 'number', min: 1, max: 20, value: Number(at(cfg, 'ticket.maxOpenPerUser')) || 1 },
        { key: 'stream.enabled', label: 'Statut « En direct » du manager', type: 'bool', value: at(cfg, 'stream.enabled') !== false },
        link('stream.url', 'Lien Twitch du statut'),
        link('tokenGuideUrl', 'Page « créer un token »'), link('tutorialUrl', 'Lien du tutoriel'),
      ] },
    { id: 'emojis', group: 'Discord', title: 'Émojis', desc: 'Un émoji normal, ou un émoji de serveur comme <:nom:123456789012345678>.',
      fields: [
        { key: 'decor', label: 'Émojis perso partout', type: 'bool', value: cfg.decor !== false, hint: 'Devant les titres, les lignes d’infos, les boutons et les menus de tous les bots. Les textes écrits par les clients ne changent pas.' },
        ...Object.entries(EMOJIS).map(([k, l]) => text(`emojis.${k}`, l, { maxLength: 60, required: true })),
      ] },
    { id: 'site', group: 'Site et technique', title: 'Site',
      fields: [link('webPanel.publicUrl', 'Adresse publique du site', { hint: 'Celle que donne /site. Vide = trouvée toute seule.' }), text('webPanel.bannerInvite', 'Serveur dont la bannière sert de fond', { maxLength: 60, placeholder: 'glowbots' }),
        { key: 'webPanel.files', label: 'Page « Fichiers »', type: 'bool', value: at(cfg, 'webPanel.files') !== false }] },
    { id: 'ia', group: 'Site et technique', title: 'IA', desc: 'Répond quand on mentionne un bot Gestion, et aide +setupall à reconnaître les salons. Elle reçoit ce qu’on écrit au bot, le pseudo et le nom du serveur ; pour +setupall, les noms et descriptions des salons et les noms des rôles. /ia vérifie qu’elle répond.',
      fields: [
        { key: 'ai.on', label: 'IA allumée', type: 'bool', value: at(cfg, 'ai.on') !== false },
        link('ai.url', 'Adresse de l’IA', { placeholder: 'http://ip:3001/v1', hint: 'FreeLLMAPI ou toute API compatible OpenAI. Vide pour une clé Groq (gsk_) ou OpenRouter (sk-or-) : trouvée toute seule.' }),
        { key: 'ai.key', label: 'Clé de l’IA', type: 'secret', maxLength: 300, noSpace: true, value: at(cfg, 'ai.key') || '', hint: 'Laisse vide pour garder l’actuelle.' },
        text('ai.model', 'Modèle', { maxLength: 120, hint: 'Vide = choisi tout seul.' }),
        text('ai.prompt', 'Prompt des bots Gestion', { type: 'textarea', maxLength: 2000, hint: 'Leur caractère et leur ton quand on les mentionne. Vide = celui de départ. Un serveur peut mettre le sien avec +ia.' }),
      ] },
    { id: 'technique', group: 'Site et technique', title: 'Technique',
      fields: [
        { key: 'githubToken', label: 'Token GitHub', type: 'secret', maxLength: 300, noSpace: true, value: cfg.githubToken || '', hint: 'Pour /sync et la page Fichiers. Laisse vide pour garder l’actuel.' },
        { key: 'autoSync', label: 'Mise à jour automatique la nuit', type: 'bool', value: cfg.autoSync === true, hint: 'Entre 5 h et 6 h, heure de Paris : fait /sync tout seul, seulement s’il y a du nouveau.' },
        { key: 'startConcurrency', label: 'Bots démarrés en même temps', type: 'number', min: 1, max: 32, value: Number(cfg.startConcurrency) || 32 },
      ] },
  ].filter(s => s.fields.length);
}

const LIVE = /^(prices\.|coupons$|durations$|paymentMethods$|maxBotsPerOrder$|faq$|autoSync$|webPanel\.|ai\.|channels\.updates$|updatesRoleId$|decor$)/;

function settings(client) { return { scope: 'manager', title: 'Manager', sections: publicSections(sections(client)) }; }

function saveCoupons(list, actor) {
  const next = {};
  for (const c of list) {
    const code = c.code.toUpperCase();
    if (!/^[A-Z0-9_-]{2,32}$/.test(code)) throw fail(400, `Code « ${c.code} » : 2 à 32 lettres, chiffres, - ou _.`);
    if (next[code]) throw fail(400, `Le code ${code} est écrit deux fois.`);
    if (c.type === 'percent' && c.value > 100) throw fail(400, `Code ${code} : 100 % maximum.`);
    let expiresAt = null;
    if (c.until) {
      expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(c.until) ? Date.parse(`${c.until}T23:59:59`) : NaN;
      if (!Number.isFinite(expiresAt)) throw fail(400, `Code ${code} : écris la date comme 2027-01-31.`);
    }
    const old = data.coupons?.[c._id];
    // La date affichée est un jour : sans changement, on garde l'heure exacte d'avant.
    if (old?.expiresAt && new Date(old.expiresAt).toISOString().slice(0, 10) === c.until) expiresAt = old.expiresAt;
    next[code] = { uses: 0, createdBy: actor, createdAt: Date.now(), ...old, code, type: c.type, value: c.value, maxUses: c.maxUses, expiresAt, active: c.active };
  }
  return next;
}

function apply(client, body, actor) {
  const secs = sections(client);
  const values = cleanValues(secs, body?.values, guildOf(client, read()));
  const fields = secs.flatMap(s => s.fields);
  const changed = Object.keys(values).map(k => { const f = fields.find(x => x.key === k); return f.row ? `${f.row} ${f.label}` : f.label; });
  if (!changed.length) return { changed, restart: false };
  if (values.ownerIds && !values.ownerIds.includes(String(actor))) throw fail(400, 'Garde ton propre identifiant dans les owners, sinon tu perds l’accès.');
  if (values.durations) {
    const months = values.durations.map(d => d.months);
    if (!months.length || new Set(months).size !== months.length) throw fail(400, 'Il faut au moins une durée, et chaque nombre de mois une seule fois.');
  }
  if (values.paymentMethods) {
    const ids = values.paymentMethods.map(m => m.id);
    if (!ids.length || new Set(ids).size !== ids.length) throw fail(400, 'Il faut au moins un moyen de paiement, chacun avec un nom court différent.');
  }
  const coupons = values.coupons && saveCoupons(values.coupons, actor);
  const plain = list => list.map(({ _id, ...x }) => x);

  const cfg = { ...read() };
  let touched = false;
  for (const [key, value] of Object.entries(values)) {
    if (key === 'coupons') continue;
    touched = true;
    const price = /^prices\.(.+)\.(\d+)$/.exec(key);
    if (price) cfg.prices = { ...cfg.prices, [price[1]]: { ...cfg.prices[price[1]], [price[2]]: value } };
    else if (key === 'paymentMethods') cfg[key] = values[key].map(({ _id, ...m }) => ({ ...(cfg.paymentMethods || []).find(o => o.id === _id), ...m }));
    else put(cfg, key, Array.isArray(value) && value[0] && typeof value[0] === 'object' ? plain(value) : value);
  }
  if (touched) {
    const before = fs.readFileSync(FILE);
    fs.mkdirSync(path.dirname(BACKUP), { recursive: true });
    fs.writeFileSync(BACKUP, before, { mode: 0o600 });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `// Configuration du Bot Manager. Se règle aussi sur le site, page « Manager ».\nmodule.exports = ${JSON.stringify(cfg, null, 2)};\n`);
    fs.renameSync(tmp, FILE);
    if (values.githubToken) process.env.GITHUB_TOKEN = values.githubToken;
    read();
  }
  if (coupons) { data.coupons = coupons; save(); }
  return { changed, restart: Object.keys(values).some(k => !LIVE.test(k) && k !== 'githubToken') };
}

const canRestart = () => process.env.MANAGER_CHILD === '1';
function restart() {
  if (!canRestart()) throw fail(409, 'Redémarrage impossible d’ici : redémarre le serveur depuis l’hébergeur.');
  setTimeout(() => { flush(); process.exit(RESTART_CODE); }, 250); // le temps que la réponse arrive au site
}

module.exports = { settings, apply, restart, canRestart };
