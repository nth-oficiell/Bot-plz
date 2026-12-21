# Containers Discord (Components V2) — guide des projets Glow Bots

Guide pratique tiré des helpers et des usages existants du dépôt, pour construire les prochains bots et panneaux avec **Discord Components V2** (discord.js 14).

## 1. Règles de base

- Un message Components V2 utilise `components: [container]` et le drapeau `MessageFlags.IsComponentsV2` (`32768`, aussi écrit `1 << 15` dans du code ancien comme Sanction). Ne pas mélanger avec `content` ou `embeds`.
- Réponse éphémère : `IsComponentsV2 | MessageFlags.Ephemeral` (`64`) **seulement à la première réponse**.
- Édition d'un message V2 : `flags: MessageFlags.IsComponentsV2` seulement (pas `Ephemeral`). Les helpers font `ephemeral && !edit ? MessageFlags.Ephemeral : 0`.
- Après `deferReply({ flags: MessageFlags.Ephemeral })` (formulaire, traitement long), répondre avec `editReply(payloadV2)` sans remettre `Ephemeral`.
- `interaction.update(payloadV2)` pour changer un panneau depuis un menu déroulant. `interaction.reply(payloadV2)` pour une nouvelle réponse.
- Toujours mettre `allowedMentions: { parse: [] }` par défaut (sauf mention volontaire).
- Un texte vide est refusé par Discord (`TextDisplayBuilder.setContent('')` lève `Invalid string length`). Toujours mettre un contenu non vide ; couper les longs textes (`slice(0, 3900)` ou `3800` selon le helper).
- Limites Discord à respecter pour un message : environ **40 composants** au total et **4000 caractères** de texte. Le builder Gestion V4 applique déjà `MAX_REAL = 40`, `OVERHEAD = 11`, `MAX_TEXT = 4000` et `MAX_ITEMS = 25`.
- Pour les petits messages d'erreur/action sans container, le code existant utilise parfois `{ content, flags: MessageFlags.Ephemeral }` (Gestion, Multibot). Pour tout le reste, utiliser un container.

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
| Container | `new ContainerBuilder().setAccentColor(0x99AAB5)` | Conteneur principal. `setSpoiler(true)` possible (builder Gestion). Sans couleur d'accent si le style du bot le veut (Shield). |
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
  const c = new ContainerBuilder().setAccentColor(0x99AAB5);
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
- **Musique** : accent Gestion `0x6366F1`, `container(title, body)` + `payload(c, { ephemeral })` + raccourcis `note(body)` / `panel(title, body)`.
- **Blacklist / Giveaway** : accent Gestion `0x6366F1`, même API `container/payload/note/panel`.
- **Voice Master** : accent Gestion `0x6366F1`, `box(lines, color)` avec texte seul, `msg(lines, { ephemeral, color })`, `edit(lines, color)`.
- **Shield** : accent Gestion `0x6366F1`, helpers chaînables `text(c, s)`, `sep(c)`, `payload(c)`, `ephemeral(p)`, `errorPayload`, `okPayload`, `btn(...)`, `moduleSelect(...)` ; émojis via `settings/emojis`.
- **Sanction** : style historique `flags: 1 << 15` avec `ContainerBuilder` + lignes d'action au niveau racine (`components: [container, row]`). Préférer `MessageFlags.IsComponentsV2` et les lignes dans le container pour le code neuf.

### Multibot (dossier `Dmall`) — panneau pas à pas (`src/panel.js`, `src/message.js`)

- Container gris accent `0x6366F1`, **aucun bouton**, **aucun émoji**, uniquement des menus déroulants. Titre `# Multibot` ; remplace l'ancien bot Dmall (même dossier `bots/Dmall`, même commande `.dmall`, mêmes données).
- Une seule étape affichée à la fois, **un seul menu d'action** par étape + le menu **Changer d'étape** en bas.
- En-tête : bannière du serveur en `MediaGalleryBuilder` sinon icône en `SectionBuilder` avec `ThumbnailAccessory` (avec `try/catch`), sinon texte seul.
- Menus : `dm_bots:<pid>`, `dm_tokens:<pid>`, `dm_servers:<pid>`, `dm_edit:<pid>`, `dm_delay:<pid>`, `dm_run:<pid>`, `dm_step:<pid>`. Tous contiennent le `pid` du panneau ; le handler vérifie que `panel.userId === interaction.user.id`, sinon réponse éphémère « Ce panneau appartient à un autre membre… » (commande `/buybot` ou `/mybots` selon le bot).
- Étape 3 (message) : le menu `dm_edit:<pid>` a 3 options (`text`, `embed`, `component`) qui ouvrent chacune un formulaire : `dm_text:<pid>` (2000 caractères), `dm_embed:<pid>` et `dm_component:<pid>` (JSON, 4000 caractères maximum, limite d'un modal Discord ; préremplis avec le message actuel s'il existe, sinon avec `EMBED_EXAMPLE` / `COMPONENT_EXAMPLE` de `src/message.js`, des exemples valides qu'il suffit de modifier). `src/message.js` valide le JSON (`parseEmbed`, `parseComponent`), calcule l'aperçu (`kindLabel`, `summary`) et construit le corps du MP (`renderMessage` : texte `content`, embed `embeds`, Component V2 `components` + `flags: 1 << 15`) avec les variables `{user}`, `{user.id}`, `{user.name}`, `{user.display}`, `{username}`, `{display}`.
- Étape 5 (envoi) : le menu `dm_run:<pid>` a 4 options : lancer, arrêter, basculer **Nouveaux membres seulement** (`new_on` / `new_off`), basculer **Membres en ligne seulement** (`online_on` / `online_off`). Le filtre en ligne utilise `guild.members.fetch({ withPresences: true })` quand le bot émetteur a l'intent Presence (`senders.hasPresences(client)`), sinon il est ignoré avec un avertissement.
- Contrôles désactivés pendant l'envoi (`setDisabled(panel.sending)`).
- Options : `setMinValues(0)` / `setMaxValues(...)`, `setDefault(true)` pour les bots/serveurs/types déjà choisis, option désactivée « Aucun serveur » si la liste est vide.
- Les réponses simples d'erreur/action utilisent `{ content, flags: MessageFlags.Ephemeral }`.
- Re-rendu par `renderPayload(panel)` + `editPanel(panel)` limité (throttle ~700 ms) et `scheduleEdit` pour ne pas ralentir les envois.
- Le panneau est réservé à son créateur ; il s'ouvre dans un serveur (pas en MP). Le bot Multibot n'exige aucune permission Discord pour ouvrir/utiliser le panneau.
- Envoi par REST direct (`POST /users/@me/channels` puis `POST /channels/<id>/messages`) avec cache des salons MP ; `allowed_mentions` n'autorise que le destinataire quand `{user}` est utilisé.
- Pied de page dans le modèle source : `-# © Glow Bots` ; dans les copies données par un manager revendeur, le nettoyage remplace la marque par le nom du produit.

### Gestion / Gestion V4 — builder de containers

- `commands/ctn` / module `container.js` : construction dynamique d'un container à partir d'items `section`, `sectionButton`, `separator`, `text`, `image`, avec couleur (`parseColor`), spoiler, compteur de composants, validation des limites (25 items, 40 composants réels, 4000 caractères).
- `SectionBuilder` : `setThumbnailAccessory` pour une image, `setButtonAccessory` pour un bouton lien ; si le texte de section est vide, le bouton lien est mis dans une `ActionRow`.
- Formulaires : `modal(customId, title, rows)` avec `LabelBuilder` + `TextInputBuilder` / `RadioGroupBuilder` / `StringSelectMenuBuilder` (et `User/Role/Mentionable/ChannelSelectMenuBuilder` en V4), `FileUploadBuilder` pour les images. Lire les valeurs avec `interaction.fields.getTextInputValue(id)`.
- Aide : `renderHelp` / `homeContainer` — `SectionBuilder` avec avatar du bot en `ThumbnailAccessory` (ou bouton préfixe désactivé si pas d'avatar), menu de catégories dans une `ActionRow`, bannière `helpGif` en `MediaGalleryBuilder` si configurée.

## 4. Styles par bot (à respecter pour les futurs ajouts)

| Bot | Accent | Émojis | Pied de page (modèle source) | À retenir |
|---|---|---|---|---|
| Multibot (Dmall) | `0x6366F1` | Non | `-# © Glow Bots` | Uniquement menus déroulants, aucun bouton, une étape à la fois, panneau personnel, pas de permission pour l'ouvrir. Message texte, embed JSON ou Component V2 ; filtre membres en ligne. |
| Manager | `0x6366F1` | Non | Aucun | Réponses éphémères, menus + formulaires de token ; copies des bots données nettoyées des pubs Glow Bots. |
| Everyone (`/mybot`) | `0x6366F1` | Oui (📨) | `-# © Glow Bots` | Container minimal : titre `## Mon bot`, séparateur, infos, bouton lien « Inviter le bot », pied. Fichier identique sur tous les bots (md5 `3667f84191511d2de0edeae5339da102`) — ne pas modifier les modèles. |
| Gestion | `0x6366F1` | Oui dans le builder | `© Glow Bots` | Container dynamique, aide, tickets, logs ; style de référence pour tous les bots. |
| Gestion V4 | `0x6366F1` | Non | `© Glow Bots` | Accent Gestion, pas d'émoji, même style que Gestion. |
| Ghost backup JS | `0x6366F1` | Oui (émojis custom) | `© Glow Bots` | `payload` avec `footer`, `edit: true` pour la progression, titres avec émojis. |
| Boost | `0x6366F1` | Non | `-# © Glow Bots` | `payload({ title, body, ephemeral, edit })`. |
| OAuth2 Restore | `0x6366F1` | Non | `Glow Bots` | Réponses publiques uniquement. |
| Musique | `0x6366F1` | Oui via helpers du bot | selon commande | `container/payload/note/panel`. |
| Blacklist / Giveaway | `0x6366F1` | Oui via helpers | selon commande | Même API que Musique. |
| Voice Master | `0x6366F1` | Oui | selon commande | `box` texte seul, `msg`/`edit`. |
| Shield | `0x6366F1` | Oui via `settings/emojis` | `-# © Glow Bots` (aide) | Helpers chaînables `text/sep/box/payload`. |
| Sanction | `0x6366F1` | Oui (boutons) | `-# © Glow Bots` | Ancien flag `1 << 15`; containers + `ActionRow` racine. |

## 5. Règles pour les prochains projets

1. Créer un helper unique dans `src/ui.js` (ou `src/lib/v2.js`) avec `td`, `sep`, `payload` et, si besoin, `row`, `linkButton`, `modal`, `radio`. Ne pas recopier les builders dans chaque commande.
2. Toujours couper les textes longs et ne jamais envoyer de texte vide. Échapper les triples backticks dans les aperçus de code (Multibot remplace `` ``` `` par des zéro-width).
3. Envelopper les URLs d'images/bannières dans `try/catch` et gérer l'absence d'image (fallback texte ou section).
4. Nommer les `customId` avec un préfixe clair et un identifiant de contexte (`prefix_action:<userId|pid>`), et vérifier dans le handler que l'auteur correspond (panneau personnel) et que les valeurs choisies sont autorisées.
5. Désactiver les contrôles pendant un traitement long, puis réactiver en éditant le panneau. Pour les mises à jour fréquentes, limiter les éditions (throttle) pour ne pas ralentir le bot.
6. Réponses : éphémère pour les erreurs/infos personnelles et les panneaux de gestion ; public pour les panneaux destinés au serveur (OAuth2 Restore, tickets, aide) selon le style du bot. `edit: true` ne met jamais `Ephemeral`.
7. Ne pas mettre d'emoji ni de bouton dans Multibot ; ne pas mettre d'emoji dans Gestion V4 / OAuth2 Restore ; ne pas ajouter de couleur d'accent à Shield ; garder `/mybot` strictement identique (md5) dans les modèles.
8. Les copies vendues par le produit `Manager` sont nettoyées automatiquement : marque `Glow Bots` remplacée par le nom du produit et lien support Glow Bots retiré. Ne pas mettre de pub externe dans les modèles de bots.
9. Tester sans vrai Discord : construire les payloads et vérifier `toJSON()`, les flags (`IsComponentsV2`, `Ephemeral`), les `customId` et les refus (mauvais membre, valeur invalide). Nettoyer `.tmp` et les dossiers `data/` de test après.

## 6. Fichiers de référence

- `utils/ui.js`, `utils/ticket.js`, `utils/status.js` — containers du manager principal.
- `bots/Dmall/src/ui.js`, `bots/Dmall/src/panel.js`, `bots/Dmall/src/message.js` — panneau pas à pas Multibot, menus uniquement, messages texte / embed / Component V2.
- `bots/Manager/src/ui.js`, `bots/Manager/commands/*.js`, `bots/Manager/events/interactionCreate.js` — manager revendeur.
- `bots/Gestion/src/ui.js`, `bots/Gestion/src/container.js` — builder dynamique, aide, formulaires.
- `bots/Gestion V4/src/ui.js`, `bots/Gestion V4/src/core.js`, `bots/Gestion V4/src/container.js` — style tout gris, aide/builder.
- `bots/Ghost backup JS/src/ui.js`, `bots/Ghost backup JS/src/panel.js` — émojis custom et progression.
- `bots/Boost/src/ui.js`, `bots/OAuth2 Restore/src/ui.js`, `bots/Manager/src/ui.js` — helper `payload/container` simple.
- `bots/Shield/src/utils/ui.js`, `bots/Shield/src/commands/help.js` — style sans accent.
- `bots/Musique/src/v2.js`, `bots/Blacklist/src/utils/v2.js`, `bots/Giveaway/src/utils/v2.js`, `bots/Voice Master/src/lib/v2.js` — styles colorés.
- `bots/Sanction/utils/components.js` — style historique.
- `bots/*/commands/mybot.js` — modèle `/mybot` identique (ne pas modifier).
