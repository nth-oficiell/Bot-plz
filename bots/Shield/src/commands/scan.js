const { ActionRowBuilder, ButtonStyle, PermissionFlagsBits: P } = require('discord.js');
const db = require('../utils/db');
const MODS = require('../settings/modules');
const protections = require('../utils/protections');
const { FLAGS, LINK_MODES } = require('../settings/protections');
const { box, text, sep, footer, payload, ephemeral, errorPayload, btn, e } = require('../utils/ui');

const DANGEROUS = [['Administrator', 'Administrateur'], ['ManageGuild', 'Gérer le serveur'], ['ManageRoles', 'Gérer les rôles'], ['ManageChannels', 'Gérer les salons'], ['BanMembers', 'Bannir'], ['KickMembers', 'Expulser'], ['MentionEveryone', '@everyone'], ['ManageWebhooks', 'Gérer les webhooks']];

function audit(guild) {
  const g = db.guild(guild.id);
  const me = guild.members.me;
  const items = [];

  const need = [['ModerateMembers', 'Mute'], ['KickMembers', 'Kick'], ['BanMembers', 'Ban'], ['ManageRoles', 'Derank'], ['ManageMessages', 'Suppression de messages'], ['ViewAuditLog', "Journal d'audit"]];
  const missing = need.filter(([k]) => !me.permissions.has(P[k])).map(([, l]) => l);
  items.push({ ok: !missing.length, label: 'Permissions du bot', detail: missing.length ? `Manquantes : ${missing.join(', ')}` : 'Toutes les permissions nécessaires' });

  const above = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.position > me.roles.highest.position).size;
  items.push({ ok: above === 0, label: 'Position du rôle du bot', detail: above ? `${above} rôle(s) au-dessus du bot : leurs membres ne pourront pas être sanctionnés` : 'Au-dessus de tous les rôles' });

  const logCh = g.logChannel && guild.channels.cache.get(g.logChannel);
  const canLog = logCh && logCh.permissionsFor(me)?.has(P.SendMessages);
  items.push({ ok: !!canLog, label: 'Salon de logs', detail: !g.logChannel ? 'Non défini (/panel)' : canLog ? `<#${g.logChannel}>` : 'Salon introuvable ou sans accès en écriture' });

  const disabled = Object.entries(g.modules).filter(([, m]) => !m.enabled).map(([id]) => MODS[id].label);
  items.push({ ok: !disabled.length, label: 'Modules actifs', detail: disabled.length ? `Désactivés : ${disabled.join(', ')}` : 'Tous les modules sont actifs' });

  const noPun = Object.entries(g.modules).filter(([, m]) => m.punishment.type === 'none').map(([id]) => MODS[id].label);
  items.push({ ok: !noPun.length, label: 'Sanctions', detail: noPun.length ? `Sans sanction : ${noPun.join(', ')} (/config)` : 'Chaque module a une sanction' });

  const ev = guild.roles.everyone.permissions;
  const evBad = DANGEROUS.filter(([k]) => ev.has(P[k])).map(([, l]) => l);
  items.push({ ok: !evBad.length, label: 'Permissions de @everyone', detail: evBad.length ? `Dangereuses : ${evBad.join(', ')}` : 'Aucune permission dangereuse' });

  const admins = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.permissions.has(P.Administrator));
  items.push({ ok: admins.size <= 3, label: 'Rôles administrateur', detail: `${admins.size} rôle(s) avec la permission Administrateur` });

  items.push({ ok: guild.verificationLevel >= 2, label: 'Niveau de vérification', detail: guild.verificationLevel >= 2 ? 'Suffisant' : 'Bas : passe-le au moins à « Moyen »' });
  items.push({ ok: guild.mfaLevel !== 0, label: 'Double authentification', detail: guild.mfaLevel !== 0 ? 'Exigée pour les modérateurs' : 'Pas exigée pour les modérateurs' });

  const s = protections.read(guild.id);
  const off = FLAGS.filter(([k]) => !s.flags[k]).map(([, l]) => l);
  items.push({ ok: !off.length, label: 'Protections du serveur', detail: off.length ? `À activer (/secur) : ${off.join(', ')}` : 'Tout est activé' });
  items.push({ ok: s.antiscam, label: 'Antiscam et antilink', detail: `Antiscam ${s.antiscam ? 'actif' : 'désactivé'} · Antilink : ${LINK_MODES[s.antilink].toLowerCase()}` });

  return { items, disabled: disabled.length, noPun: noPun.length };
}

function view(guild, uid) {
  const { items, disabled, noPun } = audit(guild);
  const good = items.filter((x) => x.ok).length;
  const c = box(good === items.length ? 0x57f287 : 0xfaa61a);
  text(c, `## ${e('scan')}Audit de sécurité\n${good}/${items.length} points validés`);
  sep(c);
  text(c, items.map((x) => `${e(x.ok ? 'ok' : 'warn')}**${x.label}** · ${x.ok ? 'OK' : 'À corriger'}\n-# ${x.detail}`).join('\n'));
  sep(c);
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    btn(`scan:fixmods:${uid}`, 'Activer tous les modules', ButtonStyle.Success, 'on', !disabled),
    btn(`scan:fixpun:${uid}`, 'Mute 1h aux modules sans sanction', ButtonStyle.Primary, 'mute', !noPun),
    btn(`scan:redo:${uid}`, 'Relancer le scan', ButtonStyle.Secondary, 'scan'),
  ));
  return payload(footer(c));
}

module.exports = {
  name: 'scan',
  aliases: ['securite'],
  description: 'Audit de sécurité et corrections guidées',
  access: 'protection',
  args: [],
  async run(ctx) { return ctx.reply(view(ctx.guild, ctx.user.id)); },

  handler: {
    ns: 'scan',
    async handle(i, [action, uid]) {
      if (i.user.id !== uid) return i.reply(ephemeral(errorPayload("Ce panneau ne t'appartient pas, lance la commande toi-même.")));
      const g = db.guild(i.guild.id);
      if (action === 'fixmods') for (const m of Object.values(g.modules)) m.enabled = true;
      if (action === 'fixpun') for (const m of Object.values(g.modules)) if (m.punishment.type === 'none') m.punishment = { type: 'mute', duration: 3600000 };
      db.save();
      return i.update(view(i.guild, uid));
    },
  },
};
