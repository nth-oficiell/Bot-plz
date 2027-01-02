const {
  Client, GatewayIntentBits, Partials, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ContainerBuilder, SectionBuilder,
  TextDisplayBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize, MediaGalleryBuilder,
  MediaGalleryItemBuilder, AttachmentBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  LabelBuilder, FileUploadBuilder, RadioGroupBuilder, RadioGroupOptionBuilder, PermissionFlagsBits, PermissionsBitField,
} = require('discord.js');
const botconfig = require('./botconfig');
const soutien = require('./soutien');
const joinsettings = require('./joinsettings');
const honeypot = require('./honeypot');
const prison = require('./prison');
const permissions = require('./permissions');
const ghostping = require('./ghostping');
const compteur = require('./compteur');
const tickets = require('./tickets');
const ticketrun = require('./ticketrun');
const modmail = require('./modmail');
const giveaway = require('./giveaway');
const giveawayPanel = require('./giveawaypanel');
const prefixCmds = require('./prefix');
const owners = require('./owners');
const ownerCommand = require('./ownercommand');
const buyers = require('./buyers');
const buyerCommand = require('./buyercommand');
const ownerMod = require('./owner');
const globalcfg = require('./globalcfg');
const demenage = require('./demenage');
const aliases = require('./aliases');
const salonsroles = require('./salonsroles');
const pages = require('./pages');
const { fiche, buttons, btn } = require('./kit');
const config = {
  get prefix() { return ownerMod.globalPrefix(); },
  get owners() { return owners.list(); },
  get buyers() { return buyers.list().map((b) => b.id); },
  get helpGif() { return botconfig.get().helpGif || 'https://cdn.discordapp.com/attachments/1582771623763771626/1584310158530449438/fotor_creation_2026-12-20.gif?ex=6b298f50&is=6b283dd0&hm=5a3eb2ceff03de91909ab9e48ff6c4a0c8eba7bb0fbd6b933df72ee210821294&'; },
};

const MAX_ITEMS = 25;
const MAX_REAL = 40;
const OVERHEAD = 11;
const MAX_TEXT = 4000;
const sessions = new Map();

const newState = (userId) => ({ userId, items: [], color: null, spoiler: false });

function realCount(items) {
  return items.reduce((n, it) => {
    if (it.type === 'section') return n + 3;
    if (it.type === 'sectionButton') return n + (it.text ? 3 : 2);
    if (it.type === 'image') return n + 2;
    return n + 1;
  }, 0);
}

function textLength(items) {
  return items.reduce((n, it) => n + (it.text ? it.text.length : 0), 0);
}

function checkLimits(items) {
  if (items.length > MAX_ITEMS) return `Limite de ${MAX_ITEMS} composants atteinte.`;
  if (realCount(items) + OVERHEAD > MAX_REAL) return 'Limite de composants Discord atteinte pour ce message.';
  if (textLength(items) > MAX_TEXT - 40) return `Limite de ${MAX_TEXT} caractères de texte atteinte pour ce message.`;
  return null;
}

function parseEmoji(str) {
  if (!str) return null;
  const s = str.trim();
  const custom = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) return { animated: !!custom[1], name: custom[2], id: custom[3] };
  if (/^\p{Extended_Pictographic}/u.test(s)) return { name: s };
  return false;
}

function parseUrl(str) {
  let s = str.trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}

function parseColor(str) {
  const m = str.trim().replace(/^#|^0x/i, '');
  return /^[0-9a-f]{6}$/i.test(m) ? parseInt(m, 16) : null;
}

const extOf = (name = '') => (name.match(/\.(png|jpe?g|gif|webp)$/i)?.[1] || 'png').toLowerCase();

function linkButton(it) {
  const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(it.url);
  if (it.emoji) b.setEmoji(it.emoji);
  if (it.label) b.setLabel(it.label.slice(0, 80));
  else if (!it.emoji) b.setLabel('Lien');
  return b;
}

function buildContainer(state, { final = false, counter = true } = {}) {
  const files = [];
  const mediaUrl = (m) => {
    if (!final) return m.url;
    const name = `img_${files.length}.${extOf(m.name)}`;
    files.push({ name, url: m.url });
    return `attachment://${name}`;
  };

  const c = brut(new ContainerBuilder());
  if (state.color !== null) c.setAccentColor(state.color);
  if (state.spoiler) c.setSpoiler(true);

  for (const it of state.items) {
    switch (it.type) {
      case 'section':
        c.addSectionComponents(
          new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(it.text))
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(mediaUrl(it.media))),
        );
        break;
      case 'sectionButton':
        if (it.text) {
          c.addSectionComponents(
            new SectionBuilder()
              .addTextDisplayComponents(new TextDisplayBuilder().setContent(it.text))
              .setButtonAccessory(linkButton(it)),
          );
        } else {
          c.addActionRowComponents(new ActionRowBuilder().addComponents(linkButton(it)));
        }
        break;
      case 'separator':
        c.addSeparatorComponents(
          new SeparatorBuilder()
            .setSpacing(it.large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small)
            .setDivider(it.divider),
        );
        break;
      case 'text':
        c.addTextDisplayComponents(new TextDisplayBuilder().setContent(it.text));
        break;
      case 'image':
        c.addMediaGalleryComponents(
          new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(mediaUrl(it.media))),
        );
        break;
    }
  }

  if (counter) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(state.items.length ? `-# ${state.items.length}/${MAX_ITEMS} éléments` : '*Aperçu vide. Choisis quoi ajouter dans le menu.*'));
  return { container: c, files };
}

function renderBuilder(state) {
  const { container } = buildContainer(state, { counter: true });
  const empty = state.items.length === 0;

  const menu = new StringSelectMenuBuilder().setCustomId('ctn_menu').setPlaceholder('Ajouter').addOptions(
    [['text', 'Un texte'], ['section', 'Un texte avec une image à droite'], ['image', 'Une image'], ['button', 'Un bouton lien'], ['separator', 'Un séparateur'],
      ['color', 'Une couleur sur le côté', 'Ou la retirer'], ['spoiler', state.spoiler ? 'Ne plus masquer' : 'Masquer (spoiler)'], ['copy', 'Copier un container', 'Reprendre un message de ce salon'], ['refresh', 'Actualiser le menu']]
      .map(([value, label, description]) => ({ value, label, ...(description ? { description } : {}) })),
  );
  const btn = (id, label, off) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);
  const actions = new ActionRowBuilder().addComponents(
    btn('ctn_valider', 'Envoyer', empty), btn('ctn_retirer', 'Retirer le dernier', empty), btn('ctn_reset', 'Tout vider', empty && state.color === null && !state.spoiler), btn('ctn_annuler', 'Annuler', false),
  );

  return {
    components: [container, new ActionRowBuilder().addComponents(menu), actions],
    flags: MessageFlags.IsComponentsV2,
  };
}

const textInput = (id, style, required, extra = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setStyle(style).setRequired(required);
  if (extra.max) t.setMaxLength(extra.max);
  if (extra.placeholder) t.setPlaceholder(extra.placeholder);
  return t;
};
const label = (text) => new LabelBuilder().setLabel(text);
const fileUpload = (id) => new FileUploadBuilder().setCustomId(id).setMinValues(1).setMaxValues(1).setRequired(true);

function radio(id, options) {
  const g = new RadioGroupBuilder().setCustomId(id).setRequired(true);
  g.addOptions(...options.map(([value, lbl, desc]) =>
    new RadioGroupOptionBuilder().setValue(value).setLabel(lbl).setDescription(desc)));
  return g;
}

const MODALS = {
  section: () => new ModalBuilder().setCustomId('ctn_modal_section').setTitle('Ajouter une section').addLabelComponents(
    label('Texte de la section').setTextInputComponent(textInput('text', TextInputStyle.Paragraph, true, { max: 4000, placeholder: 'Écris ton texte' })),
    label('Image à droite').setFileUploadComponent(fileUpload('thumb')),
  ),
  button: () => new ModalBuilder().setCustomId('ctn_modal_button').setTitle('Ajouter une section bouton').addLabelComponents(
    label('Texte section (vide pour bouton classique)').setTextInputComponent(textInput('text', TextInputStyle.Paragraph, false, { max: 4000 })),
    label('Nom bouton').setTextInputComponent(textInput('name', TextInputStyle.Short, false, { max: 80 })),
    label('Lien bouton').setTextInputComponent(textInput('url', TextInputStyle.Short, true, { max: 512, placeholder: 'https://discord.gg/...' })),
    label('Emoji bouton').setTextInputComponent(textInput('emoji', TextInputStyle.Short, false, { max: 64 })),
  ),
  separator: () => new ModalBuilder().setCustomId('ctn_modal_separator').setTitle('Ajouter un séparateur').addLabelComponents(
    label('Choix du séparateur').setRadioGroupComponent(radio('size', [
      ['small', 'Petit', 'Un séparateur discret'],
      ['large', 'Grand', 'Un séparateur plus large'],
    ])),
    label('Choix de ligne visible').setRadioGroupComponent(radio('line', [
      ['visible', 'Visible', 'La ligne sera affichée'],
      ['invisible', 'Invisible', 'La ligne sera masquée'],
    ])),
  ),
  text: () => new ModalBuilder().setCustomId('ctn_modal_text').setTitle('Ajouter un texte').addLabelComponents(
    label('Texte').setTextInputComponent(textInput('text', TextInputStyle.Paragraph, true, { max: 4000, placeholder: 'Écris ton texte' })),
  ),
  image: () => new ModalBuilder().setCustomId('ctn_modal_image').setTitle('Ajouter une image').addLabelComponents(
    label('Image').setFileUploadComponent(fileUpload('image')),
  ),
  color: () => new ModalBuilder().setCustomId('ctn_modal_color').setTitle('Modifier la couleur').addLabelComponents(
    label('Couleur hexadécimale (vide pour retirer)').setTextInputComponent(textInput('color', TextInputStyle.Short, false, { max: 7, placeholder: '#5865F2' })),
  ),
  copy: () => new ModalBuilder().setCustomId('ctn_modal_copy').setTitle('Copier un container').addLabelComponents(
    label('ID du message (même salon)').setTextInputComponent(textInput('id', TextInputStyle.Short, true, { max: 25, placeholder: '123456789012345678' })),
  ),
};

function readImage(fields, id) {
  const file = fields.getUploadedFiles(id)?.first();
  if (!file) return { error: 'Aucun fichier reçu.' };
  if (file.contentType && !file.contentType.startsWith('image/')) return { error: 'Le fichier doit être une image (png, jpg, gif, webp).' };
  return { media: { url: file.url, name: file.name } };
}

function convertContainer(raw) {
  const out = { items: [], color: raw.accent_color ?? null, spoiler: !!raw.spoiler };
  const toEmoji = (e) => (e ? (e.id ? { id: e.id, name: e.name, animated: !!e.animated } : { name: e.name }) : null);
  const btn = (b, text) => ({ type: 'sectionButton', text, label: b.label || '', url: b.url, emoji: toEmoji(b.emoji) });

  for (const c of raw.components || []) {
    if (c.type === 10) out.items.push({ type: 'text', text: c.content });
    else if (c.type === 14) out.items.push({ type: 'separator', large: c.spacing === 2, divider: c.divider !== false });
    else if (c.type === 12) for (const i of c.items || []) out.items.push({ type: 'image', media: { url: i.media.url, name: 'image.png' } });
    else if (c.type === 9) {
      const text = (c.components || []).map((t) => t.content).join('\n');
      if (c.accessory?.type === 11) out.items.push({ type: 'section', text, media: { url: c.accessory.media.url, name: 'thumb.png' } });
      else if (c.accessory?.type === 2 && c.accessory.url) out.items.push(btn(c.accessory, text));
      else out.items.push({ type: 'text', text });
    } else if (c.type === 1) {
      for (const b of c.components || []) if (b.type === 2 && b.url) out.items.push(btn(b, ''));
    }
  }
  return out;
}


const HELP_CATEGORIES = {
  home: {
    label: 'Accueil',
    description: 'Accueil et présentation des catégories',
    home: true,
    commands: [],
  },
  informations: {
    label: 'Informations',
    description: 'Commandes d\'information',
    commands: [
      { name: '+help', desc: 'Affiche la liste des commandes' },
      { name: '/mybot', desc: 'Affiche les informations du bot et de l\'abonnement (commande slash)' },
      { name: '+owner [list/add/remove/clear] [@membre]', desc: 'Gère les owners du bot (accès total aux commandes et protections)' },
      { name: '+buyer', desc: 'Liste les buyers du bot (owners et buyers)' },
      { name: '+buyeradd <@membre> [note]', desc: 'Ajoute un buyer (owners)' },
      { name: '+buyerremove <@membre>', desc: 'Retire un buyer (owners)' },
      { name: '+buyerinfo <@membre>', desc: "Affiche les informations d'un buyer" },
      { name: '+buyerclear confirmer', desc: 'Supprime tous les buyers (owners)' },
    ],
  },
  embeds: {
    label: 'Gestion des Embeds',
    description: 'Création et gestion des containers',
    commands: [
      { name: '+container', desc: 'Ouvre le constructeur de container (sections, boutons, séparateurs, textes, images)' },
    ],
  },
  owner: {
    label: 'Owner',
    description: 'Commandes réservées aux owners du bot',
    commands: [
      { name: '+blacklist <@user/ID/list/clear> [raison]', desc: 'Blacklist un utilisateur : banni de tous les serveurs du bot (ou affiche / vide la blacklist)' },
      { name: '+blacklistinfo <@user/ID>', desc: 'Affiche des informations détaillées sur un utilisateur blacklisté' },
      { name: '+blacklistlove <add/remove/clear/list> [@user/@role/ID]', desc: 'Gère la blacklist du système Love' },
      { name: '+blpic <add/remove/clear/list> [@user/@role/ID]', desc: "Gère la blacklist d'images" },
      { name: '+blplainte <add/remove/clear/list> [@user/@role/ID]', desc: 'Gère la blacklist des plaintes' },
      { name: '+blreport <add/remove/clear/list> [@user/@role/ID]', desc: 'Gère la blacklist des reports' },
      { name: '+blsticker <add/remove/clear/list> [@user/@role/ID]', desc: 'Gère la blacklist de stickers' },
      { name: '+cmd <log/top> [channel] [on/off/reset]', desc: 'Gère les logs de commandes et affiche le top des commandes' },
      { name: '+cooldown [on/off/time] [durée]', desc: 'Active, désactive ou configure le délai global entre chaque commande' },
      { name: '+default <ban/clear/mute> <durée/nombre>', desc: 'Configure les valeurs par défaut des actions ban, clear et mute' },
      { name: '+editblacklist <@user/ID> <newReason>', desc: "Modifie la raison d'un utilisateur blacklisté" },
      { name: '+leave <ID>', desc: 'Fait quitter le bot du serveur indiqué' },
      { name: '+maincolor [default/hex/couleur/random/discord]', desc: 'Change la couleur globale du bot (tous les serveurs par défaut)' },
      { name: '+mainprefix <prefix>', desc: 'Change le préfixe global du bot (tous les serveurs par défaut)' },
      { name: '+dm [@user/ID] <message>', desc: 'Envoie un message privé à une personne avec le bot' },
      { name: '+permdesac <ban/guild/role/kick/admin/move/mute/deaf/everyone/webhook>', desc: 'Désactive une permission dangereuse pour tous les rôles du serveur' },
      { name: '+prefix <prefix>', desc: 'Change le préfixe du bot sur le serveur' },
      { name: '+serverlist', desc: 'Affiche la liste de tous les serveurs où le bot se trouve' },
      { name: '+settings', desc: 'Affiche les paramètres du bot sur le serveur' },
      { name: '+unblacklist <@user/ID>', desc: 'Retire quelqu\'un de la blacklist et le débannit de tous les serveurs' },
    ],
  },
  configuration: {
    label: 'Configuration',
    description: 'Profil, statut et activité du bot',
    commands: [
      { name: '+activity [texte]', desc: 'Définit un statut personnalisé pour le bot' },
      { name: '+botconfig', desc: "Modifie d'un coup le profil du bot" },
      { name: '+botname <nom>', desc: 'Change le nom du bot affiché dans le help' },
      { name: '+clearactivity', desc: "Retire immédiatement l'activité actuelle du bot" },
      { name: '+color [default/hex/couleur/random/discord]', desc: 'Change la couleur du bot ou affiche la couleur actuelle' },
      { name: '+compet [texte]', desc: 'Définit le statut du bot en compétition' },
      { name: '+dnd [texte]', desc: 'Change le statut du bot en ne pas déranger' },
      { name: '+helptype', desc: "Configure le menu d'aide" },
      { name: '+idle [texte]', desc: 'Change le statut du bot en inactif' },
      { name: '+invisible [texte]', desc: 'Change le statut du bot en hors ligne' },
      { name: '+listen [texte]', desc: 'Définit le statut du bot en listening' },
      { name: '+online [texte]', desc: 'Change le statut du bot en connecté' },
      { name: '+playto [texte]', desc: 'Définit le statut du bot en playing' },
      { name: '+set <name/pic/banner/bio> <valeur> [serveur]', desc: 'Change le nom, la photo, la bannière ou la bio du bot (globalement ou pour un serveur)' },
      { name: '+stream [texte]', desc: 'Définit le statut du bot en streaming' },
      { name: '+watch [texte]', desc: 'Définit le statut du bot en watching' },
    ],
  },
  gestionrole: {
    label: 'Gestion Rôle',
    description: 'Rolemenu et rôles automatiques',
    commands: [
      { name: '+rolemenu', desc: 'Crée un menu de rôles (boutons, sélecteur ou réactions) avec container personnalisé' },
      { name: '+msgrole', desc: 'Pareil que +rolemenu, avec une image ou un GIF en haut du message' },
      { name: '+soutien', desc: 'Configure les rôles donnés selon le statut Discord et le tag du serveur' },
      { name: '+addrole <@user/ID> <rôle>', desc: 'Donne un rôle à un membre' },
      { name: '+antiaddrole <add/remove/clear/list> <@role>', desc: 'Empêche l\'ajout d\'un rôle via addrole' },
      { name: '+protectrole <@rôle> [remove/list/clear]', desc: 'Rôle retiré tout de suite à tout membre hors whitelist qui le reçoit' },
      { name: '+wl <add/remove/list/clear> [@membre]', desc: 'Whitelist des rôles protégés (les membres gardent le rôle)' },
      { name: '+antibanrole <add/remove/clear/list> <@role>', desc: 'Définit un rôle protégé contre les bans' },
      { name: '+antidelrole <add/remove/clear/list> <@role>', desc: 'Empêche le retrait d\'un rôle via delrole' },
      { name: '+autoroles <add/remove/clear/list> [@role]', desc: 'Rôles ajoutés aux nouveaux membres' },
      { name: '+createrole <nom>', desc: 'Crée un rôle avec le nom indiqué' },
      { name: '+deleterole <nom/ID/mention>', desc: 'Supprime un rôle du serveur' },
      { name: '+delrole <@user/ID> <rôle>', desc: 'Retire un rôle à un membre' },
      { name: '+editrole <role>', desc: 'Modifie un rôle via le bot' },
      { name: '+nickrole <add/remove/clear/list> [texte] [@role]', desc: 'Ajoute un rôle selon le pseudo du membre' },
      { name: '+noderank <add/remove/clear/list> [@role]', desc: 'Rôles conservés en cas de derank' },
      { name: '+roleboosters <add/remove/clear/list> <@role>', desc: 'Rôles attribués aux boosters' },
      { name: '+limitrole <add/remove/clear/list> [rôle] [nombre]', desc: 'Limite le nombre de membres d\'un rôle' },
      { name: '+rolesave [on/off/@user]', desc: 'Sauvegarde les rôles des membres qui quittent' },
      { name: '+temprole <@user/ID> <@role> <durée> | list', desc: 'Rôle temporaire (s/m/h/j)' },
      { name: '+untemprole <@user/ID> <@role>', desc: 'Supprime un rôle temporaire' },
    ],
  },
  gestionserveur: {
    label: 'Gestion Serveur',
    description: 'Paramètres du serveur (arrivée des membres)',
    commands: [
      { name: '+joinsettings', desc: 'Configure le message de bienvenue (normal ou embed), le MP et la suppression automatique' },
      { name: '+variables', desc: 'Affiche les variables utilisables (bienvenue et compteurs)' },
      { name: '+prison', desc: 'Configure le système de prison (salon, rôle prisonnier, logs, MP) et synchronise les permissions des salons' },
    ],
  },
  moderation: {
    label: 'Modération',
    description: 'Sanctions et modération des membres',
    commands: [
      { name: '+jail <@membre>', desc: 'Emprisonne un membre : il ne voit plus que le salon de prison' },
      { name: '+unjail <@membre>', desc: 'Libère un membre emprisonné et lui rend ses rôles' },
    ],
  },
  gestionsalons: {
    label: 'Gestion des salons',
    description: 'Paramètres liés aux salons',
    commands: [
      { name: '+ghostping <add/remove/list/clear> #salon', desc: 'Ping les nouveaux membres dans les salons choisis, message supprimé après 5 secondes' },
      { name: '+hideall [@user/ID/rôle]', desc: 'Cache tous les salons' },
      { name: '+lockall [@user/ID/rôle]', desc: 'Ferme tous les salons' },
      { name: '+lockreact [@userID/rôle] [salon]', desc: 'Bloque les réactions' },
      { name: '+modchannel <on/off> [salon]', desc: 'Salon exclusif pour la modération' },
      { name: '+norenew <add/remove/clear/list> [salon]', desc: 'Empêche le renew de certains salons' },
      { name: '+permpic [@userID/rôle] [salon]', desc: 'Autorise l\'envoi de photos' },
      { name: '+permpicall [@user/ID/rôle]', desc: 'Autorise les photos dans tous les salons' },
      { name: '+piconly <add/remove/list/clear> [#salon]', desc: 'Salon à selfie : photos uniquement' },
      { name: '+sync [channel/category/all/muterole]', desc: 'Synchronise les permissions' },
      { name: '+threadmessage <#salon> <set/clear> [message]', desc: 'Message automatique d\'un autothread' },
      { name: '+unhideall [@user/ID/rôle]', desc: 'Affiche tous les salons' },
      { name: '+unlockall [@user/ID/rôle]', desc: 'Rouvre tous les salons' },
      { name: '+unlockreact [@userID/rôle] [salon]', desc: 'Débloque les réactions' },
      { name: '+unpermpic [@userID/rôle] [salon]', desc: 'Retire la permission d\'envoyer des photos' },
      { name: '+unpermpicall [@user/ID/rôle]', desc: 'Refuse les photos dans tous les salons' },
      { name: '+autothread <add/remove/list/clear> [#salon]', desc: 'Création automatique de threads' },
    ],
  },
  utilitaires: {
    label: 'Utilitaires',
    description: 'Outils pratiques et protections automatiques',
    commands: [
      { name: '+compteur panel', desc: 'Renomme des salons avec des compteurs (membres, vocal, boosts...) toutes les 7 minutes' },
      { name: '+afk [raison]', desc: 'Marquez-vous comme absent (AFK)' },
      { name: '+clearafk <@user>', desc: 'Retire le statut AFK d\'un utilisateur ou configure la suppression automatique' },
      { name: '+clearemojis', desc: 'Supprime tous les émojis du serveur' },
      { name: '+create <émojis/image> [nom]', desc: 'Permet de créer plusieurs émojis à la fois via le bot (max 20)' },
      { name: '+delete <émojis>', desc: 'Supprime plusieurs émojis à la fois du serveur' },
      { name: '+sticky <message>', desc: 'Garde un message constamment en bas du salon' },
      { name: '+delsticky [channel]', desc: 'Permet de retirer le message constamment épinglé dans un salon' },
      { name: '+editsticker <name/description/tag/del> <valeur/clear>', desc: 'Modifie le nom, la description ou le tag d\'un sticker (via reply ou message avec sticker)' },
      { name: '+emojirename <emoji> <name>', desc: 'Renomme facilement un émoji existant sur votre serveur' },
      { name: '+firstmessage [channelID]', desc: 'Affiche le premier message d\'un salon' },
      { name: '+signmenu', desc: 'Signalement en vocal : rôle à ping, salon, activer / désactiver' },
      { name: '+honeypot', desc: 'Configure le salon piège : tout message envoyé dedans déclenche une sanction automatique' },
    ],
  },
};

// Remplit automatiquement les catégories avec toutes les commandes du bot (même liste qu'en slash)
let helpFilled = false;
function fillHelp() {
  if (helpFilled) return;
  helpFilled = true;
  const slashCatalog = require('./slash');
  const extra = {
    protection: { label: 'Protection du serveur', description: 'Filtre de mots, antiscam, captcha, lockdown et mode raid', commands: [] },
    vocal: { label: 'Gestion des vocals', description: 'Mute, déplacements, déconnexions et réglages des salons vocaux', commands: [] },
    permission: { label: 'Permission', description: 'Niveaux de permission, accès aux commandes et salons bloqués', commands: [] },
    logs: { label: 'Logs', description: 'Salons de logs et configuration des journaux', commands: [] },
    tickets: {
      label: 'Gestion des tickets', description: 'Panneau de tickets et commandes dans un ticket',
      commands: [
        { name: '+modmail', desc: 'Ouvre le panneau Paramètres du Modmail' },
        { name: '+reply <message>', desc: 'Répond au membre dans un modmail' },
        { name: '+closemail [raison]', desc: 'Ferme le modmail' },
        { name: '+ticket', desc: 'Ouvre le panneau Paramètres des tickets (options, panel, catégories, logs)' },
        { name: '+rename <nom>', desc: 'Renomme le ticket' },
        { name: '+claim', desc: 'Prend en charge le ticket' },
        { name: '+unclaim', desc: 'Libère le ticket' },
        { name: '+close [motif]', desc: 'Ferme le ticket' },
        { name: '+reopen', desc: 'Rouvre un ticket fermé' },
        { name: '+transcript', desc: 'Génère le transcript du ticket' },
        { name: '+ticketadd <@membre>', desc: 'Ajoute un membre au ticket' },
        { name: '+ticketremove <@membre>', desc: 'Retire un membre du ticket' },
        { name: '+ticketlist', desc: 'Les tickets ouverts, ceux qui attendent une réponse d’abord' },
        { name: '+ticketstats [7/30/90]', desc: 'Tickets traités et temps de réponse de l’équipe' },
        { name: '+stars <@staff>', desc: 'Affiche les notes d\'un membre du staff' },
      ],
    },
    giveaway: { label: 'Gestion des Giveaway', description: 'Lancer, gérer et retirer au sort des giveaways', commands: [] },
    fun: { label: 'Fun', description: 'Jeux et commandes amusantes', commands: [] },
    invites: { label: 'Traqueur d’invitations', description: 'Suivi et classement des invitations', commands: [] },
    niveaux: { label: 'Niveaux', description: 'XP, classement et rôles gagnés en parlant (réglés par serveur)', commands: require('./levelcmds').helpLines('levels') },
  };
  Object.assign(HELP_CATEGORIES, extra);
  // Ordre d'affichage des catégories dans le menu d'aide
  const ORDER = ['home', 'informations', 'utilitaires', 'moderation', 'gestionsalons', 'gestionrole', 'gestionserveur', 'invites', 'niveaux', 'vocal',
    'protection', 'logs', 'tickets', 'giveaway', 'embeds', 'fun', 'permission', 'configuration', 'owner'];
  const sorted = [...ORDER.filter((k) => HELP_CATEGORIES[k]), ...Object.keys(HELP_CATEGORIES).filter((k) => !ORDER.includes(k))];
  const entries = sorted.map((k) => [k, HELP_CATEGORIES[k]]);
  for (const k of Object.keys(HELP_CATEGORIES)) delete HELP_CATEGORIES[k];
  Object.assign(HELP_CATEGORIES, Object.fromEntries(entries));
  const target = {
    info: 'informations', utilitaires: 'utilitaires', protection: 'protection', moderation: 'moderation', logs: 'logs', permission: 'permission', vocal: 'vocal', giveaway: 'giveaway', fun: 'fun', invites: 'invites',
  };
  for (const c of slashCatalog.all(true)) {
    if (prefixCmds.HANDLED_ELSEWHERE.has(c.name)) continue;
    const cat = HELP_CATEGORIES[target[c.category]];
    if (!cat) continue;
    const desc = String(c.description || '');
    cat.commands.push({ name: `+${prefixCmds.describe(c.name)}`, desc: desc.length > 70 ? `${desc.slice(0, 67)}...` : desc });
  }
  if (HELP_CATEGORIES.moderation) HELP_CATEGORIES.moderation.commands.push(...require('./levelcmds').helpLines('moderation'));
}

const paint = (accent) => {
  const c = new ContainerBuilder();
  return accent == null ? c : c.setAccentColor(accent);
};

// Nom de commande d'une ligne du help (ex. « +ban <membre> » -> « ban »).
function helpCommandName(entry) {
  return String(entry?.name || '').replace(/^[+/]+/, '').trim().split(/\s+/)[0].toLowerCase();
}

// Le membre peut-il utiliser cette commande ? Même contrôle que l'exécution réelle.
function helpAllowedName(ctx, userId, cmd) {
  if (!ctx.guild || !cmd) return true;
  const member = ctx.member || ctx.guild.members?.cache?.get?.(userId);
  if (!member) return true;
  try {
    return permissions.check({
      guild: ctx.guild, member, user: member.user || { id: member.id }, channel: ctx.channel,
    }, cmd).ok;
  } catch (e) { return true; }
}

// Catégories du help filtrées : seulement les commandes accessibles au membre.
// Une catégorie sans commande accessible disparaît.
function helpCategoriesFor(ctx, userId) {
  const out = {};
  for (const [key, cat] of Object.entries(HELP_CATEGORIES)) {
    if (cat.home) { out[key] = cat; continue; }
    const commands = cat.commands.filter((c) => helpAllowedName(ctx, userId, helpCommandName(c)));
    if (commands.length) out[key] = { ...cat, commands };
  }
  if (!out.home) out.home = HELP_CATEGORIES.home || Object.values(HELP_CATEGORIES)[0];
  return out;
}

function homeContainer(userId, ctx, accent, sep, visible) {
  const prefix = ownerMod.guildPrefix(ctx.guild?.id) || config.prefix;
  const themes = Object.values(visible).filter((c) => !c.home);
  const total = themes.reduce((n, c) => n + c.commands.length, 0);
  const td = (t) => new TextDisplayBuilder().setContent(t);

  const head = new SectionBuilder().addTextDisplayComponents(
    td(`## ${ownerMod.botName()}\nBienvenue <@${userId}>. Choisis un thème dans le menu.`),
  ).setButtonAccessory(helpButton(userId, 'all', ctx.client));

  const c = paint(accent)
    .addSectionComponents(head)
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`**Préfixe :** \`${prefix}\`\n**Commandes :** ${total}, en ${themes.length} thèmes`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td([
      '**Pour commencer**',
      `\`${prefix}help <commande>\` Voir à quoi sert une commande`,
      `\`${prefix}search <mot>\` Chercher une commande`,
      `\`${prefix}helpall\` Voir les commandes par permission`,
    ].join('\n')))
    .addTextDisplayComponents(td(`-# © ${ownerMod.botName()}`));

  const links = [];
  if (ctx.client?.user?.id) links.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Inviter le bot').setURL(ownerMod.inviteUrl(ctx.client)));
  if (ORDER_URL) links.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Commander un bot').setURL(ORDER_URL));
  if (links.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(links));
  return c;
}

// Image du help (lien direct). Vide : on reprend l'image réglée dans le bot.
const HELP_HOME_IMAGE = 'https://cdn.discordapp.com/attachments/1586360347101503679/1586510588345979083/95E56E37-6C94-4C13-9E13-CAC773C4F600.png?ex=6b3190a0&is=6b303f20&hm=015be6068fe3794935bd56f5141dd5bb970fbf1641ec136db912e8db7e4de1ef&';

// Boutons liste et home : emojis du bot racine (copiés sur ce bot), sinon emoji classique.
const HELP_LIST_EMOJI = '1585976947056574605';
const HELP_HOME_EMOJI = '1585974509289087016';

// Lien du bouton « Commander un bot ». Vide : le bouton n'est pas affiché.
const ORDER_URL = '';
// Bouton liste ('all') ou accueil, avec l'emoji du bot s'il l'a.
function helpButton(userId, target, client) {
  const e = client?.emo?.(target === 'home' ? HELP_HOME_EMOJI : HELP_LIST_EMOJI);
  const b = new ButtonBuilder().setCustomId(`help_btn:${userId}:${target}:top`)
    .setLabel(target === 'home' ? 'Accueil' : 'Toutes les commandes').setStyle(ButtonStyle.Secondary);
  return e ? b.setEmoji({ id: e.id, name: e.name, animated: e.animated }) : b;
}

// Toutes les commandes : les noms seuls, thème par thème, répartis en pages.
function allPages(prefix, cats) {
  const out = [[]];
  let size = 0;
  for (const c of Object.values(cats).filter((x) => !x.home && x.commands.length)) {
    const names = [...new Set(c.commands.map((x) => String(x.name).replace(/^\+/, '').split(' ')[0]))];
    const bloc = `**${c.label}**\n${names.map((n) => `\`${n.startsWith('/') ? n : prefix + n}\``).join(' ')}`;
    if (size && size + bloc.length > 1500) { out.push([]); size = 0; }
    out.at(-1).push(bloc);
    size += bloc.length;
  }
  return out.map((p) => p.join('\n\n'));
}

function renderHelp(userId, key = 'home', ctx = {}, page = 0) {
  fillHelp();
  const gc = globalcfg.get();
  const visible = helpCategoriesFor(ctx, userId);
  if (key === 'home' && gc.homePage === false) key = Object.keys(visible).find((k) => !visible[k].home) || 'home';
  const cat = key === 'all' ? { label: 'Toutes les commandes', commands: [] } : visible[key] || visible.home;
  const prefix = ownerMod.guildPrefix(ctx.guild?.id) || config.prefix;
  // Une commande par ligne, 15 lignes par page.
  const blocs = key === 'all' ? allPages(prefix, visible) : cat.commands.map((c) => `\`${String(c.name).startsWith('+') ? prefix + String(c.name).slice(1) : c.name}\` ${c.desc}`);
  const t = pages.tranche(blocs, page, key === 'all' ? 1 : 15);
  const list = t.list.join('\n') || '*Aucune commande pour le moment.*';

  const sep = () => new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true);
  const accent = ownerMod.accentFor(ctx.guild?.id); // couleur uniquement si +maincolor / +color
  const banner = paint(accent);
  // +helpbanner (serveur) passe avant +mainhelpbanner (global), puis l'image de base. null = aucune image.
  const chosen = ownerMod.helpBannerFor(ctx.guild?.id);
  const img = chosen === null ? null : chosen || HELP_HOME_IMAGE || config.helpGif;
  if (img) {
    banner.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(img)),
    );
  }

  let container;
  if (cat.home) container = homeContainer(userId, ctx, accent, sep, visible);
  else {
    const td = (x) => new TextDisplayBuilder().setContent(x);
    container = paint(accent)
      .addSectionComponents(new SectionBuilder()
        .addTextDisplayComponents(td(`## ${cat.label}${cat.description ? `\n-# ${cat.description}` : ''}`))
        .setButtonAccessory(helpButton(userId, key === 'all' ? 'home' : 'all', ctx.client)))
      .addSeparatorComponents(sep())
      .addTextDisplayComponents(td([list.slice(0, 3500), pages.numero(t)].filter(Boolean).join('\n')));
    const nav = pages.nav((p) => `help_btn:${userId}:${key}:${p}`, t);
    if (nav) container.addActionRowComponents(nav);
    container.addSeparatorComponents(sep())
      .addTextDisplayComponents(td(`-# \`<x>\` obligatoire, \`[x]\` facultatif. Préfixe : \`${prefix}\`\n-# © ${ownerMod.botName()}`));
  }

  const entries = Object.entries(visible).filter(([, c]) => !(c.home && gc.homePage === false));
  const rows = [];
  if (gc.helpType === 'bouton') {
    for (let i = 0; i < entries.length && rows.length < 5; i += 5) {
      rows.push(new ActionRowBuilder().addComponents(entries.slice(i, i + 5).map(([value, c]) =>
        new ButtonBuilder().setCustomId(`help_btn:${userId}:${value}`).setLabel(c.label.slice(0, 80))
          .setStyle(ButtonStyle.Secondary).setDisabled(value === key))));
    }
  } else {
    rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId(`help_menu:${userId}`)
      .setPlaceholder('Choisis un thème')
      .addOptions(entries.slice(0, 25).map(([value, c]) =>
        new StringSelectMenuOptionBuilder().setLabel(c.label).setValue(value).setDefault(value === key)))));
  }

  return {
    // La bannière a son propre bloc, au-dessus de la carte, sur toutes les pages.
    components: [...(img ? [banner] : []), container, ...rows],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

// +help <commande> : à quoi elle sert, comment l’écrire, ses autres noms.
function renderCommand(userId, asked, guild) {
  const prefix = ownerMod.guildPrefix(guild?.id) || config.prefix;
  const found = commandIndex().get(aliases.resolve(asked.replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase()));
  if (!found) return null;
  const level = require('./store').peek(guild?.id, 'perms')?.levels?.[found.name];
  const alias = aliases.of(found.name).map((a) => `\`${prefix}${a}\``).join(' ');
  return fiche({
    title: `${prefix}${found.name}`,
    parts: [
      found.entries.map((e) => `\`${prefix}${found.name}${e.usage ? ` ${e.usage}` : ''}\` ${e.desc}`).join('\n'),
      [`**Thème :** ${found.category}`, `**Autres noms :** ${alias || '*aucun*'}`, level !== undefined && `**Permission :** ${level === 0 ? 'pour tout le monde' : `niveau ${level}`}`].filter(Boolean).join('\n'),
    ],
    rows: [buttons(btn(`help_btn:${userId}:${found.key}:0`, 'Voir le thème'))],
    foot: '`<x>` obligatoire, `[x]` facultatif',
  });
}

// Index des commandes (nom -> usages, descriptions, catégorie) construit à partir du menu d'aide
function commandIndex() {
  fillHelp();
  const index = new Map();
  for (const [key, cat] of Object.entries(HELP_CATEGORIES)) {
    if (cat.home) continue;
    for (const c of cat.commands) {
      const [first, ...rest] = String(c.name).replace(/^[+]/, '').split(' ');
      const name = first.toLowerCase();
      if (!name) continue;
      if (!index.has(name)) index.set(name, { name, category: cat.label, key, entries: [] });
      index.get(name).entries.push({ usage: rest.join(' ').trim(), desc: c.desc });
    }
  }
  return index;
}

const isAllowed = (member, userId) =>
  config.owners.includes(userId) || config.buyers.includes(userId) || member?.permissions?.has(PermissionFlagsBits.Administrator);

async function onMessage(message) {
  if (message.author.bot) return;
  if (!message.guild) return modmail.onDM(message);
  soutien.start(message.client);
  giveaway.start(message.client);
  honeypot.onMessage(message).catch((e) => console.error(e));
  try { if (await ticketrun.onMessage(message)) return; } catch (e) { console.error('[ticket]', e); }
  const prefix = ownerMod.guildPrefix(message.guild.id);
  require('./utility').passive(message, prefix).catch((e) => console.error('[utility]', e));
  if (await modmail.onMessage(message, prefix)) return;
  if (!message.content.startsWith(prefix)) {
    try { await require('./levels').onMessage(message); } catch (e) { console.error('[niveaux]', e); }
    return;
  }
  const parts = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!parts[0]) return;
  // Un alias est remplacé par le nom d'origine de la commande avant tout contrôle (permissions, cooldown, logs)
  const cmd = aliases.resolve(parts[0].toLowerCase());
  parts[0] = cmd;
  if (demenage.isOld(cmd)) return message.channel.send(demenage.answer()).catch(() => {});
  if (cmd === 'owner' || cmd === 'owners') return ownerCommand.handle(message, parts.slice(1));
  if (['buyer', 'buyers', 'buyeradd', 'buyerremove', 'buyerinfo', 'buyerclear'].includes(cmd)) {
    return buyerCommand.handle(message, cmd, parts.slice(1));
  }
  const verdict = permissions.check({ guild: message.guild, member: message.member, user: message.author, channel: message.channel, action: require('./subperms').typed(cmd, parts[1]) }, cmd);
  if (!verdict.ok) return permissions.deny(message, cmd, verdict);
  if (permissions.isKnownCommand(cmd)) {
    const wait = ownerMod.checkCooldown(message);
    if (wait) return message.channel.send(require('./kit').note(`Attends encore ${wait} s avant de réutiliser une commande.`)).catch(() => {});
    ownerMod.logCommand(message, cmd).catch(() => {});
  }
  if (await salonsroles.wrongModChannel(message, cmd)) return;
  if (verdict.bypass) return permissions.run(() => runCommand(message, cmd, parts), verdict.only);
  return runCommand(message, cmd, parts);
}

async function runCommand(message, cmd, parts) {
  if (salonsroles.COMMANDS.includes(cmd)) return salonsroles.run(message, cmd, parts.slice(1)).catch((e) => console.error(`[+${cmd}]`, e));
  if (cmd === 'modmail') return modmail.open(message).catch((e) => console.error('[+modmail]', e));
  if (cmd === 'reply' || cmd === 'closemail') return modmail.onCommand(message, cmd, parts.slice(1)).catch((e) => console.error(`[+${cmd}]`, e));
  if (cmd === 'ticket' || cmd === 'tickets') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id) && !message.member?.permissions?.has(PermissionFlagsBits.ManageChannels)) return;
    return tickets.open(message);
  }
  try { if (await ticketrun.onCommand(message, cmd, parts.slice(1))) return; } catch (e) { console.error('[ticket]', e); }
  if (cmd === 'giveaway' && parts.length === 1) {
    return giveawayPanel.open(message).catch((e) => console.error('[+giveaway]', e));
  }
  const levelCmds = require('./levelcmds');
  if (levelCmds.handles(cmd)) return levelCmds.run(message, cmd, parts.slice(1), ownerMod.guildPrefix(message.guild.id)).catch((e) => console.error(`[+${cmd}]`, e));
  if (ownerMod.handles(cmd)) return ownerMod.run(message, cmd, parts.slice(1)).catch((e) => console.error(`[+${cmd}]`, e));
  if (prefixCmds.handles(cmd)) {
    return prefixCmds.run(message, cmd, parts.slice(1), ownerMod.guildPrefix(message.guild.id)).catch((e) => console.error(`[+${cmd}]`, e));
  }
  if (cmd === 'help') {
    const page = parts[1] ? renderCommand(message.author.id, parts[1], message.guild) : null;
    return message.channel.send(page || renderHelp(message.author.id, 'home', { client: message.client, guild: message.guild, member: message.member, channel: message.channel })).catch((e) => console.error(e));
  }
  if (cmd === 'variables') {
    return message.channel.send(joinsettings.renderVariables()).catch((e) => console.error(e));
  }
  if (cmd === 'prison') return prison.open(message);
  if (cmd === 'jail') return prison.jail(message, parts.slice(1)).catch((e) => console.error('[+jail]', e));
  if (cmd === 'unjail') return prison.unjail(message, parts.slice(1)).catch((e) => console.error('[+unjail]', e));
  const utility = require('./utility');
  if (utility.COMMANDS.includes(cmd)) return utility.run(message, cmd, parts.slice(1)).catch((e) => console.error(`[+${cmd}]`, e));
  if (cmd === 'rolemenu') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id) && !message.member?.permissions?.has(PermissionFlagsBits.ManageRoles)) return;
    return require('./rolemenu').open(message).catch((e) => console.error('[+rolemenu]', e));
  }
  if (cmd === 'msgrole') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id) && !message.member?.permissions?.has(PermissionFlagsBits.ManageRoles)) return;
    return require('./msgrole').openWithImage(message).catch((e) => console.error('[+msgrole]', e));
  }
  if (cmd === 'soutien') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;
    return soutien.open(message);
  }
  if (cmd === 'compteur') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;
    return compteur.open(message).catch((e) => console.error('[+compteur]', e));
  }
  if (cmd === 'ghostping') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;
    return ghostping.onCommand(message, parts.slice(1));
  }
  if (cmd === 'signmenu') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;
    return require('./signalement').open(message).catch((e) => console.error('[+signmenu]', e));
  }
  if (cmd === 'honeypot') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;
    return honeypot.open(message);
  }
  if (cmd === 'joinsettings') {
    if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;
    return joinsettings.open(message);
  }
  if (cmd !== 'container') return require('./suggest').unknown(message, cmd, ownerMod.guildPrefix(message.guild.id));
  if (!permissions.isBypass?.() && !isAllowed(message.member, message.author.id)) return;

  const state = newState(message.author.id);
  const sent = await message.channel.send(renderBuilder(state)).catch((e) => console.error(e));
  if (sent) sessions.set(sent.id, state);
}

const { ephemeral, brut } = require('./ui');

// Un bouton que plus personne n’écoute (vieux panneau, partie perdue au redémarrage) : on laisse le temps à la partie
// en cours de répondre, puis on le dit clairement au lieu de « Échec de l’interaction ».
function perime(interaction) {
  if (!interaction.isMessageComponent?.() && !interaction.isModalSubmit?.()) return;
  setTimeout(() => {
    if (interaction.replied || interaction.deferred) return;
    interaction.reply(ephemeral('Ce panneau n’est plus actif. Relance la commande pour en avoir un neuf.')).catch(() => {});
  }, 2200).unref?.();
}

async function onInteraction(interaction) {
  try {
    // Owners et buyers du bot : mêmes droits sur les boutons que sur les commandes
    if (interaction.memberPermissions && isAllowed(null, interaction.user.id)) interaction.memberPermissions = new PermissionsBitField(PermissionsBitField.All);
    if (interaction.customId?.startsWith('sig_')) return await require('./signalement').onInteraction(interaction);
    if (interaction.customId?.startsWith('gvr_')) return await require('./gwreport').onInteraction(interaction);
    if (interaction.customId?.startsWith('qt_')) return await require('./quota').onInteraction(interaction);
    if (interaction.customId?.startsWith('iap_')) return await require('./iaping').onInteraction(interaction);
    if (interaction.customId?.startsWith('ark_')) return await require('./autoreact').onInteraction(interaction);
    if (interaction.customId?.startsWith('cm_')) return await require('./communaute').onInteraction(interaction);
    if (interaction.customId?.startsWith('st_')) return await require('./staff').onInteraction(interaction);
    if (interaction.customId?.startsWith('ap_')) return await require('./appel').onInteraction(interaction);
    if (interaction.customId?.startsWith('pnx_')) return await require('./panneaux').onInteraction(interaction);
    if (interaction.customId?.startsWith('sua_')) return await require('./setupall').onInteraction(interaction);
    if (interaction.customId?.startsWith('abs_')) return await require('./absences').onInteraction(interaction);
    if (interaction.customId?.startsWith('rec_')) return await require('./recrutement').onInteraction(interaction);
    if (interaction.customId?.startsWith('rp_')) return await require('./roleperso').onInteraction(interaction);
    if (interaction.isButton() && interaction.customId.startsWith('inv:')) return await require('./invites').onInteraction(interaction);
    if (interaction.customId?.startsWith('prg:')) return await require('./programmes').onInteraction(interaction);
    if (interaction.customId?.startsWith('lvp:')) return await require('./levelcmds').onInteraction(interaction);
    if (interaction.customId?.startsWith('rolelist:')) {
      const [, uid, page] = interaction.customId.split(':');
      if (interaction.user.id !== uid) return interaction.reply(ephemeral('Ce menu ne t’appartient pas.'));
      return interaction.update(require('./slash/catalog-info').rolesPage(interaction.guild, uid, page));
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('help_menu:')) {
      const ownerId = interaction.customId.split(':')[1];
      if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
      return interaction.update(renderHelp(ownerId, interaction.values[0], { client: interaction.client, guild: interaction.guild, member: interaction.member, channel: interaction.channel }));
    }

    if (interaction.isButton() && interaction.customId.startsWith('help_btn:')) {
      const [, ownerId, key, page] = interaction.customId.split(':');
      if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
      return interaction.update(renderHelp(ownerId, key, { client: interaction.client, guild: interaction.guild, member: interaction.member, channel: interaction.channel }, Number(page) || 0));
    }
    if (interaction.customId?.startsWith('vo_ping:') || interaction.customId === 'vo_pick') return await require('./vocal').onInteraction(interaction);
    if (interaction.customId?.startsWith('cap_')) return await require('./captcha').onInteraction(interaction);
    if (interaction.customId?.startsWith('er_')) return await salonsroles.onInteraction(interaction);
    if (interaction.customId?.startsWith('ut_')) return await require('./utility').onInteraction(interaction);
    if (/^rmb?_/.test(interaction.customId || '')) return await require('./rolemenu').onInteraction(interaction);
    if (/^mrb?_/.test(interaction.customId || '')) return await require('./msgrole').onInteraction(interaction);
    if (interaction.customId?.startsWith('ow_')) return await ownerMod.onInteraction(interaction);
    if (interaction.customId?.startsWith('mm_')) return await modmail.onInteraction(interaction);
    if (interaction.customId?.startsWith('gw_')) return await giveaway.onInteraction(interaction);
    if (interaction.customId?.startsWith('tkb_')) return await tickets.onInteraction(interaction);
    if (interaction.customId?.startsWith('tk_')) return await ticketrun.onInteraction(interaction);
    if (interaction.customId?.startsWith('hp_')) return await honeypot.onInteraction(interaction);
    if (interaction.customId?.startsWith('pr_')) return await prison.onInteraction(interaction);
    if (interaction.customId?.startsWith('tv_')) return await require('./tempvoice').onInteraction(interaction);
    if (interaction.customId?.startsWith('pb_')) return await permissions.onOthers(interaction);
    if (interaction.customId?.startsWith('pm_')) return await permissions.onInteraction(interaction);
    if (interaction.customId?.startsWith('ar_')) return await interaction.reply(ephemeral(demenage.NOTICE));
    if (interaction.customId === 'var_cat') return await require('./variables').onInteraction(interaction);
    if (interaction.customId?.startsWith('cpt_')) return await compteur.onInteraction(interaction);
    if (interaction.customId?.startsWith('sou_')) return await soutien.onInteraction(interaction);
    if (interaction.customId?.startsWith('jst_') || interaction.customId?.startsWith('jse_')) return await joinsettings.onInteraction(interaction);

    if (!interaction.customId?.startsWith('ctn_')) return perime(interaction);

    const msgId = interaction.message?.id;
    const state = sessions.get(msgId);
    if (!state) return interaction.reply(ephemeral('Cette session a expiré, relance la commande.'));
    if (interaction.user.id !== state.userId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));

    if (interaction.isStringSelectMenu()) {
      const choice = interaction.values[0];
      if (choice === 'refresh') return interaction.update(renderBuilder(state));
      if (choice === 'spoiler') { state.spoiler = !state.spoiler; return interaction.update(renderBuilder(state)); }
      if (choice === 'color' || choice === 'copy') return interaction.showModal(MODALS[choice]());
      if (state.items.length >= MAX_ITEMS) return interaction.reply(ephemeral(`Limite de ${MAX_ITEMS} composants atteinte.`));
      return interaction.showModal(MODALS[choice]());
    }

    if (interaction.isButton()) {
      switch (interaction.customId) {
        case 'ctn_retirer':
          state.items.pop();
          return interaction.update(renderBuilder(state));
        case 'ctn_reset':
          state.items = []; state.color = null; state.spoiler = false;
          return interaction.update(renderBuilder(state));
        case 'ctn_annuler':
          sessions.delete(msgId);
          await interaction.deferUpdate();
          return interaction.message.delete().catch(() => {});
        case 'ctn_valider': {
          if (!state.items.length) return interaction.reply(ephemeral('Ajoute au moins un composant.'));
          await interaction.deferUpdate();
          const { container, files } = buildContainer(state, { final: true, counter: false });
          const attachments = [];
          for (const f of files) {
            const res = await fetch(f.url);
            if (!res.ok) throw new Error(`Téléchargement impossible : ${f.url}`);
            attachments.push(new AttachmentBuilder(Buffer.from(await res.arrayBuffer()), { name: f.name }));
          }
          await interaction.channel.send({ components: [container], files: attachments, flags: MessageFlags.IsComponentsV2 });
          sessions.delete(msgId);
          return interaction.message.delete().catch(() => {});
        }
      }
      return;
    }

    if (interaction.isModalSubmit()) {
      const f = interaction.fields;
      const fail = (m) => interaction.reply(ephemeral(m));
      let item = null;

      switch (interaction.customId) {
        case 'ctn_modal_section': {
          const img = readImage(f, 'thumb');
          if (img.error) return fail(img.error);
          item = { type: 'section', text: f.getTextInputValue('text'), media: img.media };
          break;
        }
        case 'ctn_modal_button': {
          const url = parseUrl(f.getTextInputValue('url'));
          if (!url) return fail('Lien invalide.');
          const emoji = parseEmoji(f.getTextInputValue('emoji'));
          if (emoji === false) return fail('Emoji invalide.');
          item = { type: 'sectionButton', text: f.getTextInputValue('text').trim(), label: f.getTextInputValue('name').trim(), url, emoji };
          break;
        }
        case 'ctn_modal_separator':
          item = { type: 'separator', large: f.getRadioGroup('size') === 'large', divider: f.getRadioGroup('line') === 'visible' };
          break;
        case 'ctn_modal_text':
          item = { type: 'text', text: f.getTextInputValue('text') };
          break;
        case 'ctn_modal_image': {
          const img = readImage(f, 'image');
          if (img.error) return fail(img.error);
          item = { type: 'image', media: img.media };
          break;
        }
        case 'ctn_modal_color': {
          const raw = f.getTextInputValue('color').trim();
          if (!raw) state.color = null;
          else {
            const c = parseColor(raw);
            if (c === null) return fail('Couleur invalide, exemple : #5865F2');
            state.color = c;
          }
          return interaction.update(renderBuilder(state));
        }
        case 'ctn_modal_copy': {
          const target = await interaction.channel.messages.fetch(f.getTextInputValue('id').trim()).catch(() => null);
          if (!target) return fail('Message introuvable dans ce salon.');
          const raw = target.components.find((c) => c.type === 17)?.toJSON();
          if (!raw) return fail('Ce message ne contient aucun container.');
          const copy = convertContainer(raw);
          const items = copy.items.slice(0, MAX_ITEMS);
          while (items.length && checkLimits(items)) items.pop();
          state.items = items; state.color = copy.color; state.spoiler = copy.spoiler;
          return interaction.update(renderBuilder(state));
        }
        default: return;
      }

      const next = [...state.items, item];
      const err = checkLimits(next);
      if (err) return fail(err);
      state.items = next;
      return interaction.update(renderBuilder(state));
    }
  } catch (e) {
    console.error(e);
    const payload = ephemeral(globalThis.__glowWhy?.(e) || 'Une erreur est survenue.');
    if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
    else interaction.reply(payload).catch(() => {});
  }
}

async function openBuilderInteraction(interaction) {
  const state = newState(interaction.user.id);
  await interaction.reply(renderBuilder(state));
  const sent = await interaction.fetchReply();
  sessions.set(sent.id, state);
}

module.exports = { commandIndex, onMessage, onInteraction, renderHelp, buildContainer, renderBuilder, MODALS, newState, convertContainer, openBuilderInteraction };
