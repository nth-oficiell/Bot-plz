# Tribunal

Signalements en vocal, classement des agents, demandes de bannissement et fiches de preuves après chaque ban. Vendu caché : seulement avec `/add bot`.

## À faire en premier
1. Sur le portail Discord, dans « Bot », activer **Server Members Intent** et **Message Content Intent**.
2. Inviter le bot avec : voir les salons, envoyer des messages, joindre des fichiers, voir les anciens messages, **voir les logs du serveur**, **bannir**, expulser, exclure temporairement, déplacer et rendre muet les membres.
3. Placer le rôle du bot **au-dessus** des rôles qu’il doit pouvoir sanctionner.
4. Lancer `/setupall` (il faut aussi « Gérer les salons » et « Gérer les rôles ») : il montre son plan, puis crée les salons, les rôles, les réglages et les panneaux. Ce qui existe déjà est repris, et tout s’annule pendant une heure.
5. `/config` (ou le site) change chaque réglage, `/tribunal` dit ce qui manque.

## Commandes (`/` ou `T?`)
- `signaler <membre> [raison] [preuve]`, `signalements`, `agents [période]`, `debloquer <membre>`
- `ban <membre> [raison] [preuve]` : bannit, puis demande ce qui manque (raison, preuve)
- `demandeban <membre> <raison> [preuve]`, `fiche <numéro>`
- `dossier <membre>`, `tribunal`, `panneau <signalement|ban>`
- `setupall`, `config`, `noms` (renommer chaque commande), `help`

## Bon à savoir
- Chaque ban demande une raison et une preuve : `/ban` de ce bot, `+ban`, `-ban` ou `+bl` d’un autre bot, ou ban à la main. Sans salon des fiches, la fiche arrive là où la commande est tapée, sans débannissement automatique.
- Si l’auteur du ban ne voit pas le salon des fiches, le bot lui demande sa preuve là où il a tapé sa commande, avec un bouton.
- Une fiche non justifiée à temps (une raison et une preuve) débannit le membre, sauf si c’est coupé dans les réglages.
- Les juges ne jugent pas leur propre fiche (réglable). Les gérants et administrateurs sont toujours juges.
- Au-delà de 10 bans par minute d’une même personne, les suivants vont sur une seule fiche, sans débannissement automatique.
- Pour savoir qui a banni avec un autre bot, Tribunal lit la commande tapée juste avant : il doit voir le salon où elle est tapée.
- Preuves : images et vidéos de 10 Mo au plus, 10 par fiche, ou des liens (5 au plus).
