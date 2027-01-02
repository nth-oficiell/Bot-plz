// EXEMPLE : tous les réglages du bot, décrits une seule fois (src/reglages.js les montre dans /config et sur le site).
module.exports = [
  {
    id: 'acces', title: 'Accès', desc: 'Qui peut régler le bot et qui fait partie de l’équipe.',
    fields: [
      { key: 'gerants', label: 'Rôles gérants', type: 'roles', max: 10, hint: 'Ils peuvent tout régler, comme les administrateurs.' },
      { key: 'equipe', label: 'Rôles de l’équipe', type: 'roles', max: 10 },
    ],
  },
  {
    id: 'essai', title: 'Essai', desc: 'Une partie pour essayer.', power: 'on',
    fields: [
      { key: 'on', label: 'Activé', type: 'bool', def: true },
      { key: 'salon', label: 'Salon', type: 'channel', need: true },
      { key: 'delai', label: 'Délai', type: 'number', def: 10, min: 1, max: 60, unit: 'min' },
      { key: 'phrase', label: 'Phrase', type: 'long', def: 'Bonjour', max: 300 },
      { key: 'style', label: 'Style', type: 'choice', def: 'a', ch: [['a', 'Clair'], ['b', 'Sombre']] },
    ],
  },
];
