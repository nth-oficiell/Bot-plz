// Tous les réglages du bot, décrits une seule fois (src/reglages.js les montre dans /config et sur le site).
const { GAMES, LEVELS } = require('./jeux');

const HOURS = [['non', 'Aucune'], ...Array.from({ length: 24 }, (_, h) => [String(h), `${h} h`])];
const level = (key, def) => ({ key, label: 'Niveau', type: 'choice', def: String(def), ch: [1, 2, 3].map(n => [String(n), LEVELS[n]]) });
const games = (id, title, desc, ids) => ({
  id, title, desc,
  fields: ids.flatMap(j => [{ key: `j_${j}`, label: GAMES[j].name, type: 'bool', def: true }, { ...level(`n_${j}`, GAMES[j].level), label: `Niveau : ${GAMES[j].name.toLowerCase()}` }]),
});
const num = (key, label, def, min, max, unit, hint) => ({ key, label, type: 'number', def, min, max, unit, hint });
const text = (key, label, def, max, hint) => ({ key, label, type: 'text', def, max, hint });

module.exports = [
  {
    id: 'parties', title: 'Parties', desc: 'Les salons et le rythme des parties.', power: 'on',
    fields: [
      { key: 'on', label: 'Parties automatiques', type: 'bool', def: true },
      { key: 'salons', label: 'Salons', type: 'channels', need: true, max: 10, hint: 'Les parties arrivent dans ces salons.' },
      num('min', 'Attente la plus courte', 5, 1, 1440, 'min', 'La même valeur dans les deux attentes : un rythme fixe.'),
      num('max', 'Attente la plus longue', 10, 1, 1440, 'min', 'La même valeur dans les deux attentes : un rythme fixe.'),
      num('messages', 'Messages avant une partie', 5, 0, 500, '', 'Depuis la dernière partie. 0 : le salon peut être vide.'),
      num('personnes', 'Personnes différentes', 2, 1, 50, '', 'Qui ont écrit depuis la dernière partie.'),
      num('pause', 'Pause après des parties sans message', 3, 0, 50, '', 'Le bot attend alors que quelqu’un écrive. 0 : jamais de pause.'),
      num('duree', 'Durée d’une partie', 60, 20, 600, 's'),
      { key: 'silenceDe', label: 'Silence à partir de', type: 'choice', def: 'non', ch: HOURS, hint: 'Heure de Paris.' },
      { key: 'silenceA', label: 'Silence jusqu’à', type: 'choice', def: 'non', ch: HOURS, hint: 'Heure de Paris.' },
    ],
  },
  games('mots', 'Jeux de mots', 'Les jeux affichés en image.', ['lettres', 'phrase', 'envers', 'trous']),
  games('savoir', 'Jeux de savoir', 'Capitales, drapeaux, culture et calcul.', ['capitales', 'drapeaux', 'culture', 'calcul']),
  games('devinettes', 'Devinettes', 'Une question et deux indices.', ['films', 'jeuxvideo', 'objets']),
  {
    id: 'miennes', title: 'Questions du serveur', desc: 'Les questions ajoutées avec la commande des questions.',
    fields: [
      { key: 'source', label: 'Questions jouées', type: 'choice', def: 'tout', ch: [['tout', 'Les miennes et celles du bot'], ['miennes', 'Seulement les miennes'], ['bot', 'Celles du bot']] },
      level('n_perso', 2),
    ],
  },
  {
    id: 'points', title: 'Réponses et points', desc: 'Les points d’une bonne réponse, les bonus et les petites fautes.',
    fields: [
      num('facile', 'Points d’un jeu facile', 1, 0, 100, 'pts'),
      num('moyen', 'Points d’un jeu moyen', 2, 0, 100, 'pts'),
      num('difficile', 'Points d’un jeu difficile', 3, 0, 100, 'pts'),
      text('mot', 'Mot du statut', '', 30, 'Avec « palais », il faut /palais dans son statut. Vide : pas de bonus.'),
      num('bonus', 'Bonus de statut', 1, 0, 100, 'pts'),
      num('vite', 'Bonus de rapidité sous', 0, 0, 600, 's', 'Un point de plus si la réponse arrive avant. 0 : coupé.'),
      { key: 'faute', label: 'Petite faute acceptée', type: 'bool', def: true, hint: 'Pour les réponses de 6 lettres et plus.' },
    ],
  },
  {
    id: 'recompenses', title: 'Récompenses', desc: 'Le premier de la semaine et le podium. Les rôles de palier ont leur commande.',
    fields: [
      { key: 'topRole', label: 'Rôle du premier de la semaine', type: 'role' },
      { key: 'annonce', label: 'Annoncer le podium de la semaine', type: 'bool', def: false },
      { key: 'salonAnnonce', label: 'Salon du podium', type: 'channel', hint: 'Sans choix : le premier salon des parties.' },
      { key: 'remise', label: 'Points remis à zéro chaque semaine', type: 'bool', def: false },
    ],
  },
  {
    id: 'acces', title: 'Accès', desc: 'Qui peut régler le bot et lancer une partie.',
    fields: [
      { key: 'gerants', label: 'Rôles gérants', type: 'roles', max: 10, hint: 'Ils peuvent tout régler, comme les administrateurs.' },
      { key: 'equipe', label: 'Rôles de l’équipe', type: 'roles', max: 10, hint: 'Ils peuvent lancer et arrêter une partie.' },
      { key: 'ouvert', label: 'Tout le monde peut lancer une partie', type: 'bool', def: false },
      num('delaiJouer', 'Attente entre deux parties lancées', 60, 0, 3600, 's', 'Pour les membres hors de l’équipe.'),
    ],
  },
  {
    id: 'textes', title: 'Textes', desc: 'Les mots affichés par le bot. {serveur} est remplacé par le nom du serveur, {mot} par le mot du statut.',
    fields: [
      text('nom', 'Nom du jeu', 'Games', 40),
      text('bas', 'Phrase du bas', 'Réponds le plus vite possible', 100),
      text('titreGagne', 'Titre d’une victoire', 'Bonne réponse !', 60),
      text('titreFin', 'Titre sans gagnant', 'Partie terminée', 60),
      text('titreIndice', 'Titre d’un indice', 'Indice', 40),
      text('rumeurs', 'Phrase sur le bonus', 'Les rumeurs disent que /{mot} dans ton statut ferait gagner un bonus…', 200),
      text('consigne', 'Consigne sur l’image', '', 80, 'Vide : la consigne de chaque jeu.'),
      { key: 'image', label: 'Image de fond', type: 'image', hint: 'Lien d’une image envoyée sur Discord. Vide : la bannière du serveur.' },
    ],
  },
];
