const { ActionRowBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const db = require('../utils/db');
const botconfig = require('../utils/botconfig');
const jg = require('../utils/joinguard');
const protections = require('../utils/protections');
const { FLAGS, PUNISHMENTS, LINK_MODES } = require('../settings/protections');
const { box, text, sep, footer, payload, ephemeral, errorPayload, okPayload, btn, e } = require('../utils/ui');

const row = (...items) => new ActionRowBuilder().addComponents(...items);
const menu = (id, placeholder, options) => new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options);
const single = (id, label, values, current) => menu(id, label, Object.entries(values).map(([value, name]) => ({ label: `${label} : ${name}`, value, default: value === current })));

// Le panneau : tout ce qui protège le serveur au même endroit.
function view(guild, uid) {
  const s = protections.read(guild.id);
  const arrivals = jg.config(guild.id);
  const toggles = [...FLAGS, ['antiscam', 'Antiscam', 'Les liens d’arnaque sont effacés']];
  const on = (k) => (k === 'antiscam' ? s.antiscam : Boolean(s.flags[k]));
  const c = box();
  text(c, `## ${e('protection')}Protections du serveur`);
  sep(c);
  text(c, toggles.map(([k, label]) => `${e(on(k) ? 'on' : 'off')}**${label}** · ${on(k) ? 'activé' : 'désactivé'}`).join('\n'));
  sep(c);
  text(c, [
    `**Antilink :** ${LINK_MODES[s.antilink]}`,
    `**Punition :** ${PUNISHMENTS[s.punition]}`,
    `**Serveur :** ${s.locked ? 'verrouillé, les nouveaux membres sont expulsés' : 'ouvert'}`,
    `**Âge minimum du compte :** ${arrivals.enabled && arrivals.minAgeDays ? `${arrivals.minAgeDays} jour(s)` : 'aucun'}`,
    `**Salon de logs :** ${db.guild(guild.id).logChannel ? `<#${db.guild(guild.id).logChannel}>` : 'non défini (bouton « Modules anti-spam »)'}`,
    `-# Personnes de confiance : \`${botconfig.prefix()}whitelist @membre protections\``,
  ].join('\n'));
  c.addActionRowComponents(row(menu(`secur:flags:${uid}`, 'Choisir les protections allumées', toggles.map(([value, label, desc]) => ({ label, value, description: desc, default: on(value) })))
    .setMinValues(0).setMaxValues(toggles.length)));
  c.addActionRowComponents(row(single(`secur:link:${uid}`, 'Antilink', LINK_MODES, s.antilink)));
  c.addActionRowComponents(row(single(`secur:pun:${uid}`, 'Punition', PUNISHMENTS, s.punition)));
  c.addActionRowComponents(row(
    btn(`secur:all:${uid}:on`, 'Tout activer', ButtonStyle.Secondary),
    btn(`secur:all:${uid}:off`, 'Tout désactiver', ButtonStyle.Secondary),
    btn(`secur:lock:${uid}`, s.locked ? 'Déverrouiller' : 'Verrouiller', ButtonStyle.Secondary),
    btn(`panel:home:${uid}`, 'Modules anti-spam', ButtonStyle.Secondary),
  ));
  return payload(footer(c));
}

const ONOFF = [{ name: 'Activer', value: 'on' }, { name: 'Désactiver', value: 'off' }];
const state = { name: 'etat', type: 'string', description: 'on ou off', choices: ONOFF };
const word = (on) => (on ? 'activé' : 'désactivé');
const isState = (v) => v === 'on' || v === 'off';
const usage = (ctx, text_) => ctx.reply(errorPayload(`Usage : \`${botconfig.prefix()}${text_}\``));

// Change des réglages, puis charge les membres si la nouvelle protection en a besoin.
function apply(guild, change) {
  change();
  protections.warm(guild).catch(() => {});
}
const command = (name, description, args, run) => ({ name, description, access: 'owner', args, run });

const secur = {
  ...command('secur', 'Protections du serveur : panneau, tout activer ou désactiver', [{ ...state, description: 'on ou off (vide = voir le panneau)' }], async (ctx) => {
    const { etat } = ctx.args;
    if (etat && !isState(etat)) return usage(ctx, 'secur [on|off]');
    if (etat) apply(ctx.guild, () => protections.setAll(ctx.guild.id, etat === 'on'));
    return ctx.reply(view(ctx.guild, ctx.user.id));
  }),
  handler: {
    ns: 'secur',
    async handle(i, [action, uid, value]) {
      if (i.user.id !== uid) return i.reply(ephemeral(errorPayload("Ce panneau ne t'appartient pas, lance la commande toi-même.")));
      const gid = i.guild.id;
      apply(i.guild, () => {
        if (action === 'flags') {
          protections.set(gid, { antiscam: i.values.includes('antiscam'), flags: Object.fromEntries(FLAGS.map(([k]) => [k, i.values.includes(k)])) });
        }
        if (action === 'link' && LINK_MODES[i.values[0]]) protections.set(gid, { antilink: i.values[0] });
        if (action === 'pun' && PUNISHMENTS[i.values[0]]) protections.set(gid, { punition: i.values[0] });
        if (action === 'all') protections.setAll(gid, value === 'on');
        if (action === 'lock') protections.set(gid, { locked: !protections.read(gid).locked });
      });
      return i.update(view(i.guild, uid));
    },
  },
};

const toggle = (name, label) => command(name, `Activer ou désactiver ${label}`, [{ ...state, required: true }], async (ctx) => {
  const { etat } = ctx.args;
  if (!isState(etat)) return usage(ctx, `${name} <on|off>`);
  apply(ctx.guild, () => (name === 'antiscam' ? protections.set(ctx.guild.id, { antiscam: etat === 'on' }) : protections.setFlags(ctx.guild.id, [name], etat === 'on')));
  return ctx.reply(okPayload(`**${label[0].toUpperCase()}${label.slice(1)}** est maintenant **${word(etat === 'on')}**.`));
});

const PARTS = { create: 'création', delete: 'suppression', update: 'modification' };
const group = (name) => command(name, `${name} : création, suppression et modification`, [
  { name: 'action', type: 'string', required: true, description: 'Tout (on, off) ou une partie', choices: ['on', 'off', ...Object.keys(PARTS)].map((v) => ({ name: v, value: v })) },
  { ...state, description: 'Pour create, delete et update' },
], async (ctx) => {
  const { action, etat } = ctx.args;
  const whole = isState(action);
  if (!whole && !(PARTS[action] && isState(etat))) return usage(ctx, `${name} <on|off> · ${botconfig.prefix()}${name} <create|delete|update> <on|off>`);
  const on = (whole ? action : etat) === 'on';
  apply(ctx.guild, () => protections.setFlags(ctx.guild.id, (whole ? Object.keys(PARTS) : [action]).map((p) => `${name}${p}`), on));
  return ctx.reply(okPayload(`**${name}${whole ? '' : ` ${PARTS[action]}`}** est maintenant **${word(on)}**.`));
});

const antilink = command('antilink', 'Bloquer les liens ou les invitations', [
  { name: 'mode', type: 'string', required: true, description: 'all, invite ou off', choices: Object.entries(LINK_MODES).map(([value, name]) => ({ name, value })) },
], async (ctx) => {
  const { mode } = ctx.args;
  if (!LINK_MODES[mode]) return usage(ctx, 'antilink <all|invite|off>');
  protections.set(ctx.guild.id, { antilink: mode });
  return ctx.reply(okPayload(`**Antilink** : ${LINK_MODES[mode].toLowerCase()}.`));
});

const punition = command('punition', 'Sanction des protections : derank, kick ou ban', [
  { name: 'type', type: 'string', description: 'Vide = voir le panneau', choices: Object.entries(PUNISHMENTS).map(([value, name]) => ({ name, value })) },
], async (ctx) => {
  const { type } = ctx.args;
  if (type && !PUNISHMENTS[type]) return usage(ctx, 'punition <derank|kick|ban>');
  if (type) protections.set(ctx.guild.id, { punition: type });
  return ctx.reply(view(ctx.guild, ctx.user.id));
});

const server = command('server', 'Verrouiller le serveur : les nouveaux membres sont expulsés', [
  { name: 'action', type: 'string', required: true, description: 'lock ou unlock', choices: [{ name: 'Verrouiller', value: 'lock' }, { name: 'Déverrouiller', value: 'unlock' }] },
], async (ctx) => {
  const { action } = ctx.args;
  if (action !== 'lock' && action !== 'unlock') return usage(ctx, 'server <lock|unlock>');
  protections.set(ctx.guild.id, { locked: action === 'lock' });
  return ctx.reply(okPayload(`Le serveur est maintenant **${action === 'lock' ? 'verrouillé' : 'déverrouillé'}**.`));
});

module.exports = [
  secur,
  toggle('antibot', 'l’antibot'), toggle('antiadmin', 'l’antiadmin'), toggle('antiban', 'l’antiban'),
  group('antichannel'), group('antirole'),
  toggle('antiupdate', 'l’anti update'), toggle('antidown', 'l’anti down'), toggle('antieveryone', 'l’anti everyone'), toggle('antiwebhook', 'l’anti webhook'),
  antilink, toggle('antiscam', 'l’antiscam'), punition, server,
];
