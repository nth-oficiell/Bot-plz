const { ButtonBuilder, ButtonStyle, SectionBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, row, v2, v2eph } = require('../utils/ui');

const DEFAULTS = { forumId: '1585274015407276164', helperRoleId: '1582773436651151451' };
const settings = () => ({ ...DEFAULTS, ...(config.support || {}) });

// Seuls les owners du bot et les helpers peuvent utiliser les boutons.
function isAllowed(i) {
  if (config.ownerIds.includes(i.user.id)) return true;
  return !!i.member?.roles?.cache?.has(settings().helperRoleId);
}

function panel(resolvedBy) {
  const { helperRoleId } = settings();
  const resolve = new ButtonBuilder()
    .setCustomId('support_resolve')
    .setLabel(resolvedBy ? 'Résolu' : 'Marquer comme résolu')
    .setStyle(ButtonStyle.Success)
    .setDisabled(!!resolvedBy);
  const trash = new ButtonBuilder().setCustomId('support_delete').setEmoji('🗑️').setStyle(ButtonStyle.Danger);

  return v2([
    text(`<@&${helperRoleId}>`),
    text('## 🔔 Support en approche !'),
    row(resolve),
    sep(),
    text("**En attendant, aidez-nous à vous aider en fournissant un maximum d'informations :**"),
    text([
      '> - Quel est votre **problème** ?',
      '> - Depuis quand **avez-vous** ce **problème** ?',
      '> - Une **description claire** et **détaillée** de votre demande',
      "> - Des **captures d'écran** ou **une vidéo** montrant le souci",
      "> - Les messages d'erreur éventuels ?",
      '> - Ce que vous avez **déjà essayé** ?'
    ].join('\n')),
    text("⚠️ Merci de rester **respectueux** & **précis** dans vos messages afin d’**accélérer la résolution** !"),
    sep(),
    new SectionBuilder()
      .addTextDisplayComponents(text(resolvedBy ? `-# Marqué comme résolu par <@${resolvedBy}>` : '-# Merci pour votre patience !'))
      .setButtonAccessory(trash)
  ]);
}

const wait = ms => new Promise(r => setTimeout(r, ms));

async function sendPanel(thread) {
  const { forumId, helperRoleId } = settings();
  if (thread.parentId !== forumId) return;
  const payload = { ...panel(), allowedMentions: { roles: [helperRoleId] } };
  let msg;
  // Discord refuse l'envoi tant que le premier message du post n'est pas arrivé : on réessaie.
  for (let attempt = 1; !msg; attempt++) {
    try {
      msg = await thread.send(payload);
    } catch (e) {
      if (e.code !== 40058 || attempt >= 5) throw e;
      await wait(1500);
    }
  }
  await msg.pin().catch(e => console.warn('[support] épinglage impossible :', e.message));
}

const denied = i => i.reply(v2eph([text('Seuls les owners du bot et les helpers peuvent utiliser ce bouton.')]));

async function support_resolve(i) {
  if (!isAllowed(i)) return denied(i);
  await i.update({ ...panel(i.user.id), allowedMentions: { parse: [] } });
  const thread = i.channel;
  const changes = { locked: true, archived: true };
  // Ajoute le tag « Résolu » s'il existe dans le forum.
  const tag = thread.parent?.availableTags?.find(t => /r[ée]solu/i.test(t.name));
  if (tag) changes.appliedTags = [...new Set([tag.id, ...thread.appliedTags])].slice(0, 5);
  try {
    await thread.edit(changes);
  } catch (e) {
    console.warn('[support] fermeture impossible :', e.message);
    await i.followUp(v2eph([text("Je n'ai pas pu fermer le post. Donnez-moi la permission **Gérer les fils**.")]));
  }
}

async function support_delete(i) {
  if (!isAllowed(i)) return denied(i);
  await i.deferUpdate();
  await i.message.delete();
}

module.exports = { sendPanel, panel, support_resolve, support_delete };
