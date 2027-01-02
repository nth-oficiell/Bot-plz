const { payload, COLORS, settings } = require('./core');
const { fiche, menu } = require('./kit');
const pages = require('./pages');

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
  return menu(`hlp_cat:${uid}`, 'Choisis un thème', [
    ['home', 'Accueil', 'Tous les thèmes'],
    ...ORDER.map(key => [key, CATS[key].label, CATS[key].desc]),
  ], active || 'home');
}

function renderHome(prefix, uid) {
  return fiche({
    title: 'Aide', sub: 'Choisis un thème dans le menu.',
    parts: [ORDER.map(key => `**${CATS[key].label} :** ${byCat(key).length} commandes`).join('\n'), `**Préfixe :** \`${prefix}\`\n\`${prefix}help <commande>\` Voir à quoi sert une commande`],
    rows: [categoryMenu(uid, 'home')],
    foot: FOOTER,
  });
}

// Une commande par ligne, 15 par page.
function renderCategory(prefix, uid, key, guild, page = 0) {
  if (!CATS[key]) return renderHome(prefix, uid);
  const t = pages.tranche(byCat(key), page);
  return fiche({
    title: CATS[key].label, sub: CATS[key].desc,
    parts: [[t.list.map(cmd => `\`${prefix}${cmd.name}${usageOf(cmd)}\` ${clipped(cmd.description, 70)}`).join('\n') || '*Aucune commande.*', pages.numero(t)].filter(Boolean).join('\n')],
    rows: [pages.nav(p => `hlp_page:${uid}:${key}:${p}`, t), categoryMenu(uid, key)],
    foot: `\`<x>\` obligatoire, \`[x]\` facultatif. Préfixe : \`${prefix}\`\n-# ${FOOTER}`,
  });
}

function renderCommand(prefix, uid, name, guild) {
  const cmd = getPrefixModule().get(name);
  if (!cmd) return renderHome(prefix, uid);
  const category = CATS[cmd.category] ? cmd.category : 'general';
  return fiche({
    title: `${prefix}${cmd.name}`, sub: cmd.description,
    parts: [`**Comment l’écrire :** \`${prefix}${cmd.name}${usageOf(cmd)}\`\n**Thème :** ${CATS[category].label}`],
    rows: [categoryMenu(uid, category)],
    foot: '`<x>` obligatoire, `[x]` facultatif',
  });
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('hlp_')) return false;
  const [head, uid, key, page] = cid.split(':');
  if (head !== 'hlp_cat' && head !== 'hlp_page') return false;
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
  const choice = head === 'hlp_page' ? key : interaction.values?.[0];
  const view = !choice || choice === 'home' || !CATS[choice]
    ? renderHome(prefix, uid)
    : renderCategory(prefix, uid, choice, interaction.guild, Number(page) || 0);
  await interaction.update(view);
  return true;
}

module.exports = { CATS, ORDER, renderHome, renderCategory, renderCommand, onInteraction };
