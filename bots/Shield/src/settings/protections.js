// Les protections du serveur (anciennement +secur du bot Gestion).
const FLAGS = [
  ['antibot', 'Antibot', 'Un bot ajouté par quelqu’un qui n’est pas de confiance est expulsé'],
  ['antiadmin', 'Antiadmin', 'Personne d’autre ne donne la permission Administrateur'],
  ['antiban', 'Antiban', 'Un bannissement non autorisé est annulé'],
  ['antichannelcreate', 'Antichannel create', 'Un salon créé est supprimé'],
  ['antichanneldelete', 'Antichannel delete', 'Un salon supprimé est recréé'],
  ['antichannelupdate', 'Antichannel update', 'Un salon modifié est remis comme avant'],
  ['antirolecreate', 'Antirole create', 'Un rôle créé est supprimé'],
  ['antiroledelete', 'Antirole delete', 'Un rôle supprimé est recréé'],
  ['antiroleupdate', 'Antirole update', 'Un rôle modifié est remis comme avant'],
  ['antiupdate', 'Anti update', 'Les réglages du serveur sont remis comme avant'],
  ['antidown', 'Anti down', 'Les rôles retirés à un membre de confiance sont rendus'],
  ['antieveryone', 'Anti everyone', 'Les @everyone et @here sont effacés'],
  ['antiwebhook', 'Anti webhook', 'Un webhook créé est supprimé'],
];
const LABELS = { ...Object.fromEntries(FLAGS.map(([k, label]) => [k, label])), antilink: 'Antilink', antiscam: 'Antiscam' };
const PUNISHMENTS = { derank: 'Derank', kick: 'Kick', ban: 'Ban' };
const LINK_MODES = { off: 'Désactivé', invite: 'Invitations de serveurs', all: 'Tous les liens' };

module.exports = { FLAGS, LABELS, PUNISHMENTS, LINK_MODES };
