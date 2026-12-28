const reglages = require('../src/reglages');
const annonces = require('../src/annonces');

// Un rôle supprimé du serveur sort des catégories et des accès.
module.exports = { name: 'roleDelete', execute(role) { if (reglages.forgetRole(role.guild.id, role.id)) annonces.refresh(role.guild); } };
