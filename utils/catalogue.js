const { StringSelectMenuBuilder } = require('discord.js');
const { text, sep, row, v2, v2eph } = require('./ui');
const S = require('./shop');

// Bots jamais mis en vitrine, même s'ils ont un prix (voir CLAUDE.md).
const EXCLUDED = new Set(['Raid', 'Dmall', 'Everyone', 'Boost']);

// [résumé du menu, description de la fiche]
const INFOS = {
  'Pack Complet': ['Plusieurs bots réunis à prix réduit', 'Les bots essentiels en une seule commande. Chaque bot devient un abonnement à part.'],
  'Gestion': ['Modération, tickets, soutien et plus', 'Le bot de gestion complet en commandes préfixe : modération, tickets, soutien et configuration du serveur.'],
  'Shield': ['Antiraid', 'Protection antiraid avec sanction réglable par module, whitelist, blacklist et permissions.'],
  'Sanction': ['Syndicats et sanctions', 'Permissions par niveaux, mutes, avertissements, absences et suivi des invitations. Prévu pour un seul serveur.'],
  'Blacklist': ['Bannissement sur tous vos serveurs', 'Blacklist appliquée à tous les serveurs où le bot est présent.'],
  'Giveaway': ['Concours et tirages', 'Giveaways avec fin anticipée, nouveau tirage et mise en pause.'],
  'Voice Master': ['Salons vocaux', 'Gestion des salons vocaux de votre serveur.'],
  'Stats': ['Statistiques du serveur', 'Statistiques en slash et en préfixe.'],
  'Rank': ['Rangs du staff', 'Donnez un rang en choisissant sa catégorie : montée, descente, rangs temporaires, accès par rôle, logs et liste du staff à jour.'],
  'Games': ['Mini-jeux dans les salons', 'Des parties qui arrivent toutes seules : le premier qui répond juste gagne des points. Classement, rôles de palier et vos propres questions.'],
  'Musique': ['Musique en vocal', 'Recherche, file d’attente, boucle, mélange et volume.'],
  'Musique V2': ['Musique en vocal, via Lavalink', 'Recherche ou lien, file d’attente, boucle, mélange et volume, avec Lavalink.'],
  'Manager': ['Revendez des bots', 'Votre propre manager pour donner et héberger les bots autorisés pour vos membres.'],
  'Coin': ['Bot coin', 'Bot coin avec commandes réparties par catégories dans l’aide.'],
};
const info = name => INFOS[name] || ['Bot Glow Bots', 'Contactez le support pour le détail des fonctions.'];

// Mêmes bots que /buybot, relus à chaque affichage.
const list = () => S.products().filter(n => !EXCLUDED.has(n)).slice(0, 25);

const offers = name => require('../config').durations
  .map(d => ({ ...d, price: S.price(name, d.months) }))
  .filter(d => d.price > 0);

function panel() {
  const names = list();
  const select = new StringSelectMenuBuilder()
    .setCustomId('cat_pick')
    .setPlaceholder('Choisissez un bot')
    .setDisabled(!names.length)
    .addOptions(names.length
      ? names.map(n => {
        const first = offers(n)[0];
        const price = first ? `${first.label} : ${S.fmt(first.price)} - ` : '';
        return { label: n, value: n, description: (price + info(n)[0]).slice(0, 100) };
      })
      : [{ label: 'Aucun bot disponible', value: 'none' }]);
  return v2([
    text('## Catalogue des bots'),
    sep(),
    text(`**${names.length}** offre${names.length > 1 ? 's' : ''} disponible${names.length > 1 ? 's' : ''}. Sélectionnez un bot dans le menu pour voir sa fiche et ses tarifs.`),
    row(select),
    sep(),
    text('-# La fiche s’affiche uniquement pour vous.')
  ]);
}

function sheet(name) {
  const rows = offers(name);
  const busy = !!S.maintenanceInfo();
  const pack = S.isPack(name) ? `\n\n**Contenu :** ${S.PACKS[name].bots.join(', ')}` : '';
  const parts = [
    text(`## ${name}`),
    sep(),
    text(info(name)[1] + pack),
    text(rows.map(d => `${d.label} : \`${S.fmt(d.price)}\``).join('\n') || '*Tarif indisponible.*')
  ];
  if (busy) parts.push(text('> **Maintenance en cours :** les achats sont temporairement suspendus.'));
  if (rows.length) parts.push(row(new StringSelectMenuBuilder()
    .setCustomId(`cat_add:${name}`)
    .setPlaceholder('Ajouter au panier : choisissez la durée')
    .setDisabled(busy)
    .addOptions(rows.map(d => ({ label: d.label, description: S.fmt(d.price), value: String(d.months) })))));
  return v2eph(parts);
}

module.exports = { list, offers, panel, sheet };
