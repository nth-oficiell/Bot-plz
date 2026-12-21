// Modules sauvegardables (même ordre que le panneau de référence)
const MODULES = [
  { key: 'channels', label: 'Salons', description: 'Salons texte, vocaux, annonces, forums' },
  { key: 'settings', label: 'Paramètres', description: 'Nom, icône, vérification, AFK, notifications' },
  { key: 'categories', label: 'Catégories', description: 'Catégories et leurs permissions' },
  { key: 'roles', label: 'Rôles', description: 'Rôles, permissions et hiérarchie' },
  { key: 'members', label: 'Membres', description: 'Rôles de chaque membre' },
  { key: 'bans', label: 'Bannis', description: 'Liste des membres bannis' },
  { key: 'emojis', label: 'Émojis', description: 'Émojis personnalisés du serveur' },
  { key: 'stickers', label: 'Stickers', description: 'Stickers personnalisés du serveur' },
  { key: 'messages', label: 'Messages', description: 'Messages des salons et posts de forum' }
];

const KEYS = MODULES.map(m => m.key);
// Les anciennes sauvegardes (sans champ "modules") contiennent seulement ces trois modules
const DEFAULT_LEGACY = ['roles', 'categories', 'channels'];
const labelOf = key => MODULES.find(m => m.key === key)?.label || key;

module.exports = { MODULES, KEYS, DEFAULT_LEGACY, labelOf };
