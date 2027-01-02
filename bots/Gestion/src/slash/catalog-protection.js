const {
  P, store, ok, fail, respond, hasPerm, isBotOwner, isBotBuyer, botconfig
} = require('../slash-core');
const ensemble = require('../ensemble');

const panelAllowed = i => isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || !!i.member?.permissions?.has(P.Administrator);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const prefix = (i) => require('../owner').guildPrefix(i?.guildId || i?.guild?.id);
const ONOFF = [{ name: 'Activer', value: 'on' }, { name: 'Désactiver', value: 'off' }];
const word = v => (v ? 'activé' : 'désactivé');

const defs = {};

defs.antiscam = {
  name: 'antiscam',
  description: "Bloquer les liens d'arnaque (faux Nitro, faux Steam), activé de base",
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('Activer ou désactiver').setRequired(true).addChoices(...ONOFF)),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const on = i.options.getString('etat') === 'on';
    const store = require('../store');
    const automod = require('../automod');
    store.set(i.guildId, automod.KEY, { ...automod.DEFAULTS, ...(store.peek(i.guildId, automod.KEY) || {}), antiscam: on });
    return respond(i, { body: `**L'Antiscam** est maintenant **${word(on)}**`, ephemeral: false });
  }
};

// Lockdown : plus personne (sauf le staff) ne peut écrire. Les permissions d'avant sont gardées pour tout remettre.
defs.lockdown = {
  name: 'lockdown',
  description: 'Bloquer ou rouvrir tous les salons écrits du serveur',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('on ou off').setRequired(true).addChoices(...ONOFF)),
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    const on = i.options.getString('etat') === 'on', g = i.guild, s = store.get(g.id, 'raid', {});
    if (on === !!s.lockdown) return respond(i, { body: on ? 'Le serveur est **déjà** en lockdown.' : 'Le serveur n’est pas en lockdown.', ephemeral: true });
    if (!i.viaPrefix) await i.deferReply();
    const chans = g.channels.cache.filter(c => c.isTextBased?.() && !c.isThread?.() && c.permissionOverwrites);
    let done = 0, todo = [];
    if (on) {
      const before = {};
      for (const c of chans.values()) {
        const o = c.permissionOverwrites.cache.get(g.id);
        before[c.id] = o ? (o.allow.has(P.SendMessages) ? 'allow' : o.deny.has(P.SendMessages) ? 'deny' : 'none') : 'none';
        if (before[c.id] !== 'deny') todo.push(c);
      }
      // Noté avant de commencer : si le bot redémarre au milieu, « lockdown off » sait quand même tout rouvrir.
      s.lockdown = before;
      store.save();
      done = await ensemble(todo, c => c.permissionOverwrites.edit(g.id, { SendMessages: false }, { reason: `Lockdown par ${i.user.tag}` }));
      if (!done && todo.length) {
        s.lockdown = null;
        store.save();
        return fail(i, 'Aucun salon n’a pu être bloqué : donne-moi la permission « Gérer les rôles » (et « Gérer les salons »).');
      }
    } else {
      const was = s.lockdown || {}, left = {};
      todo = Object.keys(was).filter(id => was[id] !== 'deny').map(id => g.channels.cache.get(id)).filter(Boolean);
      done = await ensemble(todo, async c => {
        try { await c.permissionOverwrites.edit(g.id, { SendMessages: was[c.id] === 'allow' ? true : null }, { reason: `Fin du lockdown par ${i.user.tag}` }); } catch (e) { left[c.id] = was[c.id]; throw e; }
      });
      // Les salons pas rouverts restent notés : refaire la commande une fois la permission rendue suffit.
      s.lockdown = Object.keys(left).length ? left : null;
      store.save();
      if (!done && todo.length) return fail(i, 'Aucun salon n’a pu être rouvert : donne-moi la permission « Gérer les rôles » (et « Gérer les salons »), puis refais la commande.');
    }
    const missed = todo.length - done;
    const body = (on ? `**Lockdown activé** : ${done} salon${done > 1 ? 's' : ''} bloqué${done > 1 ? 's' : ''}. Fais \`${prefix(i)}lockdown off\` pour rouvrir.` : `**Lockdown terminé** : ${done} salon${done > 1 ? 's' : ''} rouvert${done > 1 ? 's' : ''}.`)
      + (missed ? `\n-# ${missed} pas changé${missed > 1 ? 's' : ''} : il me manque la permission dessus.` : '');
    return respond(i, { body, ephemeral: false });
  }
};

defs.filtre = {
  name: 'filtre',
  description: 'Filtre de mots interdits (sanctions de plus en plus fortes)',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('action').setDescription('Que faire').setRequired(true).addChoices({ name: 'voir', value: 'voir' }, { name: 'ajouter', value: 'ajouter' }, { name: 'retirer', value: 'retirer' }, { name: 'vider', value: 'vider' }))
    .addStringOption(o => o.setName('mots').setDescription('Mots séparés par des virgules')),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const s = require('../automod').settings(i.guildId);
    s.words = Array.isArray(s.words) ? s.words : [];
    const a = i.options.getString('action'), given = (i.options.getString('mots') || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 50);
    if ((a === 'ajouter' || a === 'retirer') && !given.length) return fail(i, 'Donne au moins un mot, par exemple : `ajouter mot1, mot2`.');
    if (a === 'ajouter') s.words = [...new Set([...s.words, ...given])].slice(0, 200);
    if (a === 'retirer') s.words = s.words.filter(w => !given.includes(w));
    if (a === 'vider') s.words = [];
    store.save();
    const list = s.words.length ? s.words.map(w => `||${w}||`).join(', ') : 'aucun';
    return i.reply({ components: [require('../ui').card(0x5865F2, `## Filtre de mots\n**Mots interdits (${s.words.length}) :** ${list}\n\n**Paliers sur 24 h :** 1re fois message effacé, 2e exclu 10 min, 3e exclu 1 h, 4e et plus exclu 1 jour\n-\n-# Le staff (Gérer les messages) n’est pas filtré.`.split('\n'))], flags: require('../ui').V2 | require('discord.js').MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
};

defs.captcha = {
  name: 'captcha',
  description: 'Installer la vérification par image (captcha)',
  category: 'protection',
  perms: P.ManageRoles,
  options: b => b.addRoleOption(o => o.setName('role').setDescription('Rôle donné après la vérification').setRequired(true)).addChannelOption(o => o.setName('salon').setDescription('Salon du message (sinon ici)')),
  execute: i => require('../captcha').setup(i)
};

module.exports = defs;
