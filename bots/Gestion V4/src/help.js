const {
  ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder
} = require('discord.js');
const { payload, COLORS, settings } = require('./core');

const CATS = {
  general: { label: 'Général', desc: 'Informations et membres' },
  config: { label: 'Config', desc: 'Réglages du serveur' },
  features: { label: 'Fonctions', desc: 'Tickets, vérification, suggestions' },
  levels: { label: 'Niveaux', desc: 'XP, classement et rôles de niveau' },
  moderation: { label: 'Modération', desc: 'Sanctions, salons, rôles' },
  salons: { label: 'Salons et rôles', desc: 'Salons, rôles et protections' },
  protection: { label: 'Protection du serveur', desc: 'Antiraid, antilink et whitelist' },
  logs: { label: 'Logs', desc: 'Salons de logs par type' },
  permission: { label: 'Permission', desc: 'Niveaux et accès aux commandes' },
  vocal: { label: 'Gestion des vocals', desc: 'Modération et vocaux temporaires' },
  giveaway: { label: 'Giveaway', desc: 'Lancer et gérer les giveaways' },
  messages: { label: 'Messages', desc: 'Dire, embed, sondage' },
  community: { label: 'Communauté', desc: 'Anniversaires, starboard, annonces, YouTube, bump' },
  utility: { label: 'Utilitaires', desc: 'Outils pratiques' },
  fun: { label: 'Fun', desc: 'Jeux et commandes amusantes' }
};
const ORDER = ['general', 'config', 'features', 'levels', 'moderation', 'salons', 'protection', 'logs', 'permission', 'vocal', 'giveaway', 'messages', 'community', 'utility', 'fun'];
const FOOTER = '© Glow Bots';

const getPrefixModule = () => require('./prefix');
const all = () => getPrefixModule().list();
const byCat = category => all().filter(c => c.category === category);
const clipped = (s, n = 45) => {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
};
const usageOf = cmd => (cmd.usage ? ` ${cmd.usage}` : '');

function categoryMenu(uid, active) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`hlp_cat:${uid}`)
    .setPlaceholder('Choisir une catégorie')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('Accueil')
        .setValue('home')
        .setDescription('Toutes les catégories')
        .setDefault(!active || active === 'home'),
      ...ORDER.map(key => new StringSelectMenuOptionBuilder()
        .setLabel(CATS[key].label)
        .setValue(key)
        .setDescription(CATS[key].desc)
        .setDefault(active === key))
    );
  return new ActionRowBuilder().addComponents(menu);
}

function renderHome(prefix, uid) {
  const cats = ORDER.map(key => `• **${CATS[key].label}** (${byCat(key).length})\n└ ${CATS[key].desc}`).join('\n');
  const body = `Choisis une catégorie dans le menu ci-dessous.\n\n${cats}\n\n-# • Préfixe actuel : \`${prefix}\``;
  return payload({
    title: 'Aide',
    body,
    color: COLORS.gray,
    rows: [categoryMenu(uid, 'home')],
    footer: FOOTER
  });
}

function renderCategory(prefix, uid, key, guild) {
  if (!CATS[key]) return renderHome(prefix, uid);
  const list = byCat(key);
  const blocks = list
    .map(cmd => `• \`${prefix}${cmd.name}${usageOf(cmd)}\`\n└ ${clipped(cmd.description)}`)
    .join('\n');
  const body = `${blocks}\n\n-# • Préfixe actuel : \`${prefix}\``;
  return payload({
    title: CATS[key].label,
    body,
    color: COLORS.gray,
    rows: [categoryMenu(uid, key)],
    footer: FOOTER
  });
}

function renderCommand(prefix, uid, name, guild) {
  const cmd = getPrefixModule().get(name);
  if (!cmd) return renderHome(prefix, uid);
  const category = CATS[cmd.category] ? cmd.category : 'general';
  const body = [
    cmd.description,
    '',
    `**Utilisation :** \`${prefix}${cmd.name}${usageOf(cmd)}\``,
    `**Catégorie :** ${CATS[category].label}`,
    '',
    `-# • Préfixe actuel : \`${prefix}\``
  ].join('\n');
  return payload({
    title: `${prefix}${cmd.name}`,
    body,
    color: COLORS.gray,
    rows: [categoryMenu(uid, category)],
    footer: FOOTER
  });
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('hlp_')) return false;
  const [head, uid] = cid.split(':');
  if (head !== 'hlp_cat') return false;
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
  const choice = interaction.values?.[0];
  const view = !choice || choice === 'home' || !CATS[choice]
    ? renderHome(prefix, uid)
    : renderCategory(prefix, uid, choice, interaction.guild);
  await interaction.update(view);
  return true;
}

module.exports = { CATS, ORDER, renderHome, renderCategory, renderCommand, onInteraction };
