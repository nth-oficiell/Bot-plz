const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder
} = require('discord.js');
const { payload, COLORS, settings } = require('./core');

const CATS = {
  general: { label: 'Général' },
  owner: { label: 'Owner' },
  config: { label: 'Config' },
  features: { label: 'Fonctions' },
  moderation: { label: 'Modération' },
  messages: { label: 'Messages' },
  utility: { label: 'Utilitaires' }
};
const ORDER = ['general', 'owner', 'config', 'features', 'moderation', 'messages', 'utility'];
const PAGE_SIZE = 10;
const FOOTER = 'NexStudio';

const getPrefixModule = () => require('./prefix');
const clip = (s, n = 100) => {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
};
const all = () => getPrefixModule().list();
const byCat = category => all().filter(c => c.category === category);
const pageCount = list => Math.max(1, Math.ceil(list.length / PAGE_SIZE));

function categorySelect(uid, selected) {
  const menu = new StringSelectMenuBuilder().setCustomId(`hlp_cat:${uid}`).setPlaceholder('Catégorie');
  menu.addOptions(new StringSelectMenuOptionBuilder().setLabel('Accueil').setValue('home').setDefault(!selected || selected === 'home'));
  for (const key of ORDER) {
    menu.addOptions(new StringSelectMenuOptionBuilder().setLabel(CATS[key].label).setValue(key).setDefault(selected === key));
  }
  return new ActionRowBuilder().addComponents(menu);
}

function commandSelect(prefix, uid, category, page, selectedName = '') {
  const list = byCat(category);
  const total = pageCount(list);
  const safePage = Math.min(Math.max(0, page), total - 1);
  const chunk = list.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`hlp_cmd:${uid}:${safePage}`)
    .setPlaceholder(total > 1 ? `Commandes ${safePage + 1}/${total}` : 'Choisir une commande');
  for (const cmd of chunk) {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel(clip(`${prefix}${cmd.name}`, 100))
      .setValue(cmd.name);
    if (selectedName === cmd.name) opt.setDefault(true);
    menu.addOptions(opt);
  }
  return new ActionRowBuilder().addComponents(menu);
}

function pageRow(uid, category, page) {
  const total = pageCount(byCat(category));
  if (total <= 1) return null;
  const safePage = Math.min(Math.max(0, page), total - 1);
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hlp_page:${uid}:${category}:${safePage - 1}`).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(safePage <= 0),
    new ButtonBuilder().setCustomId(`hlp_page:${uid}:${category}:${safePage + 1}`).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(safePage >= total - 1)
  );
}

function renderHome(prefix, uid) {
  return payload({
    title: 'Aide',
    body: `**${all().length} commandes** · Préfixe \`${prefix}\``,
    color: COLORS.gray,
    rows: [categorySelect(uid, 'home')],
    footer: FOOTER
  });
}

function renderCategory(prefix, uid, key, guild, page = 0) {
  if (!CATS[key]) return renderHome(prefix, uid);
  const list = byCat(key);
  const total = pageCount(list);
  const safePage = Math.min(Math.max(0, page), total - 1);
  const rows = [categorySelect(uid, key), commandSelect(prefix, uid, key, safePage)];
  const nav = pageRow(uid, key, safePage);
  if (nav) rows.push(nav);
  return payload({
    title: `${CATS[key].label} · ${list.length}`,
    color: COLORS.gray,
    rows,
    footer: FOOTER
  });
}

function renderCommand(prefix, uid, name, guild) {
  const cmd = getPrefixModule().get(name);
  if (!cmd) return renderHome(prefix, uid);
  const category = CATS[cmd.category] ? cmd.category : 'general';
  const list = byCat(category);
  const index = Math.max(0, list.findIndex(c => c.name === cmd.name));
  const page = Math.floor(index / PAGE_SIZE);
  const access = cmd.rootOnly ? 'Owner principal'
    : cmd.ownerOnly ? 'Owner'
      : cmd.buyerOnly ? 'Owner / buyer'
        : cmd.perms?.length ? 'Permission requise' : null;
  const body = [
    cmd.description,
    cmd.usage ? `Utilisation : \`${prefix}${cmd.name}${cmd.usage ? ' ' + cmd.usage : ''}\`` : null,
    access ? `Accès : ${access}` : null
  ].filter(Boolean).join('\n');
  const rows = [categorySelect(uid, category), commandSelect(prefix, uid, category, page, cmd.name)];
  const nav = pageRow(uid, category, page);
  if (nav) rows.push(nav);
  return payload({
    title: `${prefix}${cmd.name}`,
    body,
    color: COLORS.gray,
    rows,
    footer: FOOTER
  });
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('hlp_')) return false;
  const [head, uid, arg] = cid.split(':');
  if (!['hlp_cat', 'hlp_cmd', 'hlp_page'].includes(head)) return false;
  if (interaction.user.id !== uid) {
    await interaction.reply(payload({
      title: 'Accès refusé',
      body: "Panneau d'un autre membre.",
      color: COLORS.gray,
      ephemeral: true
    }));
    return true;
  }
  const prefix = settings.getPrefix(interaction.guildId || interaction.guild?.id);
  let view;
  if (head === 'hlp_cat') {
    const value = interaction.values?.[0];
    view = !value || value === 'home' || !CATS[value]
      ? renderHome(prefix, uid)
      : renderCategory(prefix, uid, value, interaction.guild, 0);
  } else if (head === 'hlp_cmd') {
    view = renderCommand(prefix, uid, interaction.values?.[0], interaction.guild);
  } else {
    view = renderCategory(prefix, uid, arg, interaction.guild, Number(interaction.customId.split(':')[3]) || 0);
  }
  await interaction.update(view);
  return true;
}

module.exports = { CATS, ORDER, renderHome, renderCategory, renderCommand, onInteraction };
