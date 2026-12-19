const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const { payload, COLORS, settings } = require('./core');

const CATS = {
  general: { label: 'Général', desc: 'Informations sur le serveur, les membres et le bot' },
  owner: { label: 'Owner', desc: 'Préfixe, owners, buyers, maintenance et sauvegarde' },
  config: { label: 'Config', desc: 'Logs, autorole, automod, bienvenue et panneaux de configuration' },
  features: { label: 'Fonctions', desc: 'Tickets, vérification, réactions, suggestions et invitations' },
  moderation: { label: 'Modération', desc: 'Sanctions, purges, salons, rôles et vocal' },
  messages: { label: 'Messages', desc: 'Dire, embed, annonce, sondage, épingler, sujet, renommer' },
  utility: { label: 'Utilitaires', desc: 'Calculatrice, rappels, AFK, salons, rôles et mot de passe' }
};
const ORDER = ['general', 'owner', 'config', 'features', 'moderation', 'messages', 'utility'];
const PAGE_SIZE = 7;
const FOOTER = '© NexStudio';

const getPrefixModule = () => require('./prefix');
const all = () => getPrefixModule().list();
const byCat = category => all().filter(c => c.category === category);
const pageCount = list => Math.max(1, Math.ceil(list.length / PAGE_SIZE));

function categoryRows(uid, active) {
  const chunks = [ORDER.slice(0, 4), ORDER.slice(4)];
  return chunks.map(chunk => new ActionRowBuilder().addComponents(
    chunk.map(key => new ButtonBuilder()
      .setCustomId(`hlp_cat:${uid}:${key}`)
      .setLabel(CATS[key].label)
      .setStyle(active === key ? ButtonStyle.Primary : ButtonStyle.Secondary))
  ));
}

function pageRow(uid, category, page, total) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hlp_page:${uid}:${category}:${page - 1}`).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
    new ButtonBuilder().setCustomId(`hlp_page:${uid}:${category}:${page}`).setLabel(`Page ${page + 1}/${total}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`hlp_page:${uid}:${category}:${page + 1}`).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(page >= total - 1)
  );
}

function renderHome(prefix, uid) {
  const commands = all();
  const categories = ORDER.map(key => `**${CATS[key].label}** · ${byCat(key).length} commandes\n${CATS[key].desc}`).join('\n\n');
  const body = [
    `Préfixe actuel : \`${prefix}\``,
    `Commandes visibles : **${commands.length}**`,
    '',
    '*Les paramètres entre **`<>`** sont obligatoires, ceux entre **`[]`** sont facultatifs.*',
    '',
    categories
  ].join('\n');
  return payload({
    title: 'Aide',
    body,
    color: COLORS.gray,
    rows: categoryRows(uid, null),
    footer: FOOTER
  });
}

function renderCategory(prefix, uid, key, guild, page = 0) {
  if (!CATS[key]) return renderHome(prefix, uid);
  const list = byCat(key);
  const total = pageCount(list);
  const safePage = Math.min(Math.max(0, page), total - 1);
  const chunk = list.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const head = [
    `Préfixe actuel : \`${prefix}\``,
    `Commandes visibles : **${all().length}**`,
    `Dans cette page : **${chunk.length}**`,
    ''
  ].join('\n');
  let blocks = '';
  for (const cmd of chunk) {
    const block = `**\`${prefix}${cmd.name}${cmd.usage ? ' ' + cmd.usage : ''}\`**\n${cmd.description}`;
    if (blocks.length + block.length + 2 > 3400) break;
    blocks += (blocks ? '\n\n' : '') + block;
  }
  return payload({
    title: `Aide · ${CATS[key].label}`,
    body: `${head}${blocks}`,
    color: COLORS.gray,
    rows: [...categoryRows(uid, key), pageRow(uid, key, safePage, total)],
    footer: FOOTER
  });
}

function renderCommand(prefix, uid, name, guild) {
  const cmd = getPrefixModule().get(name);
  if (!cmd) return renderHome(prefix, uid);
  const category = CATS[cmd.category] ? cmd.category : 'general';
  const list = byCat(category);
  const index = Math.max(0, list.findIndex(c => c.name === cmd.name));
  return renderCategory(prefix, uid, category, guild, Math.floor(index / PAGE_SIZE));
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('hlp_')) return false;
  const [head, uid, cat, pageArg] = cid.split(':');
  if (!['hlp_cat', 'hlp_page'].includes(head)) return false;
  if (interaction.user.id !== uid) {
    await interaction.reply(payload({
      title: 'Accès refusé',
      body: "Ce panneau ne t'appartient pas, lance la commande toi-même.",
      color: COLORS.gray,
      ephemeral: true
    }));
    return true;
  }
  const prefix = settings.getPrefix(interaction.guildId || interaction.guild?.id);
  let view;
  if (head === 'hlp_cat') {
    view = !cat || cat === 'home' || !CATS[cat]
      ? renderHome(prefix, uid)
      : renderCategory(prefix, uid, cat, interaction.guild, 0);
  } else {
    view = renderCategory(prefix, uid, cat, interaction.guild, Number(pageArg) || 0);
  }
  await interaction.update(view);
  return true;
}

module.exports = { CATS, ORDER, renderHome, renderCategory, renderCommand, onInteraction };
