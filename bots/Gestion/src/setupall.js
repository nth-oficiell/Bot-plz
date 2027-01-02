// +setupall : règle tout un serveur communautaire. On donne le nom du serveur, on dit si les salons sont déjà faits,
// le bot regarde ce qui existe (serveur.js), montre son plan, puis règle et crée ce qui manque.
// Ce qui est déjà réglé n'est jamais changé. Tout peut être annulé pendant une heure.
const { ActionRowBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType: T, OverwriteType, PermissionFlagsBits: F, RadioGroupOptionBuilder, RoleSelectMenuBuilder, StringSelectMenuBuilder } = require('discord.js');
const { card, V2, modal, short, radio } = require('./ui');
const { row, btn, secret } = require('./panneaux');
const { scan, plain, everyone } = require('./serveur');
const auto = require('./panneauxauto');
const analyse = require('./analyse');
const store = require('./store');
const botconfig = require('./botconfig');

const KEY = 'setupall', UNDO_MS = 3600_000, NONE = { parse: [] };
const conf = gid => store.get(gid, KEY, { name: '', ready: true, off: [], staff: null, useAi: true, ai: null, aiNote: '', fix: {}, undo: null });
const option = f => { try { return require(f); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return null; } }; // absent de la version publique
const LOG_NAMES = {
  modlog: 'logs-mod', messagelog: 'logs-message', joinlog: 'logs-arrivees', voicelog: 'logs-vocal', ticketlog: 'logs-ticket', rolelog: 'logs-roles', channellog: 'logs-salons',
  memberlog: 'logs-membres', invitelog: 'logs-invitations', boostlog: 'logs-boost', embedlog: 'logs-embed', raidlog: 'logs-raid', serverlog: 'logs-serveur', alerteperm: 'alerte-perm',
};
const COUNTERS = ['Membres : (guild.members)', 'En ligne : (guild.online)', 'En vocal : (guild.voice)', 'Boosts : (guild.boost)'];
const PANELS = ['deban', 'absences', 'recrutement', 'roleperso'];
const RULES = [
  '**1.** Reste poli et respecte tout le monde. Les insultes, le harcèlement et les discriminations sont interdits.',
  '**2.** Pas de contenu choquant, violent, sexuel ou illégal.',
  '**3.** Pas de spam, ni de pub sans l’accord du staff, en salon comme en MP.',
  '**4.** Ne partage jamais les informations personnelles de quelqu’un.',
  '**5.** Utilise chaque salon pour ce qu’il est.',
  '**6.** Écoute le staff. Pour un problème, ouvre un ticket.',
  '**7.** Les conditions d’utilisation de Discord s’appliquent aussi ici.',
];
const prefix = () => botconfig.get().prefix || '+';
const link = c => `<#${c.id || c}>`;
const say = parts => ({ components: [card(null, parts)], flags: V2, allowedMentions: NONE });

// ---------- Outils d'une analyse ----------
function context(guild) {
  const c = conf(guild.id), s = scan(guild, { ai: c.ai, fix: c.fix }), x = { guild, gid: guild.id, c, s, ready: c.ready, name: c.name || guild.name, notes: [] };
  const picked = c.staff?.filter(id => guild.roles.cache.has(id));
  if (picked) s.staff = picked;
  x.mods = picked || auto.staffRoles(guild); // les logs montrent des messages supprimés : un simple « Support » ne les voit pas, sauf s'il a été choisi
  x.here = id => (id && guild.channels.cache.get(id)) || null;
  // Salon public : sur un serveur fermé, seulement pour ceux qui ont le rôle.
  x.pub = quiet => auto.overwrites(guild, s.audience ? [s.audience.id, ...s.staff] : s.staff, s.gated, quiet);
  x.priv = roles => auto.overwrites(guild, roles || s.staff, true);
  x.locked = () => {
    const me = guild.members.me, can = me.permissions.has(F.Connect);
    return x.pub(false).map(o => (!can ? o : o.id === guild.id ? { ...o, deny: [...o.deny, F.Connect] } : o.id === me.id ? { ...o, allow: [...o.allow, F.Connect] } : o));
  };
  x.make = async (name, key, { type = T.GuildText, parent, over, topic } = {}) => {
    const full = parent && guild.channels.cache.filter(ch => ch.parentId === parent).size >= 50; // limite de Discord par catégorie
    const ch = await guild.channels.create({ name: type === T.GuildText ? s.named(name, key) : name, type, topic, parent: full ? undefined : parent, permissionOverwrites: over, reason: '+setupall' });
    c.undo.channels.push(ch.id); store.save();
    return ch;
  };
  // Où ranger un nouveau salon public : avec le règlement, les annonces ou la bienvenue.
  x.info = async () => {
    const near = ['rules', 'news', 'welcome', 'tickets', 'leave'].map(k => s.slots[k]?.parentId).find(Boolean) || x.here(x.infoCat)?.id;
    if (near || c.ready) return near;
    return (x.infoCat = (await x.make('Informations', '', { type: T.GuildCategory })).id);
  };
  return x;
}

// ---------- Ce que +setupall sait régler ----------
// look(x) : { ok, text } sans rien changer (ok : déjà réglé). run(x) : règle et renvoie la phrase du résultat.
const base = x => {
  const { slots: s, voice, temp, counters, staffChat } = x.s, plainVoice = voice.filter(v => v.id !== temp?.id && !counters.some(c => c.channel.id === v.id));
  return [
    !s.rules && ['règlement', 'rules', 'info', true], !s.news && ['annonces', 'news', 'info', true],
    !s.general && ['général', 'general', 'chat'], !s.media && ['médias', 'media', 'chat'], !s.commands && ['commandes', 'commands', 'chat'],
    !plainVoice.length && ['Vocal 1', 'v1', 'voice'], !plainVoice.length && ['Vocal 2', 'v2', 'voice'], !staffChat && ['discussion-staff', 'staff', 'staff'],
  ].filter(Boolean);
};
const MODULES = {
  salons: {
    label: 'Salons de base', desc: 'Règlement, annonces, général, médias, vocaux, staff',
    show: x => !x.ready,
    look: x => { const l = base(x); return l.length ? { text: `à créer : ${l.map(([n]) => n).join(', ')}` } : { ok: true, text: 'ils y sont tous' }; },
    async run(x) {
      const cats = {}, { slots } = x.s, made = [];
      const cat = async k => {
        if (k === 'info') return x.info();
        const near = k === 'chat' ? ['general', 'media', 'commands'].map(z => slots[z]?.parentId).find(Boolean) : null;
        if (near) return near;
        const name = { chat: 'Communauté', voice: 'Vocaux', staff: 'Staff' }[k];
        return (cats[k] ??= (await x.make(name, '', { type: T.GuildCategory, over: k === 'staff' ? x.priv() : undefined })).id);
      };
      for (const [name, key, where, quiet] of base(x)) {
        const over = where === 'staff' ? x.priv() : x.pub(quiet);
        if (key === 'news' && x.guild.members.me.permissions.has(F.SendMessages)) for (const id of auto.staffRoles(x.guild, [F.ManageGuild])) { // ceux qui gèrent le serveur écrivent les annonces
          const mine = over.find(o => o.id === id);
          if (mine) mine.allow = [...mine.allow, F.SendMessages]; else over.push({ id, type: OverwriteType.Role, allow: [F.SendMessages] });
        }
        const ch = await x.make(name, key, { type: where === 'voice' ? T.GuildVoice : T.GuildText, parent: await cat(where), over });
        if (where !== 'voice' && where !== 'staff') slots[key] = ch;
        made.push(link(ch));
        if (key === 'rules') { await ch.send(say([`## Règlement de ${x.name}`, RULES.join('\n')])); x.notes.push(`J’ai écrit un règlement simple dans ${link(ch)} : relis-le, et remplace-le si tu as le tien.`); }
      }
      return made.length ? `créés : ${made.join(', ')}` : 'ils y étaient déjà';
    },
  },
  logs: {
    label: 'Logs', desc: 'Un salon privé par type de log',
    look(x) {
      const left = logsLeft(x), found = left.filter(k => logRoom(x, k)).length;
      if (!left.length) return { ok: true, text: 'déjà réglés' };
      return { text: [found && `${found} type(s) à relier à tes salons`, left.length - found && `${left.length - found} salon(s) à créer, visibles du staff seulement`].filter(Boolean).join(', ') };
    },
    async run(x) {
      const logs = require('./logs');
      let used = 0, made = 0, cat = x.s.logCat;
      for (const k of logsLeft(x)) {
        let ch = logRoom(x, k);
        if (ch) used++;
        else {
          cat ??= await x.make('Logs', '', { type: T.GuildCategory, over: x.priv(x.mods) });
          ch = await x.make(LOG_NAMES[k], 'logs', { parent: cat.id, over: x.priv(x.mods) }); made++;
        }
        logs.setChannelId(x.gid, k, ch.id);
      }
      const shown = [...Object.values(x.s.logs), x.s.logAll].filter(c => c && everyone(c, F.ViewChannel));
      if (shown.length) x.notes.push(`Tout le monde voit ${shown.map(link).join(', ')} : je n’y envoie donc pas de logs.`);
      return [used && `${used} type(s) reliés à tes salons`, made && `${made} salon(s) créés`].filter(Boolean).join(', ');
    },
  },
  tickets: {
    label: 'Tickets', desc: 'Panneau, catégorie, choix et accès du staff',
    look(x) {
      const d = store.peek(x.gid, 'tickets'), ch = x.s.slots.tickets, sent = x.here(d?.panel?.sent?.channelId), n = d?.options?.length;
      if (sent && n) return { ok: true, text: `déjà réglés dans ${link(sent)}` };
      const cat = x.here(d?.settings?.defaultCategory) || x.s.ticketCat;
      return { text: `panneau dans ${ch ? link(ch) : 'un nouveau salon'}, ${cat ? `catégorie « ${cat.name} »` : 'nouvelle catégorie « Tickets »'}, ${n ? `tes ${n} choix` : 'choix Support, Partenariat et Signalement'}` };
    },
    async run(x) {
      const K = require('./ticketdata'), d = K.get(x.gid), { s } = x;
      if (!x.here(d.settings.defaultCategory)) { d.settings.defaultCategory = (s.ticketCat || await x.make('Tickets', '', { type: T.GuildCategory, over: x.priv() })).id; K.save(); }
      if (!d.options.length) {
        const ping = s.staff.map(id => x.guild.roles.cache.get(id)).find(r => /support|staff|equipe/.test(plain(r?.name || '')));
        const add = (text, emoji, description, openMessage, ...questions) => d.options.push({ ...K.newOption(), ...(K.SETTINGS.replies && { questions: questions.map(([label, long]) => ({ label, long: Boolean(long), need: true })) }), text, emoji, description: description.slice(0, 100), openMessage, accessRoles: [...s.staff], mentionRoles: ping ? [ping.id] : [] });
        add('Support', '❓', 'Une question, un problème ou besoin d’aide', `Merci d’avoir contacté le support de ${x.name}\nExplique ton problème, le staff te répond dès que possible.`, ['Explique ton problème', true]);
        add('Partenariat', '🤝', 'Proposer un partenariat', `Merci pour ta demande de partenariat avec ${x.name}\nEnvoie le lien de ton serveur, son nombre de membres et ta présentation.`, ['Lien de ton serveur'], ['Nombre de membres'], ['Présente ton serveur', true]);
        add('Signalement', '⚠️', 'Signaler un membre ou un abus', 'Merci pour ton signalement\nIndique le membre concerné, ce qui s’est passé, et ajoute tes preuves si tu en as.', ['Qui veux-tu signaler ?'], ['Que s’est-il passé ?', true]);
        if (K.SETTINGS.replies && !d.settings.replies.length) d.settings.replies = [
          { name: 'Je m’en occupe', text: 'Bonjour (membre), je suis (staff) et je m’occupe de ton ticket.' },
          { name: 'Demander une preuve', text: '(membre), peux-tu envoyer une capture d’écran ou une vidéo de ce qui s’est passé ?' },
          { name: 'Demander un peu de patience', text: 'On regarde ça, (membre). Une réponse arrive dès que possible.' },
        ];
        if (!s.staff.length) x.notes.push(`Je n’ai pas de rôle staff : seuls les administrateurs voient les tickets. Ajoute ton rôle avec \`${prefix()}tickets\`.`);
      }
      const ch = s.slots.tickets ||= await x.make('tickets', 'tickets', { parent: await x.info(), over: x.pub(true) });
      Object.assign(d.panel, { channelId: ch.id, ...(d.panel.mode === 'message' ? { mode: 'auto' } : {}) });
      const sent = await ch.send(require('./tickets').panelPayload(d));
      d.panel.sent = { channelId: ch.id, messageId: sent.id }; x.c.undo.messages.push([ch.id, sent.id]); K.save();
      return `panneau envoyé dans ${link(ch)}, ${d.options.length} choix`;
    },
  },
  arrivee: {
    label: 'Bienvenue et départs', desc: 'Un message à chaque arrivée et à chaque départ',
    look(x) {
      const { join, leave } = doors(x), { welcome, leave: out } = x.s.slots;
      if (join && leave) return { ok: true, text: 'déjà réglés' };
      return { text: [!join && `bienvenue dans ${welcome ? link(welcome) : 'un nouveau salon'}`, !leave && `départs dans ${out ? link(out) : x.ready ? 'le même salon' : 'un nouveau salon'}`].filter(Boolean).join(', ') };
    },
    async run(x) {
      const { join, leave } = doors(x), { slots } = x.s, out = [];
      const room = async () => (slots.welcome ||= await x.make('bienvenue', 'welcome', { parent: await x.info(), over: x.pub(true) }));
      if (!join) {
        const ch = await room(), old = store.peek(x.gid, 'join'), rules = slots.rules ? `\nPense à lire ${link(slots.rules)}.` : '';
        const msg = { type: 'embed', content: '', embed: { description: `Bienvenue (user.mention) sur **${x.name}** !${rules}\nNous sommes maintenant (guild.members) membres.` }, del: 0 };
        store.set(x.gid, 'join', { dmEnabled: false, dm: { type: null, content: '', embed: null, del: 0 }, ...old, enabled: true, channelId: ch.id, msg: old?.msg?.type ? old.msg : msg });
        out.push(`bienvenue dans ${link(ch)}`);
      }
      if (!leave) {
        const ch = slots.leave || (x.ready ? await room() : slots.leave = await x.make('départs', 'leave', { parent: await x.info(), over: x.pub(true) }));
        store.set(x.gid, 'leave', { ...require('./leave').DEFAULTS, ...store.peek(x.gid, 'leave'), enabled: true, channelId: ch.id });
        out.push(`départs dans ${link(ch)}`);
      }
      return out.join(', ');
    },
  },
  compteurs: {
    label: 'Compteurs', desc: 'Membres, en ligne, en vocal, boosts',
    show: () => !!option('./compteur'),
    look(x) {
      if (counted(x).length) return { ok: true, text: 'déjà réglés' };
      return { text: x.s.counters.length ? `je reprends ${x.s.counters.map(c => link(c.channel)).join(', ')}` : 'quatre salons à créer : membres, en ligne, en vocal, boosts' };
    },
    async run(x) {
      const cpt = require('./compteur');
      let list = x.s.counters.slice(0, 10).map(c => ({ channelId: c.channel.id, text: c.text }));
      const mine = !list.length;
      if (mine) {
        const cat = await x.make('Statistiques', '', { type: T.GuildCategory });
        await cat.setPosition?.(0).catch(() => {});
        for (const text of COUNTERS) {
          const last = cpt.format(text, x.guild);
          list.push({ channelId: (await x.make(last, '', { type: T.GuildVoice, parent: cat.id, over: x.locked() })).id, text, last });
        }
      }
      store.set(x.gid, 'compteurs', { list });
      cpt.refresh(x.guild).catch(() => {}); // Discord peut faire attendre un renommage plusieurs minutes
      const stuck = list.filter(c => x.here(c.channelId)?.manageable === false);
      if (stuck.length) x.notes.push(`Je ne peux pas renommer ${stuck.map(c => link(c.channelId)).join(', ')} : donne-moi « Gérer le salon » et « Se connecter » dessus.`);
      return `${mine ? 'créés' : 'repris'} : ${list.map(c => link(c.channelId)).join(', ')}, mis à jour toutes les 7 minutes`;
    },
  },
  vocaux: {
    label: 'Vocaux temporaires', desc: 'Chacun crée son salon vocal en rejoignant',
    look(x) {
      const st = store.peek(x.gid, 'tempvoice'), src = x.here(st?.sourceId);
      return src ? { ok: true, text: `déjà réglés avec ${link(src)}` } : { text: x.s.temp ? `avec ton salon ${link(x.s.temp)}` : 'salon « Créer ton salon » à créer' };
    },
    async run(x) {
      const tv = require('./tempvoice'), st = tv.state(x.gid);
      let src = x.s.temp;
      const cat = src?.parentId || (await x.make('Vocaux temporaires', '', { type: T.GuildCategory, over: x.s.gated ? x.pub() : undefined })).id;
      src ??= await x.make('Créer ton salon', '', { type: T.GuildVoice, parent: cat, over: x.pub() });
      Object.assign(st, { categoryId: cat, sourceId: src.id }); tv.save();
      return `rejoindre ${link(src)} crée un salon`;
    },
  },
  niveaux: {
    label: 'Niveaux', desc: 'Les membres gagnent de l’XP en parlant',
    look(x) {
      const lv = require('./levels').config(x.gid);
      return lv.enabled ? { ok: true, text: 'déjà allumés' } : { text: x.s.slots.levels ? `annonces dans ${link(x.s.slots.levels)}` : x.ready ? 'annonces dans le salon du message' : 'annonces dans un nouveau salon' };
    },
    async run(x) {
      const { slots } = x.s;
      if (!x.ready) slots.levels ||= await x.make('niveaux', 'levels', { parent: slots.general?.parentId || await x.info(), over: x.pub(true) });
      require('./levels').setConfig(x.gid, { enabled: true, ...(slots.levels ? { channelId: slots.levels.id } : {}) });
      return slots.levels ? `allumés, annonces dans ${link(slots.levels)}` : 'allumés, annonces dans le salon du message';
    },
  },
  classements: {
    label: 'Classements en direct', desc: 'Top vocal, top messages et top duos en images',
    look: x => (liveOn(x) ? { ok: true, text: 'déjà en place' } : { text: 'trois salons : top vocal, top messages, top duos' }),
    async run(x) {
      const live = require('./live'), old = live.cfg(x.gid), had = new Set([old.category, ...Object.values(old.channels)].filter(id => x.here(id)));
      const r = await live.create(x.guild).finally(() => {
        const now = live.cfg(x.gid);
        x.c.undo.channels.push(...[now.category, ...Object.values(now.channels)].filter(id => id && !had.has(id))); store.save();
      });
      if (!r.ok) throw new Error(r.error);
      if (x.s.gated) for (const id of r.channels) {
        const o = x.here(id)?.permissionOverwrites;
        await o?.edit(x.gid, { ViewChannel: false });
        if (x.s.audience) await o?.edit(x.s.audience.id, { ViewChannel: true });
      }
      return r.channels.map(link).join(', ');
    },
  },
  panneaux: {
    label: 'Panneaux', desc: 'Déban, absences, recrutement, rôles perso',
    look(x) {
      const left = panelsLeft(x), P = require('./panneaux').KINDS;
      if (!left.length) return { ok: true, text: 'déjà envoyés' };
      return { text: left.map(k => `${P[k].label.toLowerCase()}${x.s.slots[k] ? ` (${link(x.s.slots[k])})` : ''}`).join(', ') };
    },
    async run(x) {
      const P = require('./panneaux'), pc = P.conf(x.gid), left = panelsLeft(x), rooms = (pc.rooms ??= {}), before = JSON.stringify(pc.posts);
      for (const k of left) {
        const ch = x.s.slots[k], c = P.KINDS[k].mod().conf(x.gid);
        if (k === 'absences' && x.s.absent?.editable && !x.guild.roles.cache.has(c.role)) c.role = x.s.absent.id;
        if (!ch) continue;
        // Un salon visible reçoit le panneau. Un salon caché reçoit les demandes, sauf les absences : leur panneau est pour le staff.
        if (k === 'absences' || k === 'roleperso' || x.s.seen(ch)) { if (!x.here(rooms[k])) rooms[k] = ch.id; }
        else if (!x.here(c.channel)) c.channel = ch.id;
      }
      store.save();
      const text = await auto.run(x.guild, left, pc, { named: x.s.named, staff: x.s.staff, track: x.c.undo, pub: () => x.pub(true), strict: true });
      for (const [ch, id] of Object.values(pc.posts).flat()) if (!before.includes(`"${id}"`)) x.c.undo.messages.push([ch, id]);
      store.save();
      return text.replace(/^Créé : /, 'créé : ').replace(/^Tout était déjà en place\.\s*/, 'envoyés. ').trim();
    },
  },
  autorole: {
    label: 'Rôle à l’arrivée', desc: 'Donner le rôle membre à ceux qui arrivent',
    show: x => { const r = x.s.member; return !!r && r.editable && !x.s.gated && !x.s.slots.verif && r.permissions.bitfield === (r.permissions.bitfield & x.guild.roles.cache.get(x.gid).permissions.bitfield); },
    look: x => (store.peek(x.gid, 'autorole')?.roles?.length ? { ok: true, text: 'déjà réglé' } : { text: `<@&${x.s.member.id}> pour chaque nouveau membre` }),
    async run(x) { store.set(x.gid, 'autorole', { roles: [x.s.member.id] }); return `<@&${x.s.member.id}> pour chaque nouveau membre`; },
  },
};
const logsLeft = x => Object.keys(LOG_NAMES).filter(k => !x.here(require('./logs').getChannelId(x.gid, k)));
const logRoom = (x, k) => [x.s.logs[k], x.s.logAll].find(c => c && !everyone(c, F.ViewChannel)) || null;
const doors = x => { const on = k => { const c = store.peek(x.gid, k); return !!(c?.enabled && x.here(c.channelId)); }; return { join: on('join'), leave: on('leave') }; };
const counted = x => (store.peek(x.gid, 'compteurs')?.list || []).filter(c => x.here(c.channelId));
const liveOn = x => { const c = store.peek(x.gid, 'live'); return !!c?.enabled && Object.keys(require('./live').KINDS).every(k => x.here(c.channels?.[k])); };
const panelsLeft = x => { const p = store.peek(x.gid, 'panneaux')?.posts || {}; return PANELS.filter(k => !p[k]?.some(([ch]) => x.here(ch))); };

// Un panneau supprimé à la main ne compte plus comme réglé, même si son salon est encore là.
async function forget(guild) {
  const gone = async ([ch, id]) => !!(await guild.channels.cache.get(ch)?.messages.fetch({ message: id, force: true }).then(() => false, e => e?.code === 10008));
  const panel = store.peek(guild.id, 'tickets')?.panel, posts = store.peek(guild.id, 'panneaux')?.posts || {};
  await Promise.all([
    panel?.sent && gone([panel.sent.channelId, panel.sent.messageId]).then(x => { if (x) panel.sent = null; }),
    ...Object.values(posts).flatMap(list => [...list].map(p => gone(p).then(x => { if (x) list.splice(list.indexOf(p), 1); }))),
  ]);
  store.save();
}

// ---------- Annuler ----------
// Les réglages que +setupall peut changer. Une liste : seuls ces champs sont remis (le reste est la vie du serveur : tickets ouverts, absences en cours…).
const TOUCHED = {
  tickets: ['settings', 'panel', 'options'], tempvoice: ['categoryId', 'sourceId'], appeals: ['on', 'channel'], absences: ['channel', 'role'], recrutement: ['channel'],
  logchannels: null, join: null, leave: null, compteurs: null, live: null, levels: null, autorole: null, panneaux: null,
};
function remember(gid, c) {
  if (c.undo && Date.now() - c.undo.at < UNDO_MS) { c.undo.at = Date.now(); return; } // relancé : on revient avant la première fois
  const before = {};
  for (const [k, fields] of Object.entries(TOUCHED)) {
    const cur = store.peek(gid, k);
    before[k] = cur === undefined ? null : structuredClone(fields ? Object.fromEntries(fields.map(f => [f, cur[f]])) : cur);
  }
  c.undo = { at: Date.now(), channels: [], roles: [], messages: [], before };
}
const undoable = c => (c.undo && Date.now() - c.undo.at < UNDO_MS ? c.undo : null);
async function undo(guild) {
  const c = conf(guild.id), u = undoable(c);
  if (!u) return null;
  let gone = 0;
  const stuck = [];
  for (const [ch, id] of u.messages) if (!u.channels.includes(ch)) await guild.channels.cache.get(ch)?.messages.delete(id).catch(() => {});
  for (const id of [...u.channels].reverse()) {
    const ch = guild.channels.cache.get(id);
    if (ch) await ch.delete('+setupall annulé').then(() => gone++, () => stuck.push(link(id)));
  }
  for (const id of u.roles) await guild.roles.cache.get(id)?.delete('+setupall annulé').then(() => gone++, () => stuck.push(`<@&${id}>`));
  for (const [k, fields] of Object.entries(TOUCHED)) {
    const old = u.before[k], cur = store.peek(guild.id, k);
    if (!fields) store.set(guild.id, k, old ?? undefined);
    else if (cur) for (const f of fields) { if (old?.[f] === undefined) delete cur[f]; else cur[f] = old[f]; }
  }
  c.undo = null; store.save();
  return { gone, stuck };
}

// ---------- Pages ----------
// Ce qu'on peut corriger à la main quand l'analyse s'est trompée.
const FIX = {
  tickets: 'Salon des tickets', ticketCat: 'Catégorie des tickets', welcome: 'Bienvenue', leave: 'Départs', rules: 'Règlement', news: 'Annonces', general: 'Discussion générale', levels: 'Niveaux', logCat: 'Catégorie des logs',
  temp: 'Vocal « créer ton salon »', deban: 'Demandes de déban', absences: 'Absences du staff', recrutement: 'Recrutement', roleperso: 'Rôles perso', media: 'Médias', commands: 'Commandes', verif: 'Vérification',
};
const kindOf = k => (/Cat$/.test(k) ? [T.GuildCategory] : k === 'temp' ? [T.GuildVoice] : [T.GuildText, T.GuildAnnouncement]);
const foundAs = (x, k) => (['ticketCat', 'logCat', 'temp'].includes(k) ? x.s[k] : x.s.slots[k]);
function fixPage(guild, k) {
  const c = foundAs(context(guild), k);
  return card(null, [`## ${FIX[k]}`, c ? `En ce moment : ${link(c)}` : 'En ce moment : rien trouvé, je le créerai si j’en ai besoin.', 'Choisis le bon salon.'], [
    row(new ChannelSelectMenuBuilder().setCustomId(`sua_set:${k}`).setPlaceholder('Choisis le bon salon').setChannelTypes(...kindOf(k)).setMinValues(1).setMaxValues(1)),
    new ActionRowBuilder().addComponents(btn(`sua_none:${k}`, 'Il n’existe pas'), btn('sua_back', 'Retour')),
  ]);
}
const shown = x => Object.entries(MODULES).filter(([, m]) => !m.show || m.show(x));
function plan(guild) {
  const x = context(guild), rows = [], off = new Set(x.c.off), todo = [], u = undoable(x.c);
  const lines = shown(x).map(([k, m]) => {
    const { ok, text } = m.look(x), rival = x.s.rivals[k];
    if (!ok) todo.push([k, m]);
    return `**${m.label} :** ${text}${ok ? '' : off.has(k) ? ' (laissé de côté)' : ''}${rival && !ok ? `. Attention, <@${rival.id}> semble déjà s’en occuper` : ''}`;
  });
  const stop = auto.refusal({ memberPermissions: { has: () => true }, guild });
  if (todo.length) rows.push(row(new StringSelectMenuBuilder().setCustomId('sua_pick').setPlaceholder('Choisis ce que je règle').setMinValues(0).setMaxValues(todo.length)
    .addOptions(todo.map(([k, m]) => ({ value: k, label: m.label, description: m.desc, default: !off.has(k) })))));
  if (todo.length) rows.push(row(new RoleSelectMenuBuilder().setCustomId('sua_staff').setPlaceholder('Choisis les rôles du staff').setMinValues(0).setMaxValues(20).setDefaultRoles(x.s.staff.slice(0, 20))));
  if (todo.length) rows.push(row(new StringSelectMenuBuilder().setCustomId('sua_fix').setPlaceholder('Corriger un salon mal reconnu')
    .addOptions(Object.entries(FIX).map(([value, label]) => ({ value, label, description: (foundAs(x, value)?.name || 'Rien trouvé').slice(0, 100) })))));
  const n = todo.filter(([k]) => !off.has(k)).length;
  const buttons = [btn('sua_go', 'Changer mes réponses')];
  if (todo.length) buttons.unshift(btn('sua_run', 'Tout régler', ButtonStyle.Success).setDisabled(!n || !!stop));
  if (u) buttons.push(btn('sua_undo', 'Annuler la dernière fois', ButtonStyle.Danger));
  rows.push(new ActionRowBuilder().addComponents(...buttons));
  return card(null, [`## Tout régler : ${x.name.replace(/\n/g, ' ')}`,
    `J’ai regardé tes salons (${x.s.text.length + x.s.voice.length}) et tes rôles (${guild.roles.cache.size - 1}). Rien ne change tant que tu ne cliques pas sur « Tout régler ».`,
    `**Staff :** ${x.s.staff.length ? x.s.staff.slice(0, 8).map(id => `<@&${id}>`).join(', ') : 'aucun rôle trouvé, seuls les administrateurs verront les salons privés'}`,
    x.s.gated ? `**Serveur fermé :** il faut un rôle pour voir tes salons. Les nouveaux seront ${x.s.audience ? `visibles avec <@&${x.s.audience.id}>` : 'cachés, tu les ouvriras au bon rôle'}` : null,
    '-', ...lines, x.c.ai?.tips?.length ? '-' : null, x.c.ai?.tips?.length ? `**Conseils de l’IA**\n${x.c.ai.tips.map(t => `- ${t}`).join('\n')}` : null, '-', x.c.aiNote ? `-# ${x.c.aiNote}` : null, `-# ${stop || (todo.length ? 'Ce qui est déjà réglé ne bouge pas. Décoche dans le menu ce que tu ne veux pas.' : 'Tout est déjà en place, je n’ai rien à faire.')}`], rows);
}
const start = guild => card(null, ['## Tout régler', 'Je règle tout ton serveur communautaire : tickets, logs, bienvenue, compteurs, vocaux temporaires, niveaux, classements et panneaux.',
  'Donne-moi juste le **nom de ton serveur** et dis-moi si tes **salons sont déjà faits**. Je regarde ce que tu as, je te montre mon plan, et tu valides.'],
[row(btn('sua_go', 'Commencer', ButtonStyle.Success))].concat(undoable(conf(guild.id)) ? [row(btn('sua_undo', 'Annuler la dernière fois', ButtonStyle.Danger))] : []));
// L'avis de l'IA, ou rien : sans elle, les noms suffisent.
async function think(guild) {
  const c = conf(guild.id);
  c.ai = null; c.aiNote = '';
  if (c.useAi && analyse.ready()) {
    try { c.ai = await analyse.analyse(guild); c.aiNote = 'Analyse faite avec une IA, qui n’a lu que les noms et descriptions des salons et les noms des rôles. Elle peut se tromper : vérifie avant de valider.'; } catch (e) {
      if (!e?.ia) console.error('[setupall] IA :', e?.message);
      c.aiNote = `${e?.ia ? e.message : 'L’IA n’a pas répondu.'} J’ai donc analysé ton serveur sans elle.`;
    }
  }
  store.save();
}
function form(guild, name) {
  const c = conf(guild.id);
  const ia = [['yes', 'Oui', 'Elle lit les noms et descriptions des salons et les rôles, jamais les messages'], ['no', 'Non', 'Je reconnais les salons tout seul, d’après leurs noms']];
  return modal('sua_form', 'Tout régler', [
    ['Nom de ton serveur', short('name', true, { max: 80, value: name || c.name || guild.name })],
    ['Tes salons sont déjà faits ?', radio('ready', [['yes', 'Oui, ils sont faits', 'Je les retrouve et je ne crée que ce qui manque'], ['no', 'Non, crée-les', 'Je crée aussi règlement, annonces, général, vocaux…']])],
    ...(analyse.ready() ? [['Analyser avec une IA ?', radio('ai', ia).setOptions(...ia.map(([value, label, description]) => new RadioGroupOptionBuilder({ value, label, description, default: (value === 'yes') === c.useAi })))]] : []),
  ]);
}

const NEED = 'Il faut la permission « Administrateur ».';
const allowed = i => !!i.memberPermissions?.has(F.Administrator);
async function command(i, name = '') {
  if (!allowed(i)) return i.reply(secret(NEED));
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (clean) { conf(i.guildId || i.guild.id).name = clean; store.save(); }
  return i.reply({ components: [start(i.guild)], flags: V2, allowedMentions: NONE });
}

const busy = new Set(); // serveurs où un réglage est en cours
async function run(i) {
  const { guild } = i, x = context(guild), { c } = x;
  const todo = shown(x).filter(([k, m]) => !c.off.includes(k) && !m.look(x).ok), done = [];
  remember(guild.id, c);
  const pc = require('./panneaux').conf(guild.id);
  if (c.name) pc.name = c.name === guild.name ? '' : c.name;
  store.save();
  const progress = now => say(['## Je règle tout', 'Ça peut prendre une minute ou deux, Discord ralentit quand il y a beaucoup de salons.', '-', ...done, now && `**${now} :** en cours…`]);
  await i.update(progress(todo[0]?.[1].label));
  let failed = 0, sending = null; // l'avancement s'affiche sans faire attendre le travail
  for (const [n, [, m]] of todo.entries()) {
    try { done.push(`**${m.label} :** ${await m.run(x)}`); } catch (e) {
      failed++;
      console.error('[setupall]', m.label, e?.message);
      done.push(`**${m.label} :** pas terminé. ${globalThis.__glowWhy?.(e) || 'Discord a refusé.'}`);
    }
    store.save();
    if (todo[n + 1]) sending ??= i.editReply(progress(todo[n + 1][1].label)).catch(() => {}).finally(() => { sending = null; });
  }
  if (failed) x.notes.unshift(`Corrige ce qui bloque, puis relance \`${prefix()}setupall\` : je reprends là où je me suis arrêté, sans rien refaire en double.`);
  if (x.s.gated && !x.s.audience) x.notes.push('Les nouveaux salons sont cachés : ouvre-les au rôle de tes membres.');
  x.notes.push('Je n’ai pas touché aux protections qui sanctionnent (anti-raid, anti-liens) : allume-les toi-même si tu en veux.');
  const end = { components: [card(null, [`## ${failed ? 'Presque fini' : 'Tout est réglé'}`, ...done, '-', ...x.notes.map(t => `-# ${t}`)],
    [new ActionRowBuilder().addComponents(btn('sua_plan', 'Vérifier'), btn('sua_undo', 'Tout annuler', ButtonStyle.Danger))])], flags: V2, allowedMentions: NONE };
  c.undo.at = Date.now(); store.save();
  await sending;
  await i.editReply(end).catch(() => i.channel?.send(end).catch(() => {}));
}

async function onInteraction(i) {
  if (!allowed(i)) return i.reply(secret(NEED));
  const { guild, customId: id } = i, c = conf(guild.id);
  const page = (...p) => i.update({ components: p, flags: V2, allowedMentions: NONE });
  const look = async ai => {
    await Promise.all([ai ? i.update(say(['## Je regarde ton serveur', 'Quelques secondes, le temps de tout analyser.'])) : i.deferUpdate(), ai && think(guild), forget(guild)]);
    return i.editReply({ components: [plan(guild)], flags: V2, allowedMentions: NONE });
  };
  if (busy.has(guild.id)) return i.reply(secret('Je travaille déjà sur ce serveur, laisse-moi finir.'));
  if (id === 'sua_go') { analyse.warm(); return i.showModal(form(guild)); }
  if (id === 'sua_form') {
    c.name = i.fields.getTextInputValue('name').replace(/\s+/g, ' ').trim().slice(0, 80);
    c.ready = i.fields.getRadioGroup('ready') !== 'no';
    c.off = Object.keys(scan(guild).rivals); // un autre bot s'en occupe déjà : à cocher si on veut quand même
    if (analyse.ready()) c.useAi = i.fields.getRadioGroup('ai') !== 'no';
    store.save();
    busy.add(guild.id);
    try { return await look(true); } finally { busy.delete(guild.id); }
  }
  if (id === 'sua_pick') {
    const x = context(guild);
    c.off = shown(x).filter(([k, m]) => !m.look(x).ok && !i.values.includes(k)).map(([k]) => k);
    store.save();
    return page(plan(guild));
  }
  if (id === 'sua_staff') { c.staff = i.values.filter(r => r !== guild.id && !guild.roles.cache.get(r)?.managed); store.save(); return page(plan(guild)); }
  if (id === 'sua_plan') return look();
  if (id === 'sua_back') return page(plan(guild));
  if (id === 'sua_fix') return FIX[i.values[0]] && page(fixPage(guild, i.values[0]));
  const [what, slot] = id.split(':');
  if ((what === 'sua_set' || what === 'sua_none') && FIX[slot]) {
    const ch = what === 'sua_set' ? guild.channels.cache.get(i.values[0]) : null;
    if (what === 'sua_set' && !kindOf(slot).includes(ch?.type)) return i.reply(secret('Ce salon ne va pas ici.'));
    // Un salon ne sert qu'à une chose : corrigé ici, il quitte son ancienne place.
    for (const k of Object.keys(c.fix)) if (ch && c.fix[k] === ch.id) delete c.fix[k];
    c.fix[slot] = ch?.id || null;
    store.save();
    return page(plan(guild));
  }
  if (id === 'sua_undo') {
    const u = undoable(c);
    if (!u) return i.reply(secret('On ne peut annuler que pendant une heure après le réglage.'));
    return page(card(null, ['## Tout annuler ?', `Je supprime les ${u.channels.length} salons et catégories que j’ai créés, avec leurs messages, et je remets tes réglages d’avant. Tes propres salons restent là.`],
      [new ActionRowBuilder().addComponents(btn('sua_undo2', 'Oui, tout annuler', ButtonStyle.Danger), btn('sua_plan', 'Non, je garde'))]));
  }
  if (id !== 'sua_run' && id !== 'sua_undo2') return;
  const stop = auto.refusal(i);
  if (stop) return i.reply(secret(stop));
  busy.add(guild.id);
  try {
    if (id === 'sua_run') return await run(i);
    await i.update(say(['## J’annule', 'Je supprime ce que j’ai créé, un instant.']));
    const r = await undo(guild);
    await i.editReply({ components: [card(null, ['## C’est annulé', r ? `${r.gone} salon(s), catégorie(s) ou rôle(s) supprimés, et tes réglages d’avant sont revenus.` : 'Il n’y avait rien à annuler.', r?.stuck.length ? `Je n’ai pas pu supprimer ${r.stuck.join(', ')}.` : null], [row(btn('sua_go', 'Recommencer'))])], flags: V2, allowedMentions: NONE }).catch(() => {}); // le salon du message a pu être supprimé
  } finally { busy.delete(guild.id); }
}

module.exports = { command, onInteraction, plan, context, MODULES };
