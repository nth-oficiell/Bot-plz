const {
  ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder
} = require('discord.js');
const { payload, COLORS, settings } = require('./core');

const CATS = {
  general: { label: 'Général', emoji: '📊', desc: 'Informations sur le serveur, les membres et le bot' },
  owner: { label: 'Owner / Buyer', emoji: '👑', desc: 'Préfixe, owners, buyers, maintenance et sauvegarde' },
  config: { label: 'Configuration', emoji: '⚙️', desc: 'Logs, autoroles, automod, bienvenue, soutien, honeypot, container' },
  features: { label: 'Fonctionnalités', emoji: '🧩', desc: 'Tickets, vérification, rôles par réaction, suggestions, invitations' },
  moderation: { label: 'Modération', emoji: '🛡️', desc: 'Sanctions, purges, salons, rôles et vocal' },
  messages: { label: 'Messages', emoji: '💬', desc: 'Dire, embed, annonce, sondage, épingler, sujet, renommer' },
  utility: { label: 'Utilitaires', emoji: '🧰', desc: 'Calculatrice, rappels, AFK, salons, rôles, mot de passe' }
};
const ORDER = ['general', 'owner', 'config', 'features', 'moderation', 'messages', 'utility'];
const BRAND = 'NexStudio • Aide Gestion V4';

const getPrefixModule = () => require('./prefix');
const clip = (s, n = 100) => {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
};
const all = () => getPrefixModule().list();
const byCat = category => all().filter(c => c.category === category);

function categorySelect(uid, selected, prefix) {
  const menu = new StringSelectMenuBuilder().setCustomId(`hlp_cat:${uid}`).setPlaceholder('Choisir une catégorie');
  menu.addOptions(new StringSelectMenuOptionBuilder()
    .setLabel('Accueil')
    .setValue('home')
    .setDescription(`Vue d'ensemble des 178 commandes`)
    .setEmoji('🏠')
    .setDefault(!selected || selected === 'home'));
  for (const key of ORDER) {
    const meta = CATS[key];
    const count = byCat(key).length;
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel(`${meta.label} · ${count} commandes`)
      .setValue(key)
      .setDescription(clip(meta.desc))
      .setEmoji(meta.emoji)
      .setDefault(selected === key);
    menu.addOptions(opt);
  }
  return new ActionRowBuilder().addComponents(menu);
}

function commandSelects(uid, category, selectedName, prefix) {
  const list = byCat(category);
  if (!list.length) return [];
  const chunks = [];
  for (let n = 0; n < list.length; n += 25) chunks.push(list.slice(n, n + 25));
  return chunks.map((chunk, page) => {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(chunks.length > 1 ? `hlp_cmd:${uid}:${page}` : `hlp_cmd:${uid}`)
      .setPlaceholder(chunks.length > 1 ? `Commandes ${page * 25 + 1} à ${page * 25 + chunk.length}` : 'Ouvrir une commande');
    for (const cmd of chunk) {
      const opt = new StringSelectMenuOptionBuilder()
        .setLabel(clip(`${prefix}${cmd.name}`, 100))
        .setValue(cmd.name)
        .setDescription(clip(cmd.description));
      if (selectedName === cmd.name) opt.setDefault(true);
      menu.addOptions(opt);
    }
    return new ActionRowBuilder().addComponents(menu);
  });
}

function renderHome(prefix, uid, guild) {
  const commands = all();
  const counts = ORDER.map(key => `${CATS[key].emoji} **${CATS[key].label}** · ${byCat(key).length} commandes`).join('\n');
  const body = [
    `**${commands.length} commandes** disponibles avec le préfixe \`${prefix}\`.`,
    '',
    counts,
    '',
    `-# Sélectionne une catégorie ci-dessous pour voir ses commandes.`,
    `-# Aide directe : \`${prefix}help <commande>\` ou \`${prefix}help <catégorie>\`.`
  ].join('\n');
  return payload({
    title: '📚 Centre d\'aide • Gestion V4',
    body,
    color: COLORS.gray,
    rows: [categorySelect(uid, 'home', prefix)],
    footer: `${BRAND} • Préfixe ${prefix}`
  });
}

function renderCategory(prefix, uid, key, guild) {
  if (!CATS[key]) return renderHome(prefix, uid, guild);
  const list = byCat(key);
  let body = '';
  let cut = false;
  for (const cmd of list) {
    const line = `\`${prefix}${cmd.name}\` — ${clip(cmd.description, 75)}`;
    if (body.length + line.length + 1 > 3500) { cut = true; break; }
    body += (body ? '\n' : '') + line;
  }
  if (cut) body += '\n-# … Utilise le sélecteur ci-dessous pour ouvrir une commande.';
  return payload({
    title: `${CATS[key].emoji} ${CATS[key].label} · ${list.length} commandes`,
    body: body || '*Aucune commande dans cette catégorie.*',
    color: COLORS.gray,
    rows: [categorySelect(uid, key, prefix), ...commandSelects(uid, key, '', prefix)],
    footer: `${BRAND} • Préfixe ${prefix}`
  });
}

function renderCommand(prefix, uid, name, guild) {
  const cmd = getPrefixModule().get(name);
  if (!cmd) return renderHome(prefix, uid, guild);
  const meta = CATS[cmd.category] || { label: cmd.category, emoji: '📌' };
  const access = cmd.rootOnly ? 'Propriétaire principal du bot'
    : cmd.ownerOnly ? 'Propriétaire du bot'
      : cmd.buyerOnly ? 'Owners et buyers du bot'
        : cmd.perms?.length ? 'Permission Discord requise (ou owner/buyer)' : 'Tout le monde';
  const lines = [
    `**Commande :** \`${prefix}${cmd.name}\``,
    `**Description :** ${cmd.description}`,
    `**Catégorie :** ${meta.emoji} ${meta.label}`,
    cmd.usage ? `**Utilisation :** \`${prefix}${cmd.name}${cmd.usage ? ' ' + cmd.usage : ''}\`` : null,
    `**Accès :** ${access}`
  ].filter(Boolean).join('\n');
  return payload({
    title: `📖 ${prefix}${cmd.name}`,
    body: `${lines}\n\n-# Choisis une autre commande ou une catégorie dans les sélecteurs ci-dessous.`,
    color: COLORS.gray,
    rows: [categorySelect(uid, cmd.category, prefix), ...commandSelects(uid, cmd.category, cmd.name, prefix)],
    footer: `${BRAND} • Préfixe ${prefix}`
  });
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('hlp_')) return false;
  const [head, uid] = cid.split(':');
  if (!['hlp_cat', 'hlp_cmd'].includes(head)) return false;
  if (interaction.user.id !== uid) {
    await interaction.reply(payload({
      title: '❌ Accès refusé',
      body: "Ce panneau ne t'appartient pas. Lance `help` toi-même pour ouvrir le tien.",
      color: COLORS.gray,
      ephemeral: true
    }));
    return true;
  }
  const prefix = settings.getPrefix(interaction.guildId || interaction.guild?.id);
  const value = interaction.values?.[0];
  let view;
  if (head === 'hlp_cat') {
    view = !value || value === 'home' || !CATS[value]
      ? renderHome(prefix, uid, interaction.guild)
      : renderCategory(prefix, uid, value, interaction.guild);
  } else {
    view = renderCommand(prefix, uid, value, interaction.guild);
  }
  await interaction.update(view);
  return true;
}

module.exports = { CATS, ORDER, renderHome, renderCategory, renderCommand, onInteraction };
