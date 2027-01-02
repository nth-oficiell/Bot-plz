# Stats

Bot de statistiques en Components V2, containers sans couleur, emojis perso ajoutés par le manager. Préfixe `S?` (modifiable dans `config.js`, champ `prefix`).

Toutes les commandes existent en slash et en préfixe. La liste complète est dans `src/cmds.js` et dans `S?help`.

- Statistiques : `S?u` (/stats, en image), `S?p` (/profile), `S?act` (/activity), `S?hist` (/historique), `S?rec` (/records), `S?prog` (/progression), `S?recap` (/recap), `S?wrapped` (/wrapped)
- Classements : `S?t` (/top, en image), `S?lb` (/leaderboard)
- Social : `S?vs` (/compare), `S?fl` (/flammes), `S?pair` (/duo), `S?amis` (/friends)
- Serveur : `S?s` (/serveur, en image), `S?members` (/members, en image), `S?c` (/channel), `S?tc` (/topchannels), `S?tr` (/toproles), `S?live` (/lives), `S?fond` (/fond, fond des images : pièce jointe, couleur, bannière ou `reset`, réservé à « Gérer le serveur »)
- Aide : `S?help` (/help)

Seule la personne qui a lancé une commande peut se servir de ses boutons et menus.
Données dans `data/stats.json` : 90 jours au détail, 2 ans par mois, cumuls depuis le début.
