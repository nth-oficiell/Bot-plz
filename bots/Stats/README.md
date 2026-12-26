# Stats (produit du manager)

Statistiques de messages et de vocal, présentées en images dans des containers (Components V2), sans couleur ni emoji.

Préfixe par défaut : `S?` (sans tenir compte des majuscules), modifiable avec `@bot prefix <nouveau>`.

- `S?u [membre]` (ou `/stats`) : stats d'un membre. Sélecteur de pages : Général, Messages, Vocal, Classements.
- `S?t` (ou `/serveur`) : stats du serveur. Sélecteur de pages : Général, Classements, Salons.
- `S?help` (ou `/help`) : la liste des commandes.

Intents privilégiés à activer sur le Developer Portal : Server Members Intent et Message Content Intent.

Le bot compte à partir de son arrivée : chaque message d'un membre (pas les bots) et chaque minute passée en vocal
(sauf le salon AFK). Les données sont dans `Buyer/<numero>/data/stats.json`, gardées 60 jours, conservées lors d'une mise à jour.
