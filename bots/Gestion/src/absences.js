// Absences du staff : le panneau a deux boutons, « Déclarer une absence » et « Signaler mon retour ».
// Chaque absence et chaque retour s'affichent dans un salon ; un rôle « absent » peut être donné entre les deux.
// +absences : réglages (salon, rôle, qui a le droit, absences en cours).
const { ChannelSelectMenuBuilder, ChannelType, MessageFlags, RoleSelectMenuBuilder, StringSelectMenuBuilder } = require('discord.js');
const { card, V2, modal, short, paragraph } = require('./ui');
const store = require('./store');
const P = require('./panneaux');

const { secret } = P;
const KEY = 'absences';
const conf = gid => store.get(gid, KEY, { channel: null, role: null, staff: [], list: {} });
const stamp = (t, f) => `<t:${Math.floor(t / 1000)}:${f}>`;

async function settings(guild) {
  const c = conf(guild.id), away = Object.entries(c.list).sort((a, b) => a[1].at - b[1].at);
  const roles = c.staff.filter(id => guild.roles.cache.has(id));
  const name = id => guild.members.cache.get(id)?.displayName || `Membre ${id}`;
  const salon = `**Salon des absences :** ${c.channel ? `<#${c.channel}>` : '*à choisir*'}`;
  const role = `**Rôle pendant l’absence :** ${c.role ? `<@&${c.role}>` : '*aucun*'}`;
  const who = `**Qui peut l’utiliser :** ${roles.length ? roles.map(id => `<@&${id}>`).join(', ') : 'toute personne qui voit le panneau'}`;
  const list = away.length ? `**Absents en ce moment (${away.length}) :**\n${away.slice(0, 10).map(([id, a]) => `<@${id}> : retour prévu ${a.end}`).join('\n')}${away.length > 10 ? `\net ${away.length - 10} autres` : ''}` : '**Absents en ce moment :** personne';
  return {
    lines: [salon, role, who, `**Absents en ce moment :** ${away.length || 'personne'}`],
    parts: [['reglages', 'Réglages', 'Salon, rôles, absences en cours', [
      { text: salon, rows: [P.row(new ChannelSelectMenuBuilder().setCustomId('abs_chan').setPlaceholder('Choisis où s’affichent les absences').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1))] },
      { text: who, rows: [P.row(new RoleSelectMenuBuilder().setCustomId('abs_staff').setPlaceholder('Choisis les rôles qui peuvent s’absenter').setMinValues(0).setMaxValues(10).setDefaultRoles(...roles))] },
      { text: role, rows: [P.row(new RoleSelectMenuBuilder().setCustomId('abs_role').setPlaceholder('Choisis un rôle (facultatif)').setMinValues(0).setMaxValues(1))] },
      {
        text: list,
        rows: away.length ? [P.row(new StringSelectMenuBuilder().setCustomId('abs_end').setPlaceholder('Terminer l’absence de quelqu’un')
          .addOptions(away.slice(0, 25).map(([id, a]) => ({ label: name(id).slice(0, 100), value: id, description: `Retour prévu : ${a.end}`.slice(0, 100) }))))] : [],
      },
    ]]],
  };
}
const command = i => P.open(i, 'absences');

const post = (guild, parts) => guild.channels.cache.get(conf(guild.id).channel)?.send({ components: [card(null, parts)], flags: V2, allowedMentions: P.NONE }).then(() => true, () => false);
const title = (client, t) => `## ${P.emo(client, `${P.TIMER} ${t}`)}`;
const fields = (uid, a) => `**Membre :** ${P.who(uid)}\n**Début :** ${a.start}\n**Retour prévu :** ${a.end}\n**Raison :** ${a.why}`;

// Fin d'une absence. `by` : la personne du staff qui la termine à la place du membre.
async function finish(guild, uid, by) {
  const c = conf(guild.id), a = c.list[uid];
  if (!a) return false;
  delete c.list[uid]; store.save();
  if (a.role) {
    const m = await guild.members.fetch(uid).catch(() => null);
    await m?.roles.remove(a.role, 'Fin d’absence').catch(() => {});
  }
  await post(guild, [title(guild.client, 'Retour d’absence'), `**Membre :** ${P.who(uid)}\n**Absent depuis :** ${stamp(a.at, 'f')}\n**Retour prévu :** ${a.end}`, by ? `-# Absence terminée par <@${by}>.` : null]);
  return true;
}

async function onInteraction(i) {
  const id = i.customId, c = conf(i.guildId);

  if (['abs_chan', 'abs_staff', 'abs_role', 'abs_end'].includes(id)) {
    if (!P.isAdmin(i)) return i.reply(secret(P.NEED));
    if (id === 'abs_end') { await finish(i.guild, i.values[0], i.user.id); return P.back(i, 'absences', 'Absence terminée.'); }
    if (id === 'abs_role') {
      const why = i.values[0] && P.roleError(i, i.guild.roles.cache.get(i.values[0]));
      if (why) return i.reply(secret(why));
      c.role = i.values[0] || null;
    }
    if (id === 'abs_chan') c.channel = i.values[0];
    if (id === 'abs_staff') c.staff = [...i.values];
    store.save();
    return P.back(i, 'absences', 'Enregistré.');
  }

  const roles = c.staff.filter(r => i.guild.roles.cache.has(r));
  if (roles.length && !P.isAdmin(i) && !roles.some(r => i.member.roles.cache.has(r))) return i.reply(secret('Ce panneau est réservé au staff.'));
  const mine = c.list[i.user.id];

  if (id === 'abs_go') {
    if (!i.guild.channels.cache.has(c.channel)) return i.reply(secret('Le salon des absences n’est pas réglé. Préviens un administrateur.'));
    return i.showModal(modal('abs_send', mine ? 'Modifier mon absence' : 'Déclarer une absence', [
      ['Début', short('start', true, { max: 100, value: mine?.start || 'Aujourd’hui' })],
      ['Retour prévu', short('end', true, { max: 100, value: mine?.end, placeholder: '2 heures, vendredi, 12 janvier…' })],
      ['Raison', paragraph('why', true, { max: 600, value: mine?.why })],
    ]));
  }

  if (id === 'abs_send') {
    const val = f => i.fields.getTextInputValue(f).trim();
    const a = { start: val('start'), end: val('end'), why: val('why'), at: mine?.at || Date.now(), role: mine?.role || null };
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (!(await post(i.guild, [title(i.client, mine ? 'Absence modifiée' : 'Nouvelle absence déclarée'), fields(i.user.id, a)]))) return i.editReply({ ...secret('Je n’arrive pas à écrire dans le salon des absences. Préviens un administrateur.'), flags: V2 });
    let role = '';
    if (c.role && !a.role) await i.member.roles.add(c.role, 'Absence déclarée').then(() => { a.role = c.role; }, () => { role = 'Je n’ai pas pu te donner le rôle d’absence, préviens un administrateur.'; });
    c.list[i.user.id] = a; store.save();
    return i.editReply({ ...secret(mine ? '## Absence modifiée' : '## Absence déclarée', `Retour prévu : **${a.end}**. Quand tu reviens, clique sur **Signaler mon retour**.`, role && `-# ${role}`), flags: V2 });
  }

  if (id === 'abs_back') {
    if (!mine) return i.reply(secret('Tu n’as pas d’absence en cours.'));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await finish(i.guild, i.user.id);
    return i.editReply({ ...secret('## Bon retour', 'Ton absence est terminée, le staff est prévenu.'), flags: V2 });
  }
}

// Un membre parti ne reste pas dans la liste.
function onLeave(member) {
  const list = store.peek(member.guild.id, KEY)?.list;
  if (list?.[member.id]) { delete list[member.id]; store.save(); }
}

module.exports = { command, settings, onInteraction, onLeave, conf };
