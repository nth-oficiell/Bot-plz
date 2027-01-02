const { P, store, fail, respond, hasModAccess } = require('../slash-core');

const defs = {};
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

// warnlist : tous les membres avertis du serveur, avec le nombre d'avertissements
defs.warnlist = {
  name: 'warnlist',
  description: 'Lister les membres avertis du serveur',
  category: 'moderation',
  prefixOnly: true,
  perms: P.ModerateMembers,
  execute: async i => {
    if (!hasModAccess(i.member, i.user, i.guildId, [P.ModerateMembers])) return deny(i);
    const state = store.get(i.guildId, 'warns', { nextId: 0, users: {} });
    const entries = Object.entries(state.users || {}).filter(([, l]) => Array.isArray(l) && l.length);
    if (!entries.length) return respond(i, { body: "Aucun membre n'a d'avertissement sur ce serveur.", ephemeral: false });
    entries.sort((a, b) => b[1].length - a[1].length);
    const total = entries.reduce((n, [, l]) => n + l.length, 0);
    const lines = entries.slice(0, 30).map(([id, l]) => {
      const last = l[l.length - 1];
      return `<@${id}> : **${l.length}** avertissement${l.length > 1 ? 's' : ''}, dernier le <t:${Math.floor(last.at / 1000)}:d> (#${last.id}) : ${String(last.reason || 'sans raison').replace(/\\s+/g, ' ').slice(0, 70)}`;
    });
    const more = entries.length > 30 ? `\\n… et ${entries.length - 30} autre(s)` : '';
    return respond(i, {
      body: `**Membres avertis : ${entries.length}**, ${total} avertissement${total > 1 ? 's' : ''}\\n${lines.join('\\n')}${more}\\n\\n-# Détail et retrait : \\`warnings @membre\\`, \\`unwarn @membre <numéro>\\``,
      ephemeral: false
    });
  }
};


// mutelist : tous les membres qui portent le rôle muet du serveur
defs.mutelist = {
  name: 'mutelist',
  description: 'Lister les membres muets du serveur',
  category: 'moderation',
  prefixOnly: true,
  perms: P.ModerateMembers,
  execute: async i => {
    if (!hasModAccess(i.member, i.user, i.guildId, [P.ModerateMembers])) return deny(i);
    const moderation = store.get(i.guildId, 'moderation', { muteRoleId: null });
    const names = ['muet', 'muted', 'mute'];
    const role = (moderation.muteRoleId && i.guild.roles.cache.get(moderation.muteRoleId))
      || i.guild.roles.cache.find(r => names.includes(String(r.name || '').toLowerCase()));
    if (!role) {
      const prefix = require('../owner').guildPrefix(i.guildId);
      return respond(i, { body: `Ce serveur ne possède pas de rôle muet. Utilise \\`${prefix}muterole\\`.`, ephemeral: true });
    }
    const fetched = await i.guild.members.fetch().catch(() => null);
    const members = [...(fetched || i.guild.members.cache).values()]
      .filter(m => m.roles.cache.has(role.id))
      .sort((a, b) => String(a.user.username || '').localeCompare(String(b.user.username || '')));
    if (!members.length) return respond(i, { body: `Aucun membre muet. Rôle muet : ${role}`, ephemeral: false });
    const shown = members.slice(0, 30);
    const lines = shown.map(m => `• ${m} (\\`${m.user.tag}\\`)`);
    const more = members.length > shown.length ? `\\n… et ${members.length - shown.length} autre(s)` : '';
    return respond(i, {
      body: `**Membres muets : ${members.length}** (rôle ${role})\\n${lines.join('\\n')}${more}`,
      ephemeral: false
    });
  }
};

module.exports = defs;
