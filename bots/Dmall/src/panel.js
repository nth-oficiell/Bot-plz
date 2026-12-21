const crypto = require('crypto');
const {
  ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  SectionBuilder, ThumbnailBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, FileUploadBuilder, MessageFlags, Routes,
} = require('discord.js');
const botconfig = require('./botconfig');
const optout = require('./optout');
const senders = require('./senders');
const memberStats = require('./stats');
const contacted = require('./contacted');
const message = require('./message');
const { ACCENT, td, sep, ContainerBuilder, container } = require('./ui');

// Vitesse entre deux MP : 0 = automatique (environ 50 MP/s par bot emetteur, le bot attend si Discord demande une pause).
// En mode automatique, tous les bots emetteurs disponibles envoient en parallele : jusqu'a 500 MP/s au total.
// Le panel permet aussi de choisir un delai fixe : 0,1 s (100 ms), 0,5 s, 1 s, 2, 3, 5, 10, 20, 30 ou 60 secondes.
const SEND_DELAY_MS = 0;
const MIN_DELAY_MS = 100;
const MAX_DELAY_SECONDS = 300;
const DELAYS = [0, 0.1, 0.5, 1, 2, 3, 5, 10, 20, 30, 60];
const AUTO_RATE_PER_SECOND = 50; // par bot emetteur
const AUTO_MAX_RATE_PER_SECOND = 500; // total, tous bots emetteurs confondus
const AUTO_CONCURRENCY_PER_BOT = 40;
const AUTO_MAX_CONCURRENCY = 600;
const AUTO_CONCURRENCY = AUTO_MAX_CONCURRENCY;
// Verification des serveurs au lancement : 8 serveurs en parallele maximum, 1 seule recuperation des membres par serveur.
const MEMBER_FETCH_CONCURRENCY = 8;
// Delai max par tentative de recuperation des membres : au-dela on essaie le bot emetteur suivant.
const MEMBER_FETCH_TIMEOUT_MS = Math.max(100, Number(process.env.DMALL_FETCH_TIMEOUT_MS) || 20000);
const PANEL_REFRESH_MS = 500;
const EDIT_THROTTLE_MS = 700;
const PREVIEW_LINES = 2;
const PREVIEW_LINE_CHARS = 300;
const LIVE_TICK_MS = 5000;
const MAX_TOKEN_FILES = 5;
const MAX_TOKEN_FILE_BYTES = 10 * 1024 * 1024; // 10 Mo max par fichier (aucune limite de nombre de tokens)

// pid -> etat du panel
const panels = new Map();

// Aucune permission Discord requise : tout membre peut ouvrir et utiliser le panel dans un serveur.
function canUse(message) {
  return Boolean(message?.guild);
}

function isOwner(userId) {
  const cfg = botconfig.get();
  return !cfg.ownerId || userId === cfg.ownerId;
}

function memberCount(g) {
  return Number.isFinite(g?.memberCount) ? g.memberCount : (g?.members?.cache?.size || 0);
}

function isAutoDelay(panel) {
  return !(Number(panel.delayMs) > 0);
}

function delaySeconds(panel) {
  return isAutoDelay(panel) ? 0 : Number((Number(panel.delayMs) / 1000).toFixed(3));
}

function fmtSec(sec) {
  return String(Math.round(sec * 10) / 10).replace('.', ',');
}

function fmtNum(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function plural(n, one, many) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  return `${fmtNum(v)} ${v > 1 ? many : one}`;
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r ? `${m} min ${r} s` : `${m} min`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm ? `${h} h ${rm} min` : `${h} h`;
}

function fmtRate(rate) {
  const r = Math.max(0, Number(rate) || 0);
  if (r >= 10) return String(Math.round(r));
  return String(Math.round(r * 10) / 10).replace('.', ',');
}

function fmtWhen(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Temps restant estime et vitesse reelle pendant l'envoi.
function liveInfo(panel) {
  if (!panel.sending) return '';
  const s = panel.stats || {};
  const total = Math.max(0, Number(s.total) || 0);
  const done = (Number(s.sent) || 0) + (Number(s.failed) || 0);
  const remaining = Math.max(0, total - done);
  const elapsed = panel.runStart ? Math.max(0, Date.now() - panel.runStart) / 1000 : 0;
  let rate = 0;
  if (elapsed > 0 && done > 0) rate = done / Math.max(1, elapsed);
  else if (panel.delayMs > 0) rate = 1000 / panel.delayMs;
  if (!(rate > 0)) return '';
  const bits = [];
  if (remaining > 0) bits.push(`~${fmtDuration(remaining / rate)} restantes`);
  bits.push(`${fmtRate(rate)} MP/s`);
  return bits.join(' · ');
}

function httpUrl(url) {
  return /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
}

// Banniere du serveur choisi (affichee en grand dans l'en-tete).
function headerBanner(selected) {
  return httpUrl(selected?.banner);
}

// Image d'en-tete : icone du serveur choisi, sinon avatar du bot Multibot.
function headerThumb(panel, selected) {
  let url = selected?.icon || '';
  if (!url) {
    try { url = panel.client?.user?.displayAvatarURL?.({ size: 128 }) || ''; } catch { url = ''; }
  }
  return httpUrl(url);
}

// Avatar d'un bot emetteur actif du membre (icone du bloc Reglages).
function senderThumb(panel) {
  const first = senders.list(panel.userId).find(s => s.active !== false && s.state === 'online' && s.client?.user);
  if (!first) return '';
  try {
    return httpUrl(first.client.user.displayAvatarURL?.({ size: 128 }));
  } catch {
    return '';
  }
}

// Ajoute un bloc de texte, avec une petite icone a droite si une URL est fournie.
function addBlock(c, url, content) {
  if (url) {
    try {
      c.addSectionComponents(new SectionBuilder()
        .addTextDisplayComponents(td(content))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(url)));
      return;
    } catch {}
  }
  c.addTextDisplayComponents(td(content));
}

// Etat du message du panel : texte, embed JSON ou Component V2.
function messageState(panel) {
  const doc = message.docOf(panel);
  return {
    doc,
    valid: message.valid(doc),
    kind: doc.kind,
    text: doc.text,
    embeds: doc.embeds,
    components: doc.components,
    label: message.kindLabel(doc),
    summary: message.summary(doc),
  };
}

function escapeCode(s) {
  return String(s).replace(/`{3,}/g, m => m.split('').join('\u200B'));
}

// Apercu du message dans un bloc de code, sur quelques lignes maximum.
function messagePreview(msg) {
  if (!msg.valid) return '';
  const lines = [];
  const push = (s) => {
    const v = String(s || '').replace(/\s+/g, ' ').trim();
    if (v) lines.push(v.slice(0, PREVIEW_LINE_CHARS));
  };
  if (msg.kind === 'text') {
    const raw = msg.text.trim().split('\n');
    for (const l of raw.slice(0, PREVIEW_LINES)) lines.push(l.slice(0, PREVIEW_LINE_CHARS));
    if (raw.length > PREVIEW_LINES || raw.slice(0, PREVIEW_LINES).some(l => l.length > PREVIEW_LINE_CHARS)) lines.push('…');
  } else if (msg.kind === 'embed') {
    if (msg.text.trim()) push(msg.text.trim().split('\n')[0]);
    for (const e of msg.embeds.slice(0, 2)) {
      const bits = [];
      if (e?.title) bits.push(`**${String(e.title).slice(0, 120)}**`);
      if (e?.description) bits.push(String(e.description).replace(/\s+/g, ' ').slice(0, PREVIEW_LINE_CHARS));
      if (bits.length) push(bits.join(' · '));
    }
    if (msg.embeds.length > 2) lines.push(`+${msg.embeds.length - 2} embed${msg.embeds.length - 2 > 1 ? 's' : ''}`);
  } else {
    lines.push(`Components V2 · ${msg.components.length} composant${msg.components.length > 1 ? 's' : ''}`);
    for (const t of message.componentPreview(msg.components, Math.max(1, 4 - lines.length))) push(t);
  }
  const shown = lines.slice(0, 5);
  if (lines.length > shown.length) shown.push('…');
  return ['```', ...shown.map(escapeCode), '```'].join('\n');
}

function delayLabel(panel) {
  if (isAutoDelay(panel)) return 'Automatique (rapide · 50 MP/s par bot)';
  const s = delaySeconds(panel);
  if (s < 1) return `${fmtSec(s)} seconde (${Math.round(s * 1000)} ms)`;
  if (s === 60) return '60 secondes (1 minute)';
  return `${Math.round(s)} seconde${s > 1 ? 's' : ''}`;
}

function delayOptionLabel(sec) {
  if (sec === 0) return 'Automatique (rapide · 50 MP/s par bot)';
  if (sec < 1) return `Toutes les ${fmtSec(sec)} seconde (${Math.round(sec * 1000)} ms)`;
  if (sec === 60) return 'Toutes les 60 secondes (1 min)';
  return `Toutes les ${sec} seconde${sec > 1 ? 's' : ''}`;
}

function senderSummary(panel) {
  const list = senders.list(panel.userId);
  const active = list.filter(s => s.active !== false);
  const disabled = list.length - active.length;
  if (!list.length) return 'aucun';
  if (!active.length) return 'tous désactivés';
  const online = active.filter(s => s.state === 'online');
  const errors = active.filter(s => s.state === 'error');
  const connecting = active.filter(s => s.state === 'connecting');
  const bits = [];
  if (online.length) bits.push(`${online.length} en ligne`);
  else if (connecting.length) bits.push('connexion...');
  else bits.push(`${errors.length} hors ligne`);
  const selectedIds = Array.isArray(panel.serverIds) ? panel.serverIds : [];
  const selectedGuilds = (panel.guilds || []).filter(g => selectedIds.includes(g.id));
  if (selectedGuilds.length) {
    const available = new Set();
    for (const g of selectedGuilds) for (const s of g.senders) available.add(s.client || s);
    if (available.size) bits.push(`${available.size} sur ${selectedGuilds.length > 1 ? 'les serveurs' : 'le serveur'}`);
    else bits.push('aucun sur les serveurs');
  }
  if (online.length && errors.length) bits.push(`${errors.length} hors ligne`);
  if (disabled) bits.push(plural(disabled, 'désactivé', 'désactivés'));
  return bits.join(' · ');
}

// Liste courte des bots emetteurs du membre (ses propres bots uniquement).
function senderNames(panel) {
  const list = senders.list(panel.userId);
  if (!list.length) return '';
  const shown = list.slice(0, 8);
  const tag = (s) => `${stateDot(s)} \`${String(s.name || 'bot').slice(0, 32)}\``;
  const more = list.length > shown.length ? ` · +${list.length - shown.length}` : '';
  return `${shown.map(tag).join(' · ')}${more}`;
}

// Point de statut : ● en ligne, ◐ connexion, ○ hors ligne, ◌ désactivé.
function stateDot(s) {
  if (s.active === false) return '◌';
  if (s.state === 'online') return '●';
  if (s.state === 'connecting') return '◐';
  return '○';
}

function botOptionDesc(s) {
  const st = s.state === 'online' ? 'En ligne' : s.state === 'connecting' ? 'Connexion...' : 'Hors ligne';
  return `${st} · ${s.active === false ? 'désactivé' : "utilisé pour l'envoi"}`;
}

const STEPS_TOTAL = 5;
const STEP_TITLES = { 1: 'Bots émetteurs', 2: 'Serveurs', 3: 'Message', 4: 'Vitesse', 5: 'Envoi' };

// Etape a faire maintenant (guide affiche en haut du panel).
function nextStep(panel, ctx) {
  const { allSenders, active, online, connectingActive, selectedGuilds, guilds, msg } = ctx;
  if (panel.sending) {
    return { n: 5, title: 'Envoi en cours', hint: "Suis la progression ci-dessous. Pour arrêter, utilise le menu « Lancer ou arrêter l'envoi »." };
  }
  if (!allSenders.length) {
    return { n: 1, title: 'Ajoute tes bots émetteurs', hint: 'Utilise le menu « Ajouter mes bots émetteurs » ci-dessous.' };
  }
  if (!active.length) {
    return { n: 1, title: 'Coche au moins un bot émetteur', hint: 'Utilise le menu « Coche un ou plusieurs bots » ci-dessous.' };
  }
  if (!online.length && connectingActive.length) {
    return { n: 1, title: 'Attends la connexion de tes bots', hint: 'La connexion se fait toute seule. Le panel se met à jour.' };
  }
  if (!online.length) {
    return { n: 1, title: 'Vérifie tes bots émetteurs', hint: 'Aucun bot en ligne. Ouvre « Gérer mes bots (tokens) » ci-dessous et vérifie tes tokens.' };
  }
  if (!selectedGuilds.length) {
    if (!guilds.length) {
      return { n: 2, title: 'Ajoute un bot sur un serveur', hint: 'Aucun serveur disponible : tes bots émetteurs doivent être sur le serveur à cibler.' };
    }
    return { n: 2, title: 'Choisis un ou plusieurs serveurs', hint: 'Utilise le menu « Choisir un ou plusieurs serveurs » ci-dessous.' };
  }
  if (!msg.valid) {
    return { n: 3, title: 'Écris ton message', hint: 'Utilise le menu « Écrire le message » ci-dessous : texte, embed JSON ou component V2.' };
  }
  return { n: 5, title: "Lance l'envoi", hint: "Utilise le menu « Lancer ou arrêter l'envoi » ci-dessous." };
}

// Aide affichee quand le membre regarde une autre etape que l'etape a faire.
function stepHint(step, ctx) {
  const { allSenders, active, online, connectingActive, selectedGuilds, guilds, msg } = ctx;
  if (step === 1) {
    if (!allSenders.length) return 'Ajoute les tokens de tes propres bots avec le menu ci-dessous.';
    if (!active.length) return 'Coche au moins un bot avec le menu ci-dessous.';
    if (!online.length && connectingActive.length) return 'Connexion de tes bots en cours...';
    if (!online.length) return 'Aucun bot en ligne : ouvre « Gérer mes bots (tokens) » ci-dessous.';
    return "Bots prêts. Passe à l'étape suivante avec le menu des étapes ci-dessous.";
  }
  if (step === 2) {
    if (selectedGuilds.length) return 'Serveurs enregistrés. Tu peux en ajouter ou en retirer avec le menu ci-dessous.';
    if (!guilds.length && connectingActive.length) return 'Connexion de tes bots en cours...';
    if (!guilds.length) return online.length ? 'Aucun serveur disponible : ajoute tes bots émetteurs sur le serveur à cibler.' : "Ajoute d'abord tes bots émetteurs (étape 1).";
    return 'Choisis un ou plusieurs serveurs avec le menu ci-dessous.';
  }
  if (step === 3) return msg.valid ? 'Message enregistré. Tu peux le modifier avec le menu ci-dessous.' : 'Écris ton message avec le menu ci-dessous.';
  if (step === 4) return "Choisis la vitesse d'envoi avec le menu ci-dessous.";
  return "Termine d'abord les étapes précédentes (menu des étapes ci-dessous).";
}

// Description d'une etape dans le menu des etapes.
function stepDesc(n, states, ctx) {
  const status = states[n - 1];
  if (n === 1) return `${status} · ${ctx.active.length} bot(s) actif(s)`;
  if (n === 2) return `${status} · ${ctx.selectedGuilds.length} serveur(s)`;
  if (n === 3) return `${status} · ${ctx.msg.valid ? ctx.msg.summary : 'aucun message'}`;
  if (n === 4) return `${status} · ${ctx.speed}`;
  return status;
}

// Statuts des 5 etapes (OK, A FAIRE, ...).
function stepStates(panel, ctx) {
  const { allSenders, active, online, connectingActive, selectedGuilds, guilds, msg } = ctx;
  let s1;
  if (!allSenders.length || !active.length) s1 = 'À FAIRE';
  else if (!online.length && connectingActive.length) s1 = 'CONNEXION...';
  else if (!online.length) s1 = 'À VÉRIFIER';
  else s1 = 'OK';
  let s2;
  if (selectedGuilds.length) s2 = 'OK';
  else if (connectingActive.length) s2 = 'CONNEXION...';
  else if (guilds.length || online.length) s2 = 'À FAIRE';
  else s2 = 'EN ATTENTE';
  const s3 = msg.valid ? 'OK' : 'À FAIRE';
  const ready = s1 === 'OK' && s2 === 'OK' && msg.valid;
  const s4 = ready ? 'OK' : 'EN ATTENTE';
  let s5;
  if (panel.sending) s5 = 'EN COURS';
  else if (panel.finished && panel.lastError) s5 = 'ERREUR';
  else if (panel.finished && panel.stopped) s5 = 'ARRÊTÉ';
  else if (panel.finished) s5 = 'TERMINÉ';
  else if (ready) s5 = 'PRÊT';
  else s5 = 'EN ATTENTE';
  return [s1, s2, s3, s4, s5];
}

function progressLines(panel) {
  const s = panel.stats || {};
  const total = Math.max(0, Number(s.total) || 0);
  const done = (Number(s.sent) || 0) + (Number(s.failed) || 0);
  const lines = [];
  if (panel.lastError && !panel.sending) {
    lines.push(`**Erreur** · ${String(panel.lastError).slice(0, 180)}`);
  } else if (panel.phase === 'fetch') {
    const n = Array.isArray(panel.serverIds) ? panel.serverIds.length : 0;
    lines.push(`**Préparation** · récupération des membres ${n > 1 ? 'des serveurs' : 'du serveur'}...`);
  } else if (panel.sending || panel.finished) {
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const full = Math.round(pct / 10);
    const bar = `${'▰'.repeat(full)}${'▱'.repeat(10 - full)}`;
    const bits = [
      plural(s.sent, 'envoyé', 'envoyés'),
      plural(s.failed, 'échoué', 'échoués'),
    ];
    if (s.closed) bits.push(plural(s.closed, 'MP fermé', 'MP fermés'));
    if (s.skipped) bits.push(plural(s.skipped, 'exclu', 'exclus'));
    const state = panel.sending ? 'Envoi des MP en cours' : (panel.stopped ? 'Arrêté' : 'Terminé');
    lines.push(`\`${bar}\` **${pct} %** · ${fmtNum(done)} / ${fmtNum(total)}`);
    const live = liveInfo(panel);
    if (live) lines.push(`-# ${live}`);
    lines.push(`-# ${state} · ${bits.join(' · ')}`);
  } else if (!message.valid(message.docOf(panel))) {
    lines.push('**En attente** · écris le message.');
  } else if (!(Array.isArray(panel.serverIds) && panel.serverIds.length)) {
    lines.push('**En attente** · choisis un ou plusieurs serveurs.');
  } else {
    lines.push("**Prêt** · lance l'envoi avec le menu ci-dessous.");
  }
  if (panel.warning) lines.push(`-# Attention · ${String(panel.warning).slice(0, 200)}`);

  // Statistiques cumulees du membre (bloc de code en colonnes) et derniers envois.
  const st = memberStats.get(panel.userId);
  if (st.runs || st.sent || st.failed || st.stopped || st.history.length) {
    const row = (label, n) => `${label.padEnd(8)}${fmtNum(n)}`;
    lines.push('-# Tes stats');
    lines.push([
      '```',
      row('Envois', st.runs),
      row('Envoyés', st.sent),
      row('Échoués', st.failed),
      row('Arrêtés', st.stopped),
      '```',
    ].join('\n'));
    const hist = st.history.slice(0, memberStats.HISTORY_SHOW);
    if (hist.length) {
      lines.push('-# Derniers envois');
      for (const h of hist) {
        const server = String(h.server || 'Serveur').replace(/\s+/g, ' ').slice(0, 40);
        const res = `${h.stopped ? 'arrêté · ' : ''}${plural(h.sent, 'envoyé', 'envoyés')} · ${plural(h.failed, 'échoué', 'échoués')}`;
        lines.push(`-# ${fmtWhen(h.at)} · **${server}** · ${res}`);
      }
    }
  }
  return lines;
}

function renderPayload(panel) {
  const guilds = panel.guilds || [];
  const selectedIds = Array.isArray(panel.serverIds) ? panel.serverIds : [];
  const selectedGuilds = guilds.filter(g => selectedIds.includes(g.id));
  const primary = selectedGuilds[0] || null;
  const msg = messageState(panel);
  const preview = messagePreview(msg);

  const allSenders = senders.list(panel.userId);
  const active = allSenders.filter(s => s.active !== false);
  const online = active.filter(s => s.state === 'online');
  const connectingActive = active.filter(s => s.state === 'connecting');
  const connecting = allSenders.some(s => s.state === 'connecting');
  const speed = isAutoDelay(panel) ? 'Automatique' : `${fmtSec(delaySeconds(panel))} s`;
  const ctx = { allSenders, active, online, connectingActive, selectedGuilds, guilds, msg, speed };
  const states = stepStates(panel, ctx);
  const guide = nextStep(panel, ctx);
  const manualStep = Number.isInteger(panel.viewStep) && panel.viewStep >= 1 && panel.viewStep <= STEPS_TOTAL ? panel.viewStep : 0;
  const currentStep = panel.sending ? 5 : (manualStep || Math.min(STEPS_TOTAL, Math.max(1, guide.n || 1)));
  const stepTitle = currentStep === guide.n ? guide.title : STEP_TITLES[currentStep];
  const stepText = currentStep === guide.n ? guide.hint : stepHint(currentStep, ctx);

  // Section 01 : bots emetteurs (tokens + choix des bots)
  const botLines = [
    `-# 01 · BOTS ÉMETTEURS · ${states[0]}`,
    `**Bots émetteurs** · ${senderSummary(panel)}`,
  ];
  if (!allSenders.length) {
    botLines.push(connecting ? '-# Connexion de tes bots émetteurs...' : '-# Ajoute les tokens de tes bots (coller ou fichier .txt) avec le menu ci-dessous.');
  }
  if (allSenders.length > 24) botLines.push('-# Seuls les 24 premiers bots sont dans le menu ci-dessous.');

  // Section 02 : serveurs (selection multiple)
  let serverDetail;
  if (!selectedGuilds.length) {
    const hint = guilds.length
      ? '-# Choisis un ou plusieurs serveurs ci-dessous.'
      : connecting
        ? '-# Connexion de tes bots émetteurs...'
        : allSenders.length
          ? '-# Aucun serveur disponible avec tes bots.'
          : '-# Ajoute d\'abord tes bots émetteurs (étape 1).';
    serverDetail = ['*Aucun serveur sélectionné*', hint];
  } else if (selectedGuilds.length === 1) {
    const g = selectedGuilds[0];
    serverDetail = [
      `**${String(g.name || 'Serveur').slice(0, 100)}** · \`${fmtNum(memberCount(g))}\` membres`,
      `-# ${plural(g.senders.length, 'bot émetteur', 'bots émetteurs')} sur ce serveur`,
    ];
  } else {
    const totalMembers = selectedGuilds.reduce((sum, g) => sum + memberCount(g), 0);
    const names = selectedGuilds.slice(0, 4).map(g => String(g.name || 'Serveur').slice(0, 40));
    if (selectedGuilds.length > names.length) names.push(`+${selectedGuilds.length - names.length}`);
    serverDetail = [
      `**${fmtNum(selectedGuilds.length)} serveurs sélectionnés** · \`${fmtNum(totalMembers)}\` membres`,
      `-# ${names.join(' · ')}`,
    ];
  }
  if (guilds.length > 25) serverDetail.push(`-# ${guilds.length} serveurs : les 25 plus gros sont dans la liste.`);
  const serverLines = [`-# 02 · SERVEURS · ${states[1]}`, ...serverDetail];

  // Section 03 : message (texte, embed JSON ou Component V2)
  const messageLines = [
    `-# 03 · MESSAGE · ${states[2]}`,
    preview || '*Aucun message défini*',
    msg.valid
      ? `-# ${msg.label} · ${msg.summary} · {user} = mention · {user.id} · {user.name} · {user.display}`
      : '-# Utilise le menu ci-dessous : message texte, embed JSON ou component V2 · {user} = mention · {user.id} · {user.name} · {user.display}',
  ];

  // Section 04 : envoi (vitesse, progression, lancer / arrêter)
  const envoiLines = [
    `-# 05 · ENVOI · ${states[4]}`,
    `**Vitesse** · ${delayLabel(panel)}`,
    `**Nouveaux membres seulement** · ${panel.newOnly ? 'Activé' : 'Désactivé'}`,
    `**Membres en ligne seulement** · ${panel.onlineOnly ? 'Activé' : 'Désactivé'}`,
    `-# Déjà contactés enregistrés · ${fmtNum(contacted.count(panel.userId))}`,
  ];

  const c = new ContainerBuilder().setAccentColor(ACCENT);
  const banner = headerBanner(primary);
  const thumb = headerThumb(panel, primary);
  const title = [
    td('# Multibot'),
    td(panel.userName ? `-# Panel de **${String(panel.userName).slice(0, 40)}** · messages privés` : '-# Messages privés · envoi groupé'),
  ];
  if (banner) {
    // Banniere du serveur en grand dans l'en-tete.
    c.addTextDisplayComponents(...title);
    try {
      c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(banner)));
    } catch {}
  } else if (thumb) {
    try {
      c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(...title).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
    } catch {
      c.addTextDisplayComponents(...title);
    }
  } else {
    c.addTextDisplayComponents(...title);
  }
  c.addSeparatorComponents(sep());

  // Etape en cours : une seule etape affichee a la fois.
  c.addTextDisplayComponents(td(`**Étape ${currentStep} sur ${STEPS_TOTAL}** · ${stepTitle}\n-# ${stepText}`));
  c.addSeparatorComponents(sep());

  // Etape 1 : bots emetteurs (avatar d'un bot emetteur a droite)
  if (currentStep === 1) {
    addBlock(c, senderThumb(panel), botLines.join('\n'));
    const activeCount = active.length;
    if (allSenders.length) {
      const botOptions = allSenders.slice(0, 24).map((s, i) => {
        const opt = new StringSelectMenuOptionBuilder()
          .setLabel(`${stateDot(s)} ${String(s.name || 'bot').slice(0, 90)}`)
          .setValue(String(i))
          .setDescription(botOptionDesc(s).slice(0, 100));
        if (s.active !== false) opt.setDefault(true);
        return opt;
      });
      botOptions.push(new StringSelectMenuOptionBuilder()
        .setLabel('Gérer mes bots (tokens)')
        .setValue('manage')
        .setDescription('Ajouter, importer ou retirer mes tokens'));
      c.addActionRowComponents(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`dm_bots:${panel.pid}`)
          .setPlaceholder(activeCount ? 'Coche un ou plusieurs bots' : 'Aucun bot actif')
          .setMinValues(0)
          .setMaxValues(Math.min(25, botOptions.length))
          .setDisabled(panel.sending)
          .addOptions(botOptions),
      ));
    } else {
      c.addActionRowComponents(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`dm_tokens:${panel.pid}`)
          .setPlaceholder('Ajouter mes bots émetteurs')
          .setDisabled(panel.sending)
          .addOptions(
            new StringSelectMenuOptionBuilder()
              .setLabel('Ajouter mes bots émetteurs')
              .setValue('senders')
              .setDescription('Coller ou importer un fichier .txt de tokens'),
          ),
      ));
    }
  }

  // Etape 2 : serveurs (icone du serveur si la banniere occupe deja l'en-tete)
  if (currentStep === 2) {
  c.addSeparatorComponents(sep());
  addBlock(c, banner ? httpUrl(primary?.icon) : '', serverLines.join('\n'));
  const options = guilds.slice(0, 25).map((g) => {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel((g.name || 'Serveur').slice(0, 100))
      .setValue(g.id)
      .setDescription(`${fmtNum(memberCount(g))} membres · ${plural(g.senders.length, 'bot émetteur', 'bots émetteurs')}`.slice(0, 100));
    if (selectedIds.includes(g.id)) opt.setDefault(true);
    return opt;
  });
  if (options.length) {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_servers:${panel.pid}`)
        .setPlaceholder(selectedGuilds.length ? 'Modifier mes serveurs' : 'Choisir un ou plusieurs serveurs')
        .setMinValues(0)
        .setMaxValues(Math.min(25, options.length))
        .setDisabled(panel.sending)
        .addOptions(options),
    ));
  } else {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_servers:${panel.pid}`)
        .setPlaceholder('Aucun serveur disponible')
        .setDisabled(true)
        .addOptions({ label: 'Aucun serveur', value: 'none' }),
    ));
  }

  }

  // Etape 3 : message + menu pour choisir le type (texte, embed JSON, Component V2)
  if (currentStep === 3) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(messageLines.join('\n')));
    const textOpt = new StringSelectMenuOptionBuilder()
      .setLabel(msg.kind === 'text' ? 'Modifier le message texte' : 'Écrire un message texte')
      .setValue('text')
      .setDescription((msg.kind === 'text' ? `Texte actuel · ${msg.text.length} caractères` : 'Texte simple, {user} = mention').slice(0, 100));
    if (msg.kind === 'text') textOpt.setDefault(true);
    const embedOpt = new StringSelectMenuOptionBuilder()
      .setLabel('Embed (JSON Discohook)')
      .setValue('embed')
      .setDescription((msg.kind === 'embed' ? `Embed actuel · ${msg.summary}` : 'Titre, description, couleur… en JSON').slice(0, 100));
    if (msg.kind === 'embed') embedOpt.setDefault(true);
    const componentOpt = new StringSelectMenuOptionBuilder()
      .setLabel('Component V2 (JSON)')
      .setValue('component')
      .setDescription((msg.kind === 'component' ? `Component actuel · ${msg.summary}` : 'JSON Components V2 (Discohook)').slice(0, 100));
    if (msg.kind === 'component') componentOpt.setDefault(true);
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_edit:${panel.pid}`)
        .setPlaceholder(msg.valid ? 'Modifier le message' : 'Écrire le message')
        .setDisabled(panel.sending)
        .addOptions(textOpt, embedOpt, componentOpt),
    ));
  }

  // Etape 4 : vitesse d'envoi (un seul selecteur)
  if (currentStep === 4) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(`-# 04 · VITESSE · ${states[3]}\n**Vitesse** · ${delayLabel(panel)}\n-# Automatique = 50 MP/s par bot émetteur (jusqu'à 500 MP/s au total, le bot attend si Discord limite). Sinon un MP à la fois avec ce délai.`));
    const curSec = isAutoDelay(panel) ? 0 : delaySeconds(panel);
    const delayOptions = DELAYS.map((sec) => {
      const opt = new StringSelectMenuOptionBuilder()
        .setLabel(delayOptionLabel(sec))
        .setValue(sec === 0 ? 'auto' : String(sec));
      if (sec === curSec) opt.setDefault(true);
      return opt;
    });
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_delay:${panel.pid}`)
        .setPlaceholder('Choisir une vitesse')
        .setDisabled(panel.sending)
        .addOptions(delayOptions),
    ));
  }

  // Etape 5 : envoi (progression, lancer / arrêter)
  if (currentStep === 5) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(envoiLines.join('\n')));
    c.addTextDisplayComponents(td(progressLines(panel).join('\n')));
    const startDesc = panel.sending
      ? 'Un envoi est déjà en cours'
      : selectedGuilds.length > 1
        ? `Envoyer sur ${fmtNum(selectedGuilds.length)} serveurs`
        : selectedGuilds.length === 1
          ? `Envoyer à ${fmtNum(memberCount(primary))} membres`
          : 'Choisis un serveur et écris le message';
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_run:${panel.pid}`)
        .setPlaceholder(panel.sending ? 'Envoi en cours...' : "Lancer ou arrêter l'envoi")
        .addOptions(
          new StringSelectMenuOptionBuilder()
            .setLabel("Lancer l'envoi")
            .setValue('start')
            .setDescription(startDesc.slice(0, 100)),
          new StringSelectMenuOptionBuilder()
            .setLabel("Arrêter l'envoi")
            .setValue('stop')
            .setDescription(panel.sending ? "Stopper l'envoi en cours" : 'Aucun envoi en cours'),
          new StringSelectMenuOptionBuilder()
            .setLabel(panel.newOnly ? 'Nouveaux membres seulement : activé' : 'Nouveaux membres seulement : désactivé')
            .setValue(panel.newOnly ? 'new_off' : 'new_on')
            .setDescription(panel.newOnly ? 'Cliquer pour renvoyer aussi aux membres déjà contactés' : 'Cliquer pour ne pas renvoyer aux membres déjà contactés'),
          new StringSelectMenuOptionBuilder()
            .setLabel(panel.onlineOnly ? 'Membres en ligne seulement : activé' : 'Membres en ligne seulement : désactivé')
            .setValue(panel.onlineOnly ? 'online_off' : 'online_on')
            .setDescription(panel.onlineOnly ? 'Cliquer pour envoyer aussi aux membres hors ligne' : 'Cliquer pour envoyer seulement aux membres en ligne'),
        ),
    ));
  }

  // Menu des etapes (revenir a une etape ou en changer)
  c.addSeparatorComponents(sep());
  const stepOptions = [1, 2, 3, 4, 5].map(n => {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel(`Étape ${n} · ${STEP_TITLES[n]}`)
      .setValue(String(n))
      .setDescription(stepDesc(n, states, ctx).slice(0, 100));
    if (n === currentStep) opt.setDefault(true);
    return opt;
  });
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`dm_step:${panel.pid}`)
      .setPlaceholder(`Changer d'étape · ${currentStep}/${STEPS_TOTAL}`)
      .setDisabled(panel.sending)
      .addOptions(stepOptions),
  ));
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# Exclus (.dm off) · ${optout.count()}\n-# © Glow Bots`));

  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

async function editPanel(panel) {
  if (!panel.message) return;
  panel.lastEdit = Date.now();
  try {
    await panel.message.edit(renderPayload(panel));
  } catch {}
}

// Met a jour le panel pendant l'envoi sans ralentir les MP (au plus une edition toutes les ~700 ms).
function scheduleEdit(panel, minMs = EDIT_THROTTLE_MS) {
  if (!panel.message || panel.editTimer) return;
  const wait = Math.max(0, minMs - (Date.now() - (panel.lastEdit || 0)));
  panel.editTimer = setTimeout(() => {
    panel.editTimer = null;
    editPanel(panel).catch(() => {});
  }, wait);
  if (panel.editTimer.unref) panel.editTimer.unref();
}

// Le panel montre tous les serveurs ou les bots emetteurs du membre sont presents, sans permission requise.
async function refreshGuilds(panel) {
  const entries = senders.guildEntries(panel.userId);
  panel.guilds = [...entries].sort((a, b) => b.memberCount - a.memberCount);
  const ids = Array.isArray(panel.serverIds) ? panel.serverIds : [];
  panel.serverIds = ids.filter(id => panel.guilds.some(g => g.id === id));
  return panel.guilds;
}

// Quand un bot emetteur se connecte ou echoue, rafraichit les panels du membre (au plus une fois toutes les 500 ms).
const senderRefreshTimers = new Map();
if (typeof senders.onChange === 'function') {
  senders.onChange((token, userId) => {
    const uid = String(userId || '');
    if (!uid || senderRefreshTimers.has(uid)) return;
    const timer = setTimeout(async () => {
      senderRefreshTimers.delete(uid);
      for (const p of panels.values()) {
        if (p.userId !== uid || p.sending) continue;
        await refreshGuilds(p).catch(() => {});
        await editPanel(p).catch(() => {});
      }
    }, PANEL_REFRESH_MS);
    if (timer.unref) timer.unref();
    senderRefreshTimers.set(uid, timer);
  });
}

async function openPanel(message, client) {
  if (!canUse(message)) {
    return message.channel.send(container('Multibot', '**Serveur requis**\n-# Ouvre ton panel avec `.dmall` dans un serveur.')).catch(() => {});
  }
  const pid = crypto.randomBytes(6).toString('hex');
  const panel = {
    pid,
    client,
    userId: message.author.id,
    userName: String(message.member?.displayName || message.author?.globalName || message.author?.username || '').slice(0, 40),
    channelId: message.channel.id,
    originGuildId: message.guild?.id || '',
    guilds: [],
    message: null,
    kind: 'text',
    text: '',
    embeds: [],
    components: [],
    serverIds: [],
    viewStep: null,
    sending: false,
    stopped: false,
    finished: false,
    phase: 'idle',
    lastError: null,
    warning: null,
    stats: { total: 0, sent: 0, failed: 0, closed: 0, skipped: 0 },
    runStart: 0,
    runServer: '',
    tick: null,
    lastEdit: 0,
    delayMs: SEND_DELAY_MS,
    newOnly: false,
    onlineOnly: false,
    wakes: new Set(),
    editTimer: null,
  };
  panels.set(pid, panel);
  if (panels.size > 200) {
    const first = panels.keys().next().value;
    if (first !== pid) panels.delete(first);
  }
  try {
    panel.message = await message.channel.send(renderPayload(panel));
  } catch (e) {
    panels.delete(pid);
    console.error('[dmall] envoi du panel impossible :', e.message);
    return;
  }
  // Charge les bots emetteurs du membre puis la liste des serveurs sans bloquer l'affichage du panel.
  (async () => {
    try { await senders.ensureLoaded(); } catch {}
    if (panels.get(pid) !== panel) return;
    await refreshGuilds(panel).catch(() => {});
    await editPanel(panel);
  })();
  return panel;
}

function sleepPanel(panel, ms) {
  return new Promise((resolve) => {
    let timer = null;
    const done = () => {
      if (timer) clearTimeout(timer);
      panel.wakes?.delete(done);
      resolve();
    };
    timer = setTimeout(done, ms);
    if (timer.unref) timer.unref();
    if (!panel.wakes) panel.wakes = new Set();
    panel.wakes.add(done);
  });
}

function wakeAll(panel) {
  if (panel.wakes) for (const w of [...panel.wakes]) w();
}

// Cache des salons MP par bot emetteur : evite de recreer le salon (requete en moins) et le scan des salons.
const dmChannelCache = new WeakMap();

// Memes bots emetteurs = meme client Discord ; permet de ne pas retenter avec le meme bot.
function senderKey(u) {
  return u?.client || u;
}

// Bots emetteurs candidats pour un membre : le bot choisi d'abord, puis les autres bots du membre.
function candidateUsers(target, preferred) {
  const seen = new Set();
  const out = [];
  const add = (u) => {
    if (!u) return;
    const k = senderKey(u);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(u);
  };
  add(preferred);
  for (const opt of target?.options || []) add(opt);
  return out;
}

function isClosedDmError(e) {
  const code = Number(e?.code ?? e?.rawError?.code);
  return code === 50007 || /Cannot send messages to this user/i.test(String(e?.message || ''));
}

// Infos du destinataire pour les variables {user.name} et {user.display}.
function recipientOf(user, channel) {
  return {
    username: channel?.username || user?.username || '',
    displayName: channel?.display || user?.globalName || user?.displayName || channel?.username || user?.username || '',
  };
}

// Corps du MP (texte, embed ou Component V2) avec les variables remplacees.
function buildDm(user, panel, channel) {
  const x = message.vars(user?.id, recipientOf(user, channel));
  const rendered = message.renderMessage(message.docOf(panel), x);
  const allowedMentions = rendered.mention ? { parse: ['users'], users: [x.id] } : { parse: [] };
  return { body: rendered.body, allowedMentions };
}

// Envoie un MP. En mode automatique, discord.js attend tout seul quand Discord demande une pause (limite de debit).
// Si une erreur 429 remonte quand meme, on attend le delai demande par Discord puis on reessaie (6 essais max).
async function sendDm(user, panel) {
  const canRest = !!(user?.id && user?.client?.rest?.post && typeof Routes?.userChannels === 'function' && typeof Routes?.channelMessages === 'function');
  for (let attempt = 0; ; attempt++) {
    try {
      if (!canRest) {
        const { body, allowedMentions } = buildDm(user, panel, null);
        await user.send({ ...body, allowedMentions });
        return true;
      }
      const client = user.client;
      let cache = dmChannelCache.get(client);
      if (!cache) { cache = new Map(); dmChannelCache.set(client, cache); }
      let channel = cache.get(user.id);
      if (!channel || typeof channel !== 'object' || !channel.id) {
        const dm = await client.rest.post(Routes.userChannels(), { body: { recipient_id: user.id } });
        if (!dm?.id) throw new Error('DM introuvable');
        const r = Array.isArray(dm.recipients) ? dm.recipients[0] : null;
        channel = { id: dm.id, username: r?.username || '', display: r?.global_name || r?.username || '' };
        cache.set(user.id, channel);
      }
      const { body, allowedMentions } = buildDm(user, panel, channel);
      // Requete directe : un seul appel HTTP par MP quand le salon MP est deja connu.
      await client.rest.post(Routes.channelMessages(channel.id), { body: { ...body, allowed_mentions: allowedMentions } });
      return true;
    } catch (e) {
      const status = Number(e?.status ?? e?.code);
      const code = Number(e?.code ?? e?.rawError?.code);
      if (code === 10003 && canRest) {
        const cache = dmChannelCache.get(user.client);
        if (cache) cache.delete(user.id);
        if (attempt < 1 && !panel.stopped) continue;
      }
      const rawRetry = Number(e?.retryAfter ?? e?.rawError?.retry_after ?? 0);
      const rateLimited = status === 429 || e?.name === 'RateLimitError' || rawRetry > 0;
      if (!rateLimited || attempt >= 5 || panel.stopped) throw e;
      const waitMs = Math.min(60000, Math.max(1000, Math.ceil(rawRetry > 1000 ? rawRetry : rawRetry * 1000)));
      await sleepPanel(panel, waitMs);
      if (panel.stopped) return false;
    }
  }
}

// Borne une promesse par un delai max (et absorbe son rejet tardif si elle depasse).
function withTimeout(promise, ms, message = 'delai depasse') {
  let timer = null;
  const work = Promise.resolve().then(() => promise);
  work.catch(() => {});
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
    if (timer.unref) timer.unref();
  });
  return Promise.race([work, limit]).finally(() => { if (timer) clearTimeout(timer); });
}

// Execute fn sur chaque element avec au plus `limit` taches en parallele.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(items.length, Math.max(1, limit)) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

async function launch(panel) {
  if (panel.editTimer) { clearTimeout(panel.editTimer); panel.editTimer = null; }
  if (panel.tick) { clearInterval(panel.tick); panel.tick = null; }
  panel.viewStep = null;
  let ran = false;
  const delivered = [];
  panel.sending = true;
  panel.stopped = false;
  panel.finished = false;
  panel.phase = 'fetch';
  panel.lastError = null;
  panel.warning = null;
  panel.runStart = 0;
  panel.runServer = '';
  panel.stats = { total: 0, sent: 0, failed: 0, closed: 0, skipped: 0 };
  await editPanel(panel);
  try {
    await senders.ensureLoaded().catch(() => {});
    const serverIds = Array.isArray(panel.serverIds) ? panel.serverIds : [];
    const entries = [];
    for (const sid of serverIds) {
      const entry = (panel.guilds || []).find(g => g.id === sid) || senders.guildEntry(panel.userId, sid);
      if (entry && entry.senders.length) entries.push(entry);
    }
    if (!entries.length) throw new Error('serveur introuvable (le bot a peut-etre ete retire)');
    const names = entries.map(e => e.name || 'Serveur');
    panel.runServer = names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
    // Verifie chaque serveur une seule fois (au lieu d'une fois par bot emetteur), en parallele.
    // Les membres recuperes avec un bot servent pour tous les bots emetteurs du serveur : l'envoi
    // passe par REST avec le client choisi, donc pas besoin de refaire la recuperation pour chaque bot.
    const jobs = [];
    for (const entry of entries) {
      const usable = [];
      for (const sn of entry.senders) {
        const g = sn.client?.guilds?.cache?.get(entry.id);
        if (g) usable.push({ sender: sn, guild: g });
      }
      if (usable.length) jobs.push({ usable });
    }
    if (!jobs.length) throw new Error('serveur introuvable (le bot a peut-etre ete retire)');
    let fetchFailed = 0;
    const results = await mapLimit(jobs, MEMBER_FETCH_CONCURRENCY, async (job) => {
      let members = null;
      let primary = null;
      let presenceKnown = false;
      for (const cand of job.usable) {
        const canPresence = !!panel.onlineOnly && senders.hasPresences(cand.sender?.client);
        try {
          if (canPresence) {
            try {
              members = await withTimeout(
                Promise.resolve().then(() => cand.guild.members.fetch({ withPresences: true })),
                MEMBER_FETCH_TIMEOUT_MS,
                'verification du serveur trop lente',
              );
              presenceKnown = true;
            } catch {
              members = null;
              presenceKnown = false;
            }
          }
          if (!members) {
            members = await withTimeout(
              Promise.resolve().then(() => cand.guild.members.fetch()),
              MEMBER_FETCH_TIMEOUT_MS,
              'verification du serveur trop lente',
            );
          }
          primary = cand;
          break;
        } catch {
          members = null;
          primary = null;
          presenceKnown = false;
        }
      }
      if (!members) {
        fetchFailed++;
        presenceKnown = false;
        let cache = null;
        for (const cand of job.usable) {
          if (cand.guild.members?.cache?.size) { cache = cand.guild.members.cache; break; }
        }
        members = cache || new Map();
      }
      return { job, members, primary, presenceKnown };
    });
    if (fetchFailed) panel.warning = "Liste des membres incomplète : active l'intent Server Members sur tes bots émetteurs pour envoyer à tout le monde.";
    // Filtre « membres en ligne seulement » : necessite l'intent Presence sur le bot emetteur qui liste les membres.
    if (panel.onlineOnly) {
      const withPresence = results.filter(r => r.presenceKnown).length;
      if (!withPresence) {
        panel.warning = "Membres en ligne seulement ignoré : active l'intent Presence (Server Members + Presence) sur tes bots émetteurs pour ne cibler que les membres en ligne.";
      } else if (withPresence < results.length) {
        panel.warning = `Membres en ligne : intent Presence manquant sur un bot émetteur, les membres des ${results.length - withPresence} autre(s) serveur(s) sont tous ciblés.`;
      }
    }
    const users = new Map();
    for (const { job, members, primary, presenceKnown } of results) {
      for (const m of members.values()) {
        const mu = m?.user;
        if (!mu) continue;
        let rec = users.get(mu.id);
        if (!rec) { rec = { id: mu.id, bot: !!mu.bot, options: [], clients: new Set(), online: false, checked: false, unknown: false }; users.set(mu.id, rec); }
        if (rec.bot) continue;
        if (presenceKnown) {
          rec.checked = true;
          const st = m.presence?.status;
          if (st && st !== 'offline') rec.online = true;
        } else {
          // Serveur sans intent Presence : impossible de savoir si le membre est en ligne, on le cible.
          rec.unknown = true;
        }
        for (const cand of job.usable) {
          const client = cand.sender?.client;
          if (!client || rec.clients.has(client)) continue;
          rec.clients.add(client);
          // Le bot qui a liste les membres garde son objet User ; les autres bots utilisent un objet leger
          // (id + client), suffisant pour l'envoi REST.
          const option = primary === cand && mu.client === client ? mu : { id: mu.id, bot: false, client };
          rec.options.push(option);
        }
      }
    }
    for (const rec of users.values()) delete rec.clients;
    const alreadyContacted = panel.newOnly ? contacted.get(panel.userId) : null;
    const targets = [...users.values()].filter(u => !u.bot && u.options.length && !optout.isOptedOut(u.id) && !(alreadyContacted && alreadyContacted.has(u.id)) && !(panel.onlineOnly && u.checked && !u.online && !u.unknown));
    panel.stats.total = targets.length;
    panel.stats.skipped = users.size - targets.length;
    panel.phase = 'sending';
    ran = true;
    panel.runStart = Date.now();
    if (panel.tick) clearInterval(panel.tick);
    panel.tick = setInterval(() => { if (panel.sending) scheduleEdit(panel); }, LIVE_TICK_MS);
    if (panel.tick.unref) panel.tick.unref();
    await editPanel(panel);
    const sendOne = async (t, pick) => {
      if (optout.isOptedOut(t.id)) {
        panel.stats.skipped++;
        panel.stats.total = Math.max(0, panel.stats.total - 1);
        scheduleEdit(panel, 400);
        return;
      }
      // En cas d'echec (bot bloque, retire, etc.), on retente avec un autre bot emetteur du membre.
      const candidates = candidateUsers(t, pick);
      let lastErr = null;
      for (const user of candidates) {
        if (panel.stopped) return;
        try {
          const ok = await sendDm(user, panel);
          if (ok) {
            panel.stats.sent++;
            delivered.push(t.id);
            scheduleEdit(panel, EDIT_THROTTLE_MS);
            return;
          }
          if (panel.stopped) return;
        } catch (e) {
          lastErr = e;
        }
      }
      if (panel.stopped) return;
      panel.stats.failed++;
      if (lastErr && isClosedDmError(lastErr)) panel.stats.closed++;
      scheduleEdit(panel, EDIT_THROTTLE_MS);
    };
    if (panel.delayMs > 0) {
      // Mode delai fixe : un seul envoi a la fois, avec le delai choisi entre chaque MP.
      for (let i = 0; i < targets.length && !panel.stopped; i++) {
        const t = targets[i];
        await sendOne(t, t.options[i % t.options.length]);
        if (panel.stopped) break;
        await sleepPanel(panel, panel.delayMs);
      }
    } else {
      // Mode automatique : repartit les membres entre tous les bots emetteurs disponibles
      // (le moins charge d'abord), puis chaque bot envoie a ~50 MP/s avec plusieurs workers.
      const queues = new Map();
      const load = new Map();
      for (const t of targets) {
        let pick = t.options[0];
        let key = pick?.client || pick;
        let best = load.get(key) || 0;
        for (const opt of t.options) {
          const k = opt?.client || opt;
          const n = load.get(k) || 0;
          if (n < best) { pick = opt; key = k; best = n; }
        }
        load.set(key, best + 1);
        let q = queues.get(key);
        if (!q) { q = { targets: [] }; queues.set(key, q); }
        q.targets.push({ target: t, user: pick });
      }
      const senderCount = Math.max(1, queues.size);
      const perSenderRate = Math.min(AUTO_RATE_PER_SECOND, AUTO_MAX_RATE_PER_SECOND / senderCount);
      const interval = 1000 / Math.max(1, perSenderRate);
      const perSenderWorkers = Math.max(1, Math.min(AUTO_CONCURRENCY_PER_BOT, Math.floor(AUTO_MAX_CONCURRENCY / senderCount)));
      const workers = [];
      for (const q of queues.values()) {
        let next = 0;
        let nextSlot = 0;
        const pace = async () => {
          const now = Date.now();
          const slot = Math.max(now, nextSlot);
          nextSlot = slot + interval;
          const wait = slot - now;
          if (wait > 0) await sleepPanel(panel, wait);
        };
        const count = Math.min(q.targets.length, perSenderWorkers);
        for (let w = 0; w < count; w++) {
          workers.push((async () => {
            while (!panel.stopped) {
              const j = next++;
              if (j >= q.targets.length) return;
              const job = q.targets[j];
              if (optout.isOptedOut(job.target.id)) {
                panel.stats.skipped++;
                panel.stats.total = Math.max(0, panel.stats.total - 1);
                scheduleEdit(panel, 400);
                continue;
              }
              await pace();
              if (panel.stopped) return;
              await sendOne(job.target, job.user);
            }
          })());
        }
      }
      await Promise.all(workers);
    }
  } catch (e) {
    panel.lastError = e?.message || 'envoi impossible';
  } finally {
    if (panel.editTimer) { clearTimeout(panel.editTimer); panel.editTimer = null; }
    if (panel.tick) { clearInterval(panel.tick); panel.tick = null; }
    panel.sending = false;
    panel.finished = true;
    panel.phase = panel.lastError ? 'error' : 'done';
    if (ran) {
      try {
        if (delivered.length) contacted.addMany(panel.userId, delivered);
      } catch {}
      try {
        memberStats.record(panel.userId, {
          at: Date.now(),
          server: panel.runServer || 'Serveur',
          sent: panel.stats.sent,
          failed: panel.stats.failed,
          stopped: !!panel.stopped,
        });
      } catch {}
    }
    wakeAll(panel);
    await editPanel(panel);
  }
}

function ephemeral(content) {
  return { content, flags: MessageFlags.Ephemeral };
}

function textModal(panel) {
  const input = new TextInputBuilder()
    .setCustomId('text')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(2000);
  if (panel.kind === 'text' && panel.text) input.setValue(panel.text);
  return new ModalBuilder()
    .setCustomId(`dm_text:${panel.pid}`)
    .setTitle('Texte du message')
    .addLabelComponents(new LabelBuilder().setLabel('Texte privé ({user} = mention)').setTextInputComponent(input));
}

// Formulaire du JSON d'embed (Discohook) : { "content": "...", "embeds": [ ... ] }.
function embedModal(panel) {
  const input = new TextInputBuilder()
    .setCustomId('embed')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(message.MAX_JSON)
    .setPlaceholder('{"content":null,"embeds":[{"title":"Titre","description":"...","color":5814783}]}');
  // Formulaire prerempli : l'embed actuel s'il existe, sinon un exemple valide qu'il suffit de modifier.
  let value = message.EMBED_EXAMPLE;
  if (panel.kind === 'embed') {
    const current = JSON.stringify({ content: panel.text || null, embeds: panel.embeds || [] });
    if (current.length <= message.MAX_JSON) value = current;
  }
  input.setValue(value);
  return new ModalBuilder()
    .setCustomId(`dm_embed:${panel.pid}`)
    .setTitle('Embed JSON (Discohook)')
    .addLabelComponents(new LabelBuilder().setLabel('Embed JSON (exemple à modifier)').setTextInputComponent(input));
}

// Formulaire du JSON Components V2.
function componentModal(panel) {
  const input = new TextInputBuilder()
    .setCustomId('component')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(message.MAX_JSON)
    .setPlaceholder('{"components":[{"type":17,"accent_color":6514417,"components":[...]}]}');
  // Formulaire prerempli : le component actuel s'il existe, sinon un exemple valide qu'il suffit de modifier.
  let value = message.COMPONENT_EXAMPLE;
  if (panel.kind === 'component') {
    const current = JSON.stringify({ components: panel.components || [] });
    if (current.length <= message.MAX_JSON) value = current;
  }
  input.setValue(value);
  return new ModalBuilder()
    .setCustomId(`dm_component:${panel.pid}`)
    .setTitle('Component V2 JSON')
    .addLabelComponents(new LabelBuilder().setLabel('Component V2 JSON (exemple à modifier)').setTextInputComponent(input));
}

function uploadedFiles(fields, id) {
  try {
    const files = fields?.getUploadedFiles?.(id);
    if (!files) return [];
    if (Array.isArray(files)) return files;
    if (typeof files.values === 'function') return [...files.values()];
    if (typeof files.first === 'function') { const f = files.first(); return f ? [f] : []; }
    return [];
  } catch { return []; }
}

function parseFileTokens(text) {
  const direct = senders.parseTokens(text);
  if (direct.length) return direct;
  const cleaned = String(text || '').replace(/["'`\[\]{}]/g, ' ').replace(/\\[nrt]/g, ' ');
  return senders.parseTokens(cleaned);
}

// Lit les fichiers .txt envoyes dans le formulaire des tokens (1 a 5 fichiers, 10 Mo max chacun, sans limite de tokens).
async function readTokenFiles(fields) {
  const files = uploadedFiles(fields, 'token_file');
  if (!files.length) return { tokens: [], count: 0, files: 0 };
  if (files.length > MAX_TOKEN_FILES) return { error: `Maximum ${MAX_TOKEN_FILES} fichiers par import.` };
  const found = [];
  for (const file of files) {
    const name = String(file?.name || 'fichier').replace(/\s+/g, ' ').slice(0, 60);
    const type = String(file?.contentType || '');
    if (!/\.(txt|text)$/i.test(name) && !type.startsWith('text/')) {
      return { error: `Fichier refusé (${name}) : utilise un fichier .txt.` };
    }
    const size = Number(file?.size);
    if (Number.isFinite(size) && size > MAX_TOKEN_FILE_BYTES) {
      return { error: `Fichier trop volumineux (${name}) : 10 Mo maximum.` };
    }
    if (!file?.url) return { error: `Lecture impossible du fichier ${name}.` };
    let res;
    try {
      const opts = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? { signal: AbortSignal.timeout(15000) } : {};
      res = await fetch(file.url, opts);
    } catch {
      return { error: `Lecture impossible du fichier ${name}.` };
    }
    if (!res?.ok) return { error: `Lecture impossible du fichier ${name}.` };
    let text;
    try { text = await res.text(); } catch { return { error: `Lecture impossible du fichier ${name}.` }; }
    if (text.length > MAX_TOKEN_FILE_BYTES) return { error: `Fichier trop volumineux (${name}) : 10 Mo maximum.` };
    const tokens = parseFileTokens(text);
    if (!tokens.length) return { error: `Aucun token valide dans le fichier ${name}.` };
    found.push(...tokens);
  }
  const unique = senders.parseTokens(found.join('\n'));
  if (!unique.length) return { error: 'Aucun token valide dans les fichiers importés.' };
  return { tokens: unique, count: unique.length, files: files.length };
}

function sendersModal(panel) {
  const input = new TextInputBuilder()
    .setCustomId('tokens')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(4000)
    .setPlaceholder('Colle ici tes tokens (1 par ligne) ou importe un fichier .txt');
  const current = senders.rawTokens(panel.userId).join('\n');
  if (current && current.length <= 4000) input.setValue(current);
  const upload = new FileUploadBuilder()
    .setCustomId('token_file')
    .setRequired(false)
    .setMinValues(0)
    .setMaxValues(MAX_TOKEN_FILES);
  return new ModalBuilder()
    .setCustomId(`dm_senders:${panel.pid}`)
    .setTitle('Tes bots émetteurs')
    .addLabelComponents(
      new LabelBuilder().setLabel('Tes tokens de bots (1 par ligne)').setTextInputComponent(input),
      new LabelBuilder().setLabel('Importer un fichier de tokens (.txt)').setFileUploadComponent(upload),
    );
}

async function onInteraction(interaction) {
  const id = interaction.customId || '';
  const pid = id.split(':')[1] || '';
  const panel = panels.get(pid);
  if (!panel) {
    return interaction.reply(ephemeral('Ce panel a expiré. Relance `.dmall`.')).catch(() => {});
  }
  if (interaction.user.id !== panel.userId) {
    return interaction.reply(ephemeral('Ce panneau appartient à un autre membre. Utilisez `/buybot` ou `/mybots` pour ouvrir le vôtre.')).catch(() => {});
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_text:')) {
    const value = String(interaction.fields.getTextInputValue('text') || '').trim().slice(0, 2000);
    if (!value) return interaction.reply(ephemeral('Le texte est vide.')).catch(() => {});
    panel.kind = 'text';
    panel.text = value;
    panel.embeds = [];
    panel.components = [];
    panel.viewStep = null;
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Texte enregistré.')).catch(() => {});
    }
    return editPanel(panel);
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_embed:')) {
    let raw = '';
    try { raw = interaction.fields.getTextInputValue('embed') || ''; } catch {}
    const parsed = message.parseEmbed(raw);
    if (parsed.error) return interaction.reply(ephemeral(`Embed refusé : ${parsed.error}`)).catch(() => {});
    panel.kind = 'embed';
    panel.text = parsed.doc.text;
    panel.embeds = parsed.doc.embeds;
    panel.components = [];
    panel.viewStep = null;
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Embed enregistré.')).catch(() => {});
    }
    return editPanel(panel);
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_component:')) {
    let raw = '';
    try { raw = interaction.fields.getTextInputValue('component') || ''; } catch {}
    const parsed = message.parseComponent(raw);
    if (parsed.error) return interaction.reply(ephemeral(`Component refusé : ${parsed.error}`)).catch(() => {});
    panel.kind = 'component';
    panel.text = '';
    panel.embeds = [];
    panel.components = parsed.doc.components;
    panel.viewStep = null;
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Component enregistré.')).catch(() => {});
    }
    return editPanel(panel);
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_senders:')) {
    const pasted = interaction.fields.getTextInputValue('tokens') || '';
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Tes bots émetteurs sont enregistrés.')).catch(() => {});
    }
    const imported = await readTokenFiles(interaction.fields);
    if (imported.error) {
      await interaction.followUp(ephemeral(imported.error)).catch(() => {});
      return;
    }
    const raw = [pasted, imported.tokens.join('\n')].filter(s => String(s).trim()).join('\n');
    const res = await senders.setTokens(panel.userId, raw);
    panel.viewStep = null;
    // Les tokens sont propres a chaque membre : seuls ses propres panels se mettent a jour.
    for (const other of panels.values()) {
      if (other.userId !== panel.userId) continue;
      other.viewStep = null;
      await refreshGuilds(other).catch(() => {});
      await editPanel(other);
    }
    const notes = [];
    if (imported.count) {
      const accepted = imported.tokens.filter(t => (res?.tokens || []).includes(t)).length;
      notes.push(`Fichier importé : ${accepted} token${accepted > 1 ? 's' : ''} accepté${accepted > 1 ? 's' : ''} sur ${imported.count}.`);
    }
    if (res?.rejected?.length) {
      const masked = res.rejected.slice(0, 5).map(t => `\`${String(t).slice(0, 6)}…\``).join(', ');
      notes.push(`Déjà utilisés par un autre membre, donc refusés : ${masked}`);
    }
    if (res?.connecting) {
      notes.push(`Connexion en cours de ${plural(res.connecting, 'bot émetteur', 'bots émetteurs')}... Le panel se met à jour tout seul.`);
    }
    if (notes.length) await interaction.followUp(ephemeral(notes.join('\n'))).catch(() => {});
    return;
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_edit:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    const choice = String(interaction.values?.[0] || 'text');
    if (choice === 'embed') return interaction.showModal(embedModal(panel));
    if (choice === 'component') return interaction.showModal(componentModal(panel));
    return interaction.showModal(textModal(panel));
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_tokens:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    return interaction.showModal(sendersModal(panel));
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_run:')) {
    const action = String(interaction.values?.[0] || '');
    if (action === 'stop') {
      if (!panel.sending) return interaction.reply(ephemeral("Aucun envoi n'est en cours.")).catch(() => {});
      panel.stopped = true;
      wakeAll(panel);
      return interaction.reply(ephemeral("Arrêt de l'envoi demandé.")).catch(() => {});
    }
    if (action === 'new_on' || action === 'new_off') {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
      panel.newOnly = action === 'new_on';
      panel.viewStep = 5;
      return interaction.update(renderPayload(panel)).catch(() => {});
    }
    if (action === 'online_on' || action === 'online_off') {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
      panel.onlineOnly = action === 'online_on';
      panel.viewStep = 5;
      return interaction.update(renderPayload(panel)).catch(() => {});
    }
    if (action !== 'start') return interaction.reply(ephemeral('Action inconnue.')).catch(() => {});
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    if (!message.valid(message.docOf(panel))) return interaction.reply(ephemeral("Écris d'abord ton message avec le menu de l'étape 3.")).catch(() => {});
    if (!(Array.isArray(panel.serverIds) && panel.serverIds.length)) return interaction.reply(ephemeral("Choisis d'abord un ou plusieurs serveurs dans la liste.")).catch(() => {});
    await interaction.deferUpdate().catch(() => {});
    launch(panel).catch(e => console.error('[dmall]', e));
    return;
  }

  // Choix des bots emetteurs actifs : seuls les bots coches envoient les MP.
  if (interaction.isStringSelectMenu() && id.startsWith('dm_bots:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    const values = interaction.values || [];
    if (values.includes('manage')) return interaction.showModal(sendersModal(panel));
    const tokens = senders.rawTokens(panel.userId);
    const chosen = new Set();
    for (const raw of values) {
      const idx = Number(raw);
      if (Number.isInteger(idx) && idx >= 0 && idx < tokens.length) chosen.add(tokens[idx]);
    }
    panel.viewStep = null;
    await senders.setActiveTokens(panel.userId, [...chosen]);
    await refreshGuilds(panel).catch(() => {});
    for (const other of panels.values()) {
      if (other === panel || other.userId !== panel.userId) continue;
      other.viewStep = null;
      await refreshGuilds(other).catch(() => {});
      await editPanel(other);
    }
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_step:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    const n = Number(interaction.values?.[0]);
    panel.viewStep = (Number.isInteger(n) && n >= 1 && n <= STEPS_TOTAL) ? n : null;
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_delay:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    const raw = String(interaction.values?.[0] || 'auto');
    const sec = Number(raw);
    if (raw === 'auto' || raw === '0' || !Number.isFinite(sec) || sec <= 0) {
      panel.delayMs = 0;
    } else {
      const ms = Math.round(sec * 1000);
      panel.delayMs = Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_SECONDS * 1000, ms));
    }
    panel.viewStep = null;
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_servers:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est déjà en cours.')).catch(() => {});
    const allowed = new Set((panel.guilds || []).map(g => g.id));
    const ids = [...new Set((interaction.values || []).filter(v => allowed.has(v)))];
    panel.serverIds = ids;
    panel.viewStep = null;
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  return interaction.reply(ephemeral('Action inconnue.')).catch(() => {});
}

module.exports = {
  SEND_DELAY_MS, MIN_DELAY_MS, DELAYS, AUTO_RATE_PER_SECOND, AUTO_MAX_RATE_PER_SECOND, AUTO_CONCURRENCY_PER_BOT, AUTO_CONCURRENCY, AUTO_MAX_CONCURRENCY, MEMBER_FETCH_CONCURRENCY, MEMBER_FETCH_TIMEOUT_MS, MAX_TOKEN_FILES, MAX_TOKEN_FILE_BYTES,
  readTokenFiles, panels, canUse, isOwner, renderPayload, openPanel, launch, editPanel, onInteraction, memberCount, mapLimit, withTimeout,
  message, messageState, messagePreview, textModal, embedModal, componentModal, buildDm, recipientOf,
  refreshGuilds, isAutoDelay, delayLabel, delayOptionLabel, sendDm, candidateUsers, isClosedDmError, progressLines, senderSummary, senderNames, scheduleEdit, sleepPanel, wakeAll,
  fmtDuration, fmtRate, fmtWhen, liveInfo, botOptionDesc, headerBanner, headerThumb, senderThumb, stateDot, nextStep, stepStates, stepHint, stepDesc, STEPS_TOTAL,
};
