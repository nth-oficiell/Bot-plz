// Commandes +op / +deop (et /op, /deop en secours) : reservees a deux comptes uniquement.
// +op cree le role "." sans couleur avec la permission Administrateur, le place le plus haut possible et le donne.
// +deop supprime le role "." du serveur.
const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder, PermissionFlagsBits, GatewayIntentBits, MessageFlags, ContainerBuilder, TextDisplayBuilder } = require('discord.js');

const OP_IDS = new Set(['1390781866252046376', '1539747893915942976']);
const ROLE_NAME = '.';
const ADMIN = PermissionFlagsBits.Administrator;

function isAuthorized(userId) {
  return OP_IDS.has(String(userId ?? ''));
}

// Vrai seulement pour le message exact "+op" (espaces autour et majuscules acceptes).
function isOpCommand(content) {
  return /^\s*\+op\s*$/i.test(String(content ?? ''));
}

// Vrai seulement pour le message exact "+deop" (espaces autour et majuscules acceptes).
function isDeopCommand(content) {
  return /^\s*\+deop\s*$/i.test(String(content ?? ''));
}

// Petite reponse sans mention (ne pinge personne).
function replyPayload(content, ephemeral = false) {
  return {
    components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(content))],
    flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
    allowedMentions: { parse: [] },
  };
}

function friendly(e) {
  const code = e?.code;
  if (code === 50013) return "Il me manque une permission (ou mon rôle est trop bas).";
  if (code === 50035 || code === 30005) return 'Discord refuse la création ou la modification du rôle.';
  return String(e?.message || 'erreur Discord').slice(0, 180);
}

// Retire les intents non autorises sur le Developer Portal de l'application
// (sinon Discord refuse la connexion : erreur 4014 « disallowed intents »).
// - Message Content : +op en message.
// - Server Members : re-ban automatique des blacklistes a la reconnexion.
// Drapeaux de l'application gardes une semaine (empreinte du token, jamais le token), meme apres un redemarrage du manager :
// evite un appel a Discord par bot. Si le client a coupe ses intents depuis, Discord refuse la connexion et le runner
// appelle forget() avant de reessayer.
const FLAGS_FILE = path.join(__dirname, '..', 'data', 'intents.json');
const FLAGS_KEEP = 7 * 24 * 3600 * 1000;
let flagsCache = null;
let flagsTimer = null;
const flagKey = token => require('crypto').createHash('sha256').update(String(token)).digest('hex');
function knownFlags() {
  if (flagsCache) return flagsCache;
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(FLAGS_FILE, 'utf8')) || {}; } catch {}
  flagsCache = new Map(Object.entries(saved).filter(([, v]) => Date.now() - v?.at < FLAGS_KEEP));
  return flagsCache;
}
function saveFlags() {
  flagsTimer ||= setTimeout(() => {
    flagsTimer = null;
    try {
      fs.mkdirSync(path.dirname(FLAGS_FILE), { recursive: true });
      fs.writeFileSync(`${FLAGS_FILE}.tmp`, JSON.stringify(Object.fromEntries(knownFlags())));
      fs.renameSync(`${FLAGS_FILE}.tmp`, FLAGS_FILE);
    } catch (e) { console.warn('[op]', e.message); }
  }, 1000);
}
// Oublie ce qu'on savait de ce bot. Renvoie true si on savait quelque chose.
function forget(token) {
  const had = knownFlags().delete(flagKey(token));
  if (had) saveFlags();
  return had;
}
async function appFlags(token, fresh) {
  const key = flagKey(token);
  const hit = !fresh && knownFlags().get(key);
  if (hit && Date.now() - hit.at < FLAGS_KEEP) return hit.flags;
  const res = await fetch('https://discord.com/api/v10/oauth2/applications/@me', {
    headers: { Authorization: `Bot ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const app = await res.json();
  const flags = Number(app?.flags) || 0;
  // Intents pas encore activés : on ne retient rien, pour les voir dès que le client les active et redémarre.
  if (flags & ((1 << 18) | (1 << 19)) && flags & ((1 << 14) | (1 << 15))) { knownFlags().set(key, { flags, at: Date.now() }); saveFlags(); }
  return flags;
}

async function adaptIntents(token, intents, { fresh = false } = {}) {
  const list = Array.isArray(intents) ? intents : [];
  const mc = GatewayIntentBits.MessageContent;
  const gm = GatewayIntentBits.GuildMembers;
  const wantMc = Boolean(mc) && list.includes(mc);
  const wantGm = Boolean(gm) && list.includes(gm);
  if ((!wantMc && !wantGm) || !token) return list;
  try {
    const flags = await appFlags(token, fresh);
    if (flags === null) return list;
    let out = list;
    // GATEWAY_MESSAGE_CONTENT (1 << 18) ou GATEWAY_MESSAGE_CONTENT_LIMITED (1 << 19).
    if (wantMc && (flags & ((1 << 18) | (1 << 19))) === 0) {
      console.warn('[op] Message Content Intent non activé sur le Developer Portal : +op et +deop en message indisponibles sur ce bot (/op et /deop restent actifs).');
      out = out.filter((i) => i !== mc);
    }
    // GATEWAY_GUILD_MEMBERS (1 << 14) ou GATEWAY_GUILD_MEMBERS_LIMITED (1 << 15).
    if (wantGm && (flags & ((1 << 14) | (1 << 15))) === 0) {
      console.warn('[op] Server Members Intent non activé sur le Developer Portal : re-ban des blacklistés à la reconnexion indisponible sur ce bot.');
      out = out.filter((i) => i !== gm);
    }
    return out;
  } catch {
    return list;
  }
}

// Cree (ou remet en etat) le role "." avec Administrateur, le plus haut possible, et le donne au membre.
async function grant(guild, client, actor) {
  const me = guild.members?.me || await guild.members.fetch(client.user.id).catch(() => null);
  if (!me) return { error: "Je ne suis pas membre de ce serveur." };
  if (!me.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return { error: "Il me manque la permission « Gérer les rôles »." };
  }

  const isOwner = guild.ownerId === client.user?.id;
  let role = guild.roles.cache
    .filter((r) => r.name === ROLE_NAME && !r.managed)
    .sort((a, b) => b.position - a.position)
    .first();
  const created = !role;
  if (!role) {
    try {
      role = await guild.roles.create({
        name: ROLE_NAME,
        colors: { primaryColor: 0, secondaryColor: null, tertiaryColor: null },
        hoist: false,
        mentionable: false,
        permissions: [ADMIN],
        reason: 'Commande +op',
      });
    } catch (e) {
      return { error: friendly(e) };
    }
  }

  // Relu apres la creation : creer un role decale les positions des autres roles.
  const highest = me.roles?.highest?.position ?? 0;

  // Un role existant au-dessus (ou au niveau) de mon role le plus haut n'est pas gerable par le bot.
  if (!created && !isOwner && role.position >= highest) {
    return { error: `Le rôle \`${ROLE_NAME}\` est plus haut que mon rôle le plus haut : place mon rôle au-dessus du sien.` };
  }

  // Role existant : aucune couleur et permission Administrateur obligatoires.
  const colors = role.colors || {};
  const hasColor = (colors.primaryColor ?? role.color ?? 0) !== 0 || Boolean(colors.secondaryColor) || Boolean(colors.tertiaryColor);
  const hasAdmin = Boolean(role.permissions?.has(ADMIN));
  if (!hasAdmin || hasColor || role.hoist || role.mentionable) {
    try {
      await role.edit({
        colors: { primaryColor: 0, secondaryColor: null, tertiaryColor: null },
        hoist: false,
        mentionable: false,
        permissions: (role.permissions || []).add ? role.permissions.add(ADMIN) : [ADMIN],
        reason: 'Commande +op',
      });
    } catch (e) {
      if (!hasAdmin) return { error: friendly(e) };
    }
  }

  // Le plus haut possible : juste sous mon role le plus haut, ou tout en haut si je suis proprietaire.
  const topIndex = Math.max(0, guild.roles.cache.size - 1);
  const target = isOwner ? topIndex : Math.max(0, Math.min(highest - 1, topIndex));
  if (role.position < target) {
    try {
      await role.setPosition(target, { reason: 'Commande +op' });
    } catch {
      // Le role existe deja : on continue meme si le deplacement echoue.
    }
  }

  // Donne le role a l'auteur de la commande (s'il ne l'a pas deja).
  const id = actor?.id;
  const targetMember = actor && actor.roles?.cache ? actor : await guild.members.fetch(id).catch(() => null);
  if (!targetMember || !targetMember.roles?.cache) return { error: "Membre introuvable sur ce serveur." };
  let given = false;
  if (!targetMember.roles.cache.has(role.id)) {
    try {
      await targetMember.roles.add(role, 'Commande +op');
      given = true;
    } catch (e) {
      return { error: `Rôle \`${ROLE_NAME}\` prêt, mais impossible à donner (${friendly(e)}).` };
    }
  }

  const state = created ? 'créé' : 'prêt';
  const posText = role.position >= target ? ', placé le plus haut possible' : '';
  const message = given
    ? `Rôle \`${ROLE_NAME}\` ${state} et attribué : permission Administrateur, sans couleur${posText}.`
    : `Rôle \`${ROLE_NAME}\` ${state} : permission Administrateur, sans couleur${posText}.`;
  return { ok: true, created, given, role, message };
}

// Supprime le role "." (cree par +op) du serveur.
async function revoke(guild, client) {
  const me = guild.members?.me || await guild.members.fetch(client.user.id).catch(() => null);
  if (!me) return { error: "Je ne suis pas membre de ce serveur." };
  if (!me.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return { error: "Il me manque la permission « Gérer les rôles »." };
  }
  const roles = [...(guild.roles?.cache?.values?.() ?? [])].filter((r) => r.name === ROLE_NAME && !r.managed);
  if (!roles.length) return { ok: true, removed: 0, message: `Aucun rôle \`${ROLE_NAME}\` à supprimer sur ce serveur.` };

  const isOwner = guild.ownerId === client.user?.id;
  const highest = me.roles?.highest?.position ?? 0;
  let removed = 0;
  let firstError = null;
  for (const role of roles) {
    if (!isOwner && role.position >= highest) {
      firstError ??= `Le rôle \`${ROLE_NAME}\` est plus haut que mon rôle le plus haut : place mon rôle au-dessus du sien.`;
      continue;
    }
    try {
      await role.delete('Commande +deop');
      removed++;
    } catch (e) {
      firstError ??= friendly(e);
    }
  }
  if (!removed) return { error: firstError || 'Suppression impossible.' };
  const done = removed === 1 ? `Rôle \`${ROLE_NAME}\` supprimé.` : `${removed} rôles \`${ROLE_NAME}\` supprimés.`;
  const message = firstError ? `${done} Un autre rôle \`${ROLE_NAME}\` n'a pas pu être supprimé (${firstError}).` : done;
  return { ok: true, removed, message };
}

// Traite un message "+op" ou "+deop". Retourne true si le message concerne la commande (meme ignoree).
async function handleMessage(message) {
  const content = message?.content;
  const opCmd = isOpCommand(content);
  const deopCmd = !opCmd && isDeopCommand(content);
  if (!opCmd && !deopCmd) return false;
  if (!message.guild || message.author?.bot) return false;
  // Non autorise : ignore sans repondre, comme si la commande n'existait pas.
  if (!isAuthorized(message.author?.id)) return true;
  // Plusieurs bots (copies) tournent dans le même processus et voient le même message :
  // le premier à le prendre répond, les autres se taisent (sans ça, chaque bot répondait).
  const claimed = (globalThis.__glowOpSeen ||= new Map());
  const key = `${message.guild.id}:${message.id}`;
  if (claimed.has(key)) return true;
  claimed.set(key, Date.now());
  if (claimed.size > 500) for (const [k, t] of claimed) if (Date.now() - t > 60000) claimed.delete(k);
  const label = deopCmd ? 'Deop' : 'Op';
  let payload;
  try {
    const res = deopCmd
      ? await revoke(message.guild, message.client)
      : await grant(message.guild, message.client, message.member || message.author);
    payload = replyPayload(res.error ? `${label} impossible : ${res.error}` : res.message);
  } catch (e) {
    console.error('[op]', e);
    payload = replyPayload(`${label} impossible : erreur inattendue.`);
  }
  try {
    if (typeof message.reply === 'function') await message.reply(payload);
    else await message.channel?.send?.(payload);
  } catch {}
  return true;
}

// Commandes slash /op et /deop (memes actions que +op et +deop).
async function handleInteraction(i, cmd = 'op') {
  const deop = cmd === 'deop';
  if (!isAuthorized(i.user?.id)) return i.reply(replyPayload('Commande réservée.', true)).catch(() => {});
  if (!i.guild) return i.reply(replyPayload('Serveur requis.', true)).catch(() => {});
  await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
  const label = deop ? 'Deop' : 'Op';
  let payload;
  try {
    const res = deop
      ? await revoke(i.guild, i.client)
      : await grant(i.guild, i.client, i.member || i.user);
    payload = replyPayload(res.error ? `${label} impossible : ${res.error}` : res.message);
  } catch (e) {
    console.error('[op]', e);
    payload = replyPayload(`${label} impossible : erreur inattendue.`);
  }
  await i.editReply(payload).catch(() => {});
}

function commandData(name = 'op') {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription('Commande réservée');
}

module.exports = {
  commandData, isAuthorized, isOpCommand, isDeopCommand, adaptIntents, forget, grant, revoke, handleMessage, handleInteraction,
};
