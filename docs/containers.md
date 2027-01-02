# Containers Discord (Components V2) — guide des projets Glow Bots

Guide pratique tiré des helpers et des usages existants du dépôt, pour construire les prochains bots et panneaux avec **Discord Components V2** (discord.js 14).

## 1. Règles de base

- **Aucune couleur** : jamais de `setAccentColor` (règle du 27 décembre 2026, tous les bots et le manager). Les couleurs citées plus bas dans ce guide décrivent l'ancien style. Seule exception : une couleur choisie par l'utilisateur (`+maincolor`, créateur de messages, embed de bienvenue).
- Aucune réponse en texte simple, même pour une erreur : toujours un container.
- Un message Components V2 utilise `components: [container]` et le drapeau `MessageFlags.IsComponentsV2` (`32768`, aussi écrit `1 << 15` dans du code ancien comme Sanction). Ne pas mélanger avec `content` ou `embeds`.
- Réponse éphémère : `IsComponentsV2 | MessageFlags.Ephemeral` (`64`) **seulement à la première réponse**.
- Édition d'un message V2 : `flags: MessageFlags.IsComponentsV2` seulement (pas `Ephemeral`). Les helpers font `ephemeral && !edit ? MessageFlags.Ephemeral : 0`.
- Après `deferReply({ flags: MessageFlags.Ephemeral })` (formulaire, traitement long), répondre avec `editReply(payloadV2)` sans remettre `Ephemeral`.
- `interaction.update(payloadV2)` pour changer un panneau depuis un menu déroulant. `interaction.reply(payloadV2)` pour une nouvelle réponse.
- Toujours mettre `allowedMentions: { parse: [] }` par défaut (sauf mention volontaire).
- Un texte vide est refusé par Discord (`TextDisplayBuilder.setContent('')` lève `Invalid string length`). Toujours mettre un contenu non vide ; couper les longs textes (`slice(0, 3900)` ou `3800` selon le helper).
- Liens d'images Discord (`cdn.discordapp.com/attachments/...?ex=...`) : ils expirent en un jour environ. `utils/images.js` retire la signature périmée à l'envoi, pour tous les bots.
- Limites Discord à respecter pour un message : environ **40 composants** au total et **4000 caractères** de texte. Le builder Gestion V4 applique déjà `MAX_REAL = 40`, `OVERHEAD = 11`, `MAX_TEXT = 4000` et `MAX_ITEMS = 25`.

Forme standard d'un payload :

```js
{
  components: [container],
  flags: MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0),
  allowedMentions: { parse: [] }
}
```

## 2. Briques disponibles et bons réflexes

| Brique | Construction | Usage / règle |
|---|---|---|
| Container | `new ContainerBuilder()` | Conteneur principal. `setSpoiler(true)` possible (builder Gestion). Sans couleur d'accent si le style du bot le veut (Shield). |
| Texte | `new TextDisplayBuilder().setContent(texte)` | Markdown Discord : `## Titre`, `### Sous-titre`, `-# petit texte`, `> citation`. Couper à ~3900 caractères. Un `td()` par helper de bot. |
| Séparateur | `new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)` | `Large` possible. Toujours `divider(true)` dans les styles actuels. Entre titre/corps/pied. |
| Ligne d'action | `new ActionRowBuilder().addComponents(...)` | Contient **un seul menu** ou **jusqu'à 5 boutons**. Dans le style standard, la ligne est ajoutée **dans** le container via `c.addActionRowComponents(row)`. Le builder Gestion accepte aussi des lignes au niveau racine (`components: [container, row1, row2]`). |
| Section | `new SectionBuilder().addTextDisplayComponents(td).setThumbnailAccessory(new ThumbnailBuilder().setURL(url))` | Un seul accessoire par section : `setThumbnailAccessory` **ou** `setButtonAccessory(button)`. Pour une image optionnelle, entourer d'un `try/catch` (Multibot). |
| Galerie | `new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url))` | Bannière/image en grand. `try/catch` si l'URL vient de Discord. Pour un fichier joint : `attachment://nom.png` (builder Gestion). |
| Menu texte | `StringSelectMenuBuilder` + `StringSelectMenuOptionBuilder` | Label ≤ 100, description ≤ 100, `setDefault(true)` pour l'option active. `setMinValues` / `setMaxValues` pour le multi-choix. Toujours fournir une option de secours désactivée si la liste est vide (Multibot). |
| Menus Discord | `UserSelectMenuBuilder`, `RoleSelectMenuBuilder`, `MentionableSelectMenuBuilder`, `ChannelSelectMenuBuilder` | Utilisables dans une `ActionRow` ou dans un `LabelBuilder` d'un formulaire. |
| Boutons | `ButtonBuilder` | Styles `Primary`, `Secondary`, `Success`, `Danger`, `Link` (`setURL`). `setCustomId` pour les interactions, `setDisabled` pour bloquer pendant un traitement. Pas d'emoji si le style du bot l'interdit (Multibot, Gestion V4, OAuth2 Restore). |
| Formulaire | `ModalBuilder` + `LabelBuilder` | Chaque champ est dans un `LabelBuilder` (un seul composant interactif par label) : `setTextInputComponent`, `setRadioGroupComponent`, `setStringSelectMenuComponent`, `setUserSelectMenuComponent`, `setRoleSelectMenuComponent`, `setMentionableSelectMenuComponent`, `setChannelSelectMenuComponent`, `setFileUploadComponent`. Titre ≤ 45 caractères. |
| Champs | `TextInputBuilder`, `RadioGroupBuilder` + `RadioGroupOptionBuilder`, `FileUploadBuilder` | `Short`/`Paragraph`, `maxLength`, `minLength`, `placeholder`, `value`; radio requis avec options `value/label/description`; upload de fichier pour les images (builder Gestion). |

## 3. Helpers du dépôt

### Racine — `utils/ui.js` (commandes owner du manager principal)

```js
const { text, sep, row, box, v2, v2e, v2eph } = require('../utils/ui');
return i.reply(v2e([text('## Titre'), sep(), text('Corps')]));
```

- `box(parts)` range automatiquement `TextDisplayBuilder`, `SeparatorBuilder`, `ActionRowBuilder`, `SectionBuilder`, `MediaGalleryBuilder` dans un `ContainerBuilder`.
- `v2` et `v2e` sont **publics** (même rendu, `v2e` garde le nom pour compatibilité). `v2eph` est éphémère (panneaux de tickets).
- `utils/ticket.js` ajoute `setAccentColor(0x5865f2)` ; `utils/status.js` met une couleur dynamique dans `box(parts).setAccentColor(...)`.

### Bots — helper `payload(...)` (Boost, Manager, Ghost backup JS, OAuth2 Restore, Gestion V4)

```js
function payload({ title, body, rows = [], footer, ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder();
  if (title) c.addTextDisplayComponents(td(`## ${title}`));
  if (title && (body || rows.length)) c.addSeparatorComponents(sep());
  if (body) c.addTextDisplayComponents(td(String(body).slice(0, 3900)));
  for (const r of rows) c.addActionRowComponents(r);
  if (footer) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(`-# ${footer}`));
  }
  return { components: [c], flags: MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0), allowedMentions: { parse: [] } };
}
```

Variantes existantes :
- **Boost / Manager** : accent Gestion `0x6366F1`, `title/body/rows/ephemeral/edit` (Boost n'a pas `rows` ; Manager n'a plus de pied de page).
- **Ghost backup JS** : accent Gestion `0x6366F1`, pied `footer = '© Glow Bots'` par défaut, émojis custom `LOADING`, `CHECK`, `TITLE`, `TRASH`, `WARN`, `ERROR`, `GEAR` dans `src/ui.js`. `edit: true` pour les mises à jour de progression.
- **OAuth2 Restore** : accent Gestion `0x6366F1`, `container({ title, body, rows, footer })`, réponses **publiques**, sans emoji, `footer = 'Glow Bots'`.
- **Gestion V4** : `core.js` `payload({ title, body, color = GRAY, footer, image, rows, ephemeral })` ; toutes les couleurs (`blue`, `green`, `red`, etc.) sont aliasées sur `GRAY = 0x6366F1` (style Gestion, aucun émoji) ; `footer` par défaut `BRAND = '© Glow Bots'` (mettre `footer: null` pour retirer) ; `image` ajoute une `MediaGalleryBuilder`.
- **Musique / Blacklist / Giveaway / Voice Master / Sanction** : même helper « carte », accent `0x6366F1`, succès `0x57F287`, erreur `0xED4245`. `card({ title, desc, thumb, body, image, rows, footer, color }, { ephemeral })` ; `body` accepte une liste de blocs, séparés automatiquement. Raccourcis `panel(title, body)`, `success(title, body)`, `error(body)`, `note(body)`. `imageOf(membre|serveur)` donne la vignette, `fit(lines)` coupe une liste par lignes entières, `commandLines(commandes, préfixe)` présente une aide comme Gestion. Le texte total est limité à 3800 caractères.
- **Voice Master** : ajoute `msg`, `edit`, `done` et `fail` au helper « carte » (`src/lib/v2.js`).
- **Shield** : accent Gestion `0x6366F1`, helpers chaînables `text(c, s)`, `sep(c)`, `payload(c)`, `ephemeral(p)`, `errorPayload`, `okPayload`, `btn(...)`, `moduleSelect(...)` ; émojis via `settings/emojis`.
- **Sanction** : helper « carte » dans `utils/ui.js`, avec l'option `notify: <userId>` pour mentionner réellement le membre visé par la sanction. Les boutons sont dans le container.

### Multibot (dossier `Dmall`) — panneaux repris du fichier d'origine (`src/panel.js`, `src/embed.js`, `src/dmall.js`, `src/message.js`)

- Reprend la commande `.dmall` et les panneaux du fichier `remaders-multibot-js` fourni par le client, **sans aucun émoji** : accent `0x36373e` (gris foncé), couleurs `gold` `0xfcb614` (progression), `green` `0x59c231` / `red` `0xed4337` (résultat). Pied de page `-# © Glow Bots`. Remplace l'ancien bot Dmall (même dossier `bots/Dmall`, même commande `.dmall`, mêmes données).
- Panneau de configuration public envoyé par `.dmall` (ou mention seule) : en-tête en `SectionBuilder` (type 9) avec l'avatar du bot en vignette (type 11), titre `## ***〃 Configuration du MultiDmall***`, blocs séparés par des séparateurs **Tokens**, **Message** *(Message / Embed / Component V2 / Aucun)* avec aperçu réel (début du texte, titre/description de l'embed ou premier texte du component), **User IDs** (+ **Serveurs sélectionnés**), ligne **État** (`Prêt à lancer` ou éléments manquants), puis une ligne de 4 boutons **gris** (`Secondary`) : `Ajouter des tokens`, `Définir le message`, `Options de DM`, `Lancer le DMall`. Tous les boutons des sous-panneaux sont aussi gris (`Secondary`), sans émoji.
- Sous-panneaux éphémères et composants repris à l'identique (sans émoji), tous mis en forme avec séparateurs, pied de page et accent coloré (or pour les choix/sélections, vert pour les succès, rouge pour les erreurs) : `addtokens` → `tokenform` / `tokenfile` ; `setmessage` → `writemessage` / `writeembed` / `writecomponent` ; `optionsdm` → `online_members` / `all_members` ; formulaires `tokensmodal`, `messagemodal`, `embedmodal`, `componentmodal` ; menus `select_bot_online_members`, `select_bot_all_members`, `select_guilds`. Les confirmations (message, embed, component, `.stop`, `.reset`) sont aussi des containers colorés (`embed.notice`) au lieu de simples messages.
- Formulaires embed et Component V2 **préremplis** avec le message actuel s'il existe, sinon avec `EMBED_EXAMPLE` / `COMPONENT_EXAMPLE` de `src/message.js` (exemples valides à modifier). `src/message.js` valide le JSON (`parseEmbed`, `parseComponent`) et construit le corps du MP (`renderMessage` : texte `content`, embed `embeds`, Component V2 `components` + `flags: 1 << 15`) avec les variables `{user}`, `{user.id}`, `{user.name}`, `{user.display}`, `{username}`, `{display}`.
- Ajout de tokens : vérification de chaque token (`GET https://discord.com/api/v10/users/@me`, 6 en parallèle) puis fusion avec les tokens du membre (`src/senders.js`, un bot émetteur par membre) ; panneaux `tokenCheck` et `tokenResult`. Import par fichier : formulaire `tokensfilemodal` avec `LabelBuilder` + `FileUploadBuilder` (fichier `.txt`, 2 Mo max), tokens extraits par `extractTokens` (un par ligne ou séparés par espaces/virgules, guillemets, BOM, libellés `Token 1 : ...`).
- Bots signalés spam (`src/spam.js`) : `spam.signal(err)` classe les blocages durables (`40002`, `20026` bot en quarantaine anti-spam (« portail développeur »), `20013`, `401`/`40001`/`50014`, `40333`/Cloudflare, captcha, « flagged as spam », « quarantined », compte suspendu/désactivé) ; `spam.throttle(err)` classe les limites temporaires (`40003` ouverture de MP trop rapide, `40004` envoi temporairement désactivé, `RateLimitError` sur `/users/@me/channels`) ; `50007`/`50278` (destinataire) et `429` (débit) restent normaux. `src/senders.js` (`flag`, `unflag`, `flaggedList`, `isFlagged`, clé `flagged` de `data/senders.json`) déconnecte le bot, le bloque pour l'envoi et empêche sa reconnexion ; les anciens signalements `40003`/`40004` sont ignorés au chargement ; les clients émetteurs utilisent `rest.rejectOnRateLimit` sur les routes MP pour que `dmall.js` gère lui-même 429/40003. Panneau principal : ligne `N signalé(s) spam` et bouton `flaggedbots` → sous-panneau éphémère listant les bots avec le menu `select_unflag` (réactivation après `verify` du token). Pendant un DMall, un bot signalé s'arrête aussitôt et la cible qu'il traitait (comme celles restantes) est remise en fin de file d'attente partagée et reprise par les autres bots ; panneau résultat **DMall Arrêté (spam)** si aucun bot ne reste.
- Options de DM : type de membres (en ligne / tous) → sélection d'un bot émetteur → sélection d'un ou plusieurs serveurs (25 max) → récupération immédiate des membres (`guild.members.fetch({ withPresences: true })` si l'intent Presence existe, sinon `guild.members.fetch()` ou repli REST `GET /guilds/<id>/members`). Récapitulatif éphémère des serveurs traités et du total ciblé.
- Lancer le DMall : vérifie message + tokens + membres (refusé si tous les bots sont signalés spam), envoie le panneau **Progression du DMall** (barre `█`/`░`, pourcentage, envoyés, échoués, restants, vitesse, écoulé, restant estimé, blocs séparés, rafraîchi toutes les 2 s), puis le remplace par le panneau résultat **DMall Terminé** / **DMall Annulé** / **DMall Arrêté (spam)** (envoyés, échoués, réussite, vitesse moyenne, non traités, détail des échecs, bots signalés spam, bots mis en pause, débit, total/connexion/envoi, blocs séparés) ; si aucun message n'a pu être envoyé, le panneau affiche la cause principale (raison, code, message Discord) et un nouveau message de bilan est envoyé si le panneau ne peut pas être modifié. Configuration temporaire nettoyée après l'envoi (tokens conservés). `.stop` annule l'envoi en cours (`beginRun` / `stopRun`), `.reset` vide la configuration. `.sessions` affiche aussi les bots signalés spam.
- File d'attente partagée des membres (mélangés) entre les bots connectés du membre ; 12 envois en parallèle par bot, cadence plafonnée à 45 requêtes REST/s par bot et 2 ouvertures de MP/s par bot (`openRequestsPerSecond`), pas de plafond de nouveaux MP par bot, cadences et pauses remises à zéro au début de chaque DMall (`resetPacer`, sauf la cadence d'ouverture apprise : `startOpenRps` lit `pacing` dans `data/dmcache.json`, réduite après un `40003`, remonte de 0,25/s par DMall sans limitation jusqu'à 2/s), cibles dont les MP sont fermés (`50007`) mémorisées 30 jours dans `data/dmclosed.json` (`closed.js`, `closedSkipped` dans le bilan) et ignorées aux DMall suivants, pacer séparé pour l'ouverture (`openNext`/`openRps`/`untilOpen`/`openBlocked`) et l'envoi (`next`/`rps`/`until`) : un `40003` ou un 429 à l'ouverture ne met en pause que les ouvertures (les MP en cache continuent), 1 nouvel essai sur `40003` puis ouvertures coupées pour ce bot sur ce DMall (`pauseOpen`, panneau **Ouvertures en pause**), pause des envois sur 429/`40004` (délai Discord `retry_after` + marge, 1 essai + 12 tentatives, attente annulable par `.stop`), `slowDown` (`openRps` ÷2 et retenue pour les DMall suivants sur `40003`, minimum 0,5/s ; `rps` ÷2 sur `40004`), 3 essais sur `40004` avant `pauseBot`, 3 nouvelles tentatives sur 5xx/réseau. Routage par serveur : le panel passe `guilds` (`c.guilds` : Ids de membres par serveur) ; chaque cible n'est confiée qu'aux bots dont `client.guilds.cache` contient un de ces serveurs (`eligibleOf`, `item.owners` = Set d'index de bots) ; les cibles sans aucun bot compétent sont comptées `noBot` (**Sans bot dans le serveur**) et ne génèrent aucun appel ; `50278` est classé `NO_GUILD` (pas de serveur commun) et `50007` reste `CLOSED` (MP fermés). Les cibles déjà en cache chez un bot compétent sont envoyées en priorité par ce bot (`owns`) ; les autres sont dans une file partagée (`shared`, curseur `sharedHint` par bot pour ne prendre qu'une cible autorisée) et les cibles d'un bot en pause/signalé y repartent. Cache des salons MP persistant (`data/dmcache.json`, clé = empreinte SHA-256 courte du token, écriture atomique en fin d'envoi) et `allowed_mentions` limité au destinataire quand `{user}` est utilisé (`src/dmall.js`). Un worker sans cible attend qu'une cible soit remise en file ou que les envois en cours finissent (`waiters` par bot : seuls les bots concernés par une cible remise en file sont réveillés) ; 20 échecs consécutifs sans succès mettent le bot en pause ; si aucun message n'a pu être envoyé, `dmall.run` renvoie une erreur claire (`failureSummary` : raison, code, message Discord) et les échecs sont journalisés (`[dmall] fin`, `[dmall] exemple d'échec`). Côté panneau (`panel.js`), `editProgress` réessaie 3 fois (et envoie un nouveau message de bilan en secours), le rafraîchissement se débloque après 8 s, et le panneau de progression est remplacé par une erreur en cas d'exception. Les membres `.dm off` sont exclus avant le comptage.
- Les panneaux principaux sont réservés à leur auteur (`panelOwners`) ; les sous-panneaux sont éphémères (`flags_ephemeral = 1 << 15 | MessageFlags.Ephemeral`) et les réponses simples utilisent `{ content, flags: MessageFlags.Ephemeral }`.
- Autres commandes reprises du fichier d'origine, sans émoji (`src/commands.js`) : `help`, `setup` (catégorie du bot + salons `steps` et `dmall` avec panneaux d'explication, bouton Support), `tutoriel`, `msg`, `embed`, `ping`, `sessions`, `prefix <nouveau>` / `prefix reset` (préfixe par serveur dans `data/prefixes.json`, `src/prefixes.js`) et `vouch` ; `stop`, `reset` et `dm on/off` existent déjà. Les boutons lien (`Support`, `Regarder le tutoriel`, Discohook) passent par `ui.link(url, label)` (style `Link`).
- Le bot Multibot n'exige aucune permission Discord pour ouvrir/utiliser le panneau (hors envoyer des messages et lire l'historique ; `.setup` demande Gérer le serveur et Gérer les salons, `.prefix` demande Gérer le serveur ; l'ajout de tokens par fichier passe par un formulaire).

### Gestion / Gestion V4 — builder de containers

- `commands/ctn` / module `container.js` : construction dynamique d'un container à partir d'items `section`, `sectionButton`, `separator`, `text`, `image`, avec couleur (`parseColor`), spoiler, compteur de composants, validation des limites (25 items, 40 composants réels, 4000 caractères).
- `SectionBuilder` : `setThumbnailAccessory` pour une image, `setButtonAccessory` pour un bouton lien ; si le texte de section est vide, le bouton lien est mis dans une `ActionRow`.
- Formulaires : `modal(customId, title, rows)` avec `LabelBuilder` + `TextInputBuilder` / `RadioGroupBuilder` / `StringSelectMenuBuilder` (et `User/Role/Mentionable/ChannelSelectMenuBuilder` en V4), `FileUploadBuilder` pour les images. Lire les valeurs avec `interaction.fields.getTextInputValue(id)`.
- Aide : `renderHelp` / `homeContainer` — `SectionBuilder` avec avatar du bot en `ThumbnailAccessory` (ou bouton préfixe désactivé si pas d'avatar), menu de catégories dans une `ActionRow`, bannière `helpGif` en `MediaGalleryBuilder` si configurée.

## 4. Styles par bot (à respecter pour les futurs ajouts)

| Bot | Accent | Émojis | Pied de page (modèle source) | À retenir |
|---|---|---|---|---|
| Multibot (Dmall) | `0x36373e` (gris) + gold/green/red | Non | `-# © Glow Bots` | Reprise de la commande et des panneaux du fichier d'origine sans émoji, mise en page soignée : `SectionBuilder` + vignette de l'avatar, séparateurs, aperçu du message (texte/embed/component), ligne d'état, boutons gris (`Secondary`), sous-panneaux éphémères colorés, formulaires, sélection bot/serveurs, progression et résultat en blocs séparés. Texte, embed JSON ou Component V2 ; filtre membres en ligne. |
| Manager | `0x6366F1` | Non | Aucun | Réponses éphémères, menus + formulaires de token ; copies des bots données nettoyées des pubs Glow Bots. |
| Everyone (`/mybot`) | `0x6366F1` | Oui (📨) | `-# © Glow Bots` | Container minimal : titre `## Mon bot`, séparateur, infos, bouton lien « Inviter le bot », pied. Fichier identique sur tous les bots (md5 `3667f84191511d2de0edeae5339da102`) — ne pas modifier les modèles. |
| Gestion | `0x6366F1` | Oui dans le builder | `© Glow Bots` | Container dynamique, aide, tickets, logs ; style de référence pour tous les bots. |
| Gestion V4 | `0x6366F1` | Non | `© Glow Bots` | Accent Gestion, pas d'émoji, même style que Gestion. |
| Ghost backup JS | `0x6366F1` | Oui (émojis custom) | `© Glow Bots` | `payload` avec `footer`, `edit: true` pour la progression, titres avec émojis. |
| Boost | `0x6366F1` | Non | `-# © Glow Bots` | `payload({ title, body, ephemeral, edit })`. |
| OAuth2 Restore | `0x6366F1` | Non | `Glow Bots` | Réponses publiques uniquement. |
| Musique | `0x6366F1` + vert/rouge | Oui via helpers du bot | `-# © Glow Bots` | Helper « carte », pochette du titre en vignette. |
| Blacklist / Giveaway | `0x6366F1` + vert/rouge | Oui via helpers | `-# © Glow Bots` | Helper « carte », avatar du membre en vignette. |
| Voice Master | `0x6366F1` + vert/rouge | Oui | `-# © Glow Bots` | Helper « carte » + `msg`/`edit`/`done`/`fail`. |
| Shield | `0x6366F1` + vert/rouge | Oui via `settings/emojis` | `-# © Glow Bots` | Helpers chaînables `box(color)/header/text/sep/footer/payload`. |
| Sanction | `0x6366F1` + vert/rouge | Oui (boutons) | `-# © Glow Bots` | Helper « carte » (`utils/ui.js`), `ActionRow` dans le container. |

## 5. Règles pour les prochains projets

1. Créer un helper unique dans `src/ui.js` (ou `src/lib/v2.js`) avec `td`, `sep`, `payload` et, si besoin, `row`, `linkButton`, `modal`, `radio`. Ne pas recopier les builders dans chaque commande.
2. Toujours couper les textes longs et ne jamais envoyer de texte vide.
3. Envelopper les URLs d'images/bannières dans `try/catch` et gérer l'absence d'image (fallback texte ou section).
4. Nommer les `customId` avec un préfixe clair et un identifiant de contexte (`prefix_action:<userId|pid>`), et vérifier dans le handler que l'auteur correspond (panneau personnel) et que les valeurs choisies sont autorisées.
5. Désactiver les contrôles pendant un traitement long, puis réactiver en éditant le panneau. Pour les mises à jour fréquentes, limiter les éditions (throttle) pour ne pas ralentir le bot.
6. Réponses : éphémère pour les erreurs/infos personnelles et les panneaux de gestion ; public pour les panneaux destinés au serveur (OAuth2 Restore, tickets, aide) selon le style du bot. `edit: true` ne met jamais `Ephemeral`.
7. Ne pas mettre d'emoji dans Multibot (ses boutons, menus et formulaires reprennent ceux du fichier d'origine, sans émoji) ; dans les autres bots, ne pas en écrire dans le code : ils s'ajoutent à l'envoi (partie 7) ; garder `/mybot` strictement identique (md5) dans les modèles.
8. Les copies vendues par le produit `Manager` sont nettoyées automatiquement : marque `Glow Bots` remplacée par le nom du produit et lien support Glow Bots retiré. Ne pas mettre de pub externe dans les modèles de bots.
9. Tester sans vrai Discord : construire les payloads et vérifier `toJSON()`, les flags (`IsComponentsV2`, `Ephemeral`), les `customId` et les refus (mauvais membre, valeur invalide). Nettoyer `.tmp` et les dossiers `data/` de test après.

## 6. Fichiers de référence

- `utils/ui.js`, `utils/ticket.js`, `utils/status.js` — containers du manager principal.
- `bots/Dmall/src/ui.js`, `bots/Dmall/src/embed.js`, `bots/Dmall/src/panel.js`, `bots/Dmall/src/dmall.js`, `bots/Dmall/src/message.js` — panneaux et envoi Multibot (reprise du fichier d'origine sans émoji), messages texte / embed / Component V2.
- `bots/Manager/src/ui.js`, `bots/Manager/commands/*.js`, `bots/Manager/events/interactionCreate.js` — manager revendeur.
- `bots/Gestion/src/ui.js`, `bots/Gestion/src/container.js` — builder dynamique, aide, formulaires.
- `bots/Gestion V4/src/ui.js`, `bots/Gestion V4/src/core.js`, `bots/Gestion V4/src/container.js` — style tout gris, aide/builder.
- `bots/Ghost backup JS/src/ui.js`, `bots/Ghost backup JS/src/panel.js` — émojis custom et progression.
- `bots/Boost/src/ui.js`, `bots/OAuth2 Restore/src/ui.js`, `bots/Manager/src/ui.js` — helper `payload/container` simple.
- `bots/Shield/src/utils/ui.js`, `bots/Shield/src/commands/help.js` — helpers chaînables.
- `bots/Musique/src/v2.js`, `bots/Blacklist/src/utils/v2.js`, `bots/Giveaway/src/utils/v2.js`, `bots/Voice Master/src/lib/v2.js` — styles colorés.
- `bots/Sanction/utils/ui.js`, `bots/Sanction/utils/components.js` — helper « carte » et panneaux à boutons.
- `bots/*/commands/mybot.js` — modèle `/mybot` identique (ne pas modifier).

## 7. Emojis perso

Depuis le 2 janvier 2027, tous les bots (sauf Raid, Dmall, Everyone et Boost) et le manager ont des emojis perso partout : titres, lignes d'infos, boutons, menus, réponses d'une phrase. **Rien à écrire dans les bots** : `utils/decor.js` les ajoute juste avant l'envoi, `utils/appEmojis.js` l'appelle pour chaque client.

- **Choix de l'icône** : `RULES` associe un texte à une icône (« Salon des logs » → `logs`), la première règle qui correspond gagne. Seuls les textes écrits dans le code du bot sont décorés : un nom de membre, de salon ou de ticket reste tel quel. Un texte qui commence déjà par un emoji n'en reçoit pas un deuxième.
- **Réponse d'une phrase** : `ok`, `erreur` ou `info` selon ce qu'elle dit (`status`).
- **Emojis classiques** : ceux qui restent dans les textes deviennent l'icône du même style (`CHARS`, `DOTS`).
- **Texte écrit par un client** (créateur de containers, ticket, bienvenue, panneau, annonce…) : le passer dans `globalThis.__glowBrut`, avec un bloc (`brut(new TextDisplayBuilder()…)`, gardé même si le message est modifié plus tard) ou une fonction (`brut(() => salon.send(…))`, pour tout ce qu'elle envoie). Dans un bot : `const { brut } = require('./ui')`.
- **Ajouter une icône** : un PNG blanc de 128 × 128 en base64 dans `utils/icones.json` (Phosphor Icons, style « fill », licence dans `utils/icones-LICENCE.txt`), puis son nom dans une règle. Chaque bot l'ajoute lui-même à son application (`glow_<nom>`), au démarrage ou quand il en a besoin.
- **Secours** : un message refusé par Discord repart sans ses icônes ; au-delà de 40 lignes d'infos, seuls les titres en ont ; au-delà de 4000 caractères, aucune. `decor: false` dans `config.js` (page « Manager » du site et de l'appli) coupe tout.

## 8. Le style des fiches (2 janvier 2027)

Demande de Mélanie : « refaire complètement tous les containers pour qu'ils soient mieux, toujours sans couleur ». Ce style vaut pour tous les bots et le manager. Modèle : `bots/Games/src/kit.js` (`fiche`, `note`, `menu`, `buttons`, `form`).

1. **Un titre court**, `## Titre`, avec une phrase dessous si elle sert. À droite du titre : la photo du membre ou du bot, ou le bouton qui concerne toute la fiche.
2. **Des parties séparées par un trait**, chacune avec une seule idée. Une partie qu'on peut changer a son bouton à sa droite (section avec bouton), pas en bas avec les autres.
3. **Les infos** : `**Libellé :** valeur`, une par ligne. Le détail secondaire (qui, quand, numéro) va dessous en gris, `-# …`, sur une seule ligne.
4. **Ce qui manque** est dit en italique à sa place : `*à remplir*`, avec le bouton pour le remplir à côté.
5. **Réponse courte** (c'est fait, c'est refusé) : une phrase, sans titre ni trait, et au plus une ligne grise. Jamais de titre « Erreur », « Succès » ou « Action impossible » : la phrase dit déjà ce qui se passe et quoi faire.
6. **Choisir = un menu**, surtout dans les réglages. Un bouton sert à agir. Cinq boutons au plus par fiche, hors pages. Le menu montre le choix en cours (`default`).
7. **Aucune couleur** : pas de bande colorée, boutons tous gris (`Secondary`) ou liens. L'état se lit dans le texte (« Activé »), pas dans la couleur du bouton.
8. **Aide** : une commande par ligne, `` `+ban <membre>` Bannir un membre ``, un thème par écran, un menu pour changer de thème. Pas de « · », pas de « └ ».
9. **Pied de page** seulement s'il apprend quelque chose, en gris. Pas de « © Glow Bots » sur chaque réponse : il reste sur l'aide et le panneau principal d'un bot.
10. **Mots simples, accents et apostrophes corrects** (« l’équipe », pas « l'equipe »), sans emoji écrit, sans MAJUSCULES, sans points d'exclamation partout.
11. **Une liste longue se coupe en pages** de 10 à 15 lignes. Un panneau de réglages montre d'abord les parties, puis une seule partie à la fois.
