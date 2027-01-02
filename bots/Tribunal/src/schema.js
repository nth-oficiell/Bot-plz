// Tous les réglages du bot, décrits une seule fois (src/reglages.js les montre dans /config et sur le site).
const GROUPE = 'Tribunal';

module.exports = [
  {
    id: 'acces', title: 'Accès', group: GROUPE, desc: 'Qui règle le bot et qui traite les signalements et les demandes.',
    fields: [
      { key: 'gerants', label: 'Rôles gérants', type: 'roles', max: 10, hint: 'Ils peuvent tout régler et juger, comme les administrateurs.' },
      { key: 'equipe', label: 'Rôles de l’équipe', type: 'roles', max: 10, hint: 'Les agents : ils traitent les signalements.' },
      { key: 'equipe_sanctionne', label: 'L’équipe peut sanctionner avec le bot', type: 'bool', def: false, hint: 'Sinon, il faut la permission Discord de la sanction.' },
    ],
  },
  {
    id: 'signalement', title: 'Signalement vocal', group: GROUPE, desc: 'Les membres signalent, l’équipe traite.', power: 'sig_on',
    fields: [
      { key: 'sig_on', label: 'Activé', type: 'bool', def: true },
      { key: 'sig_salon', label: 'Salon des signalements', type: 'channel', need: true },
      { key: 'sig_ping', label: 'Rôles à mentionner', type: 'roles', max: 5 },
      { key: 'sig_vocal', label: 'Membre signalé en vocal obligatoire', type: 'bool', def: true },
      { key: 'sig_raison', label: 'Raison obligatoire', type: 'bool', def: false },
      { key: 'sig_delai', label: 'Délai entre deux signalements', type: 'number', def: 5, min: 0, max: 1440, unit: 'min' },
      { key: 'sig_trolls', label: 'Trolls avant blocage', type: 'number', def: 3, min: 0, max: 50, hint: '0 : personne n’est bloqué.' },
      { key: 'sig_blocage', label: 'Durée du blocage', type: 'number', def: 24, min: 1, max: 8760, unit: 'h' },
      { key: 'sig_relance', label: 'Relance si personne ne traite', type: 'number', def: 0, min: 0, max: 1440, unit: 'min', hint: '0 : jamais.' },
      { key: 'sig_mp', label: 'Prévenir en privé la personne qui a signalé', type: 'bool', def: true },
    ],
  },
  {
    id: 'invitation', title: 'Invitation en vocal', group: GROUPE, desc: 'Un bouton « Signaler » dans le chat des vocaux choisis.', power: 'inv_on',
    fields: [
      { key: 'inv_on', label: 'Activée', type: 'bool', def: false },
      { key: 'inv_salons', label: 'Vocaux concernés', type: 'channels', kinds: 'voice', max: 25, need: true },
      { key: 'inv_delai', label: 'Pas deux invitations à la même personne avant', type: 'number', def: 10, min: 0, max: 1440, unit: 'min' },
    ],
  },
  {
    id: 'classement', title: 'Classement des agents', group: GROUPE, desc: 'Une image mise à jour toute seule.', power: 'cls_on',
    fields: [
      { key: 'cls_on', label: 'Activé', type: 'bool', def: true },
      { key: 'cls_salon', label: 'Salon du classement', type: 'channel', need: true },
      { key: 'cls_periode', label: 'Période', type: 'choice', def: 'mois', ch: [['semaine', '7 derniers jours'], ['mois', '30 derniers jours'], ['toujours', 'Depuis le début']] },
    ],
  },
  {
    id: 'demandes', title: 'Demandes de bannissement', group: GROUPE, desc: 'L’équipe demande, quelqu’un d’autre décide.', power: 'dem_on',
    fields: [
      { key: 'dem_on', label: 'Activées', type: 'bool', def: true },
      { key: 'dem_salon', label: 'Salon des demandes', type: 'channel', need: true },
      { key: 'dem_ping', label: 'Rôles à mentionner', type: 'roles', max: 5 },
      { key: 'dem_mp', label: 'Prévenir en privé la personne qui demande', type: 'bool', def: true },
      { key: 'dem_soi', label: 'On peut accepter sa propre demande', type: 'bool', def: false },
    ],
  },
  {
    id: 'fiches', title: 'Fiches de preuves', group: GROUPE, desc: 'Après chaque ban, une fiche à justifier.', power: 'fic_on',
    fields: [
      { key: 'fic_on', label: 'Activées', type: 'bool', def: true },
      { key: 'fic_salon', label: 'Salon des fiches', type: 'channel', need: true },
      { key: 'fic_juges', label: 'Rôles des juges', type: 'roles', max: 10, hint: 'Les gérants sont toujours juges.' },
      { key: 'fic_delai', label: 'Temps pour justifier', type: 'number', def: 60, min: 0, max: 10080, unit: 'min', hint: '0 : pas de limite.' },
      { key: 'fic_deban', label: 'Débannir si le temps est dépassé', type: 'bool', def: true, hint: 'Sinon, un rappel seulement.' },
      { key: 'fic_rappel', label: 'Rappel à mi-temps', type: 'bool', def: true },
      { key: 'fic_refus_deban', label: 'Débannir si un juge ne valide pas', type: 'bool', def: true },
      { key: 'fic_soi', label: 'Un juge peut valider sa propre fiche', type: 'bool', def: false },
      { key: 'fic_ignores', label: 'Rôles sans fiche', type: 'roles', max: 20, hint: 'Les bans faits par ces rôles (personnes ou bots) ne font pas de fiche.' },
      { key: 'fic_ignores_ids', label: 'Personnes et bots sans fiche (ID)', type: 'long', max: 600, hint: 'Leurs identifiants, séparés par des espaces.' },
    ],
  },
  {
    id: 'textes', title: 'Textes', group: GROUPE, desc: 'Les noms et les textes montrés. {serveur} et {membre} sont remplacés.',
    fields: [
      { key: 't_tribunal', label: 'Nom du tribunal', type: 'text', max: 80, def: 'Tribunal de {serveur}' },
      { key: 't_fiche', label: 'Titre des fiches', type: 'text', max: 80, def: 'Ajout à la banlist' },
      { key: 't_sous', label: 'Texte sous le titre des fiches', type: 'long', max: 300, def: '' },
      { key: 't_image', label: 'Image des fiches', type: 'image' },
      { key: 't_pied', label: 'Petit texte en bas des cartes', type: 'text', max: 60, def: '' },
    ],
  },
  {
    id: 'cartes', title: 'Cartes des signalements', group: GROUPE, desc: 'La couleur et le titre de la carte selon son état.',
    fields: [
      { key: 'couleur', label: 'Couleur des cartes', type: 'choice', def: 'etat', ch: [['etat', 'Selon l’état'], ['neutre', 'Toujours neutre']] },
      { key: 't_attente', label: 'Titre en attente', type: 'text', max: 40, def: 'Signalement à traiter' },
      { key: 't_traite', label: 'Titre traité', type: 'text', max: 40, def: 'Signalement traité' },
      { key: 't_refuse', label: 'Titre refusé', type: 'text', max: 40, def: 'Signalement refusé' },
      { key: 't_troll', label: 'Titre troll', type: 'text', max: 40, def: 'Signalement troll' },
      { key: 't_sanction', label: 'Titre sanctionné', type: 'text', max: 40, def: 'Membre sanctionné' },
    ],
  },
];
