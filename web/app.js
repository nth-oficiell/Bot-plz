(function () {
  'use strict';

  // Contrat des donnees (voir utils/webpanel.js) :
  // - /api/overview : expiring = les 8 premiers bots qui expirent, expiringTotal = le nombre total.
  // - /api/errors   : total = nombre d'erreurs filtrees, errors = les 80 premieres.
  // - /api/servers  : servers[].bots = un nombre (owner) ou une liste de bots (client).
  const app = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toasts');

  const PRODUCT_COLORS = {
    'Gestion': '#5865f2',
    'Shield': '#38bdf8',
    'Giveaway': '#f472b6',
    'Blacklist': '#ef4444',
    'Voice Master': '#22c55e',
    'Sanction': '#f59e0b',
    'Musique': '#a855f7',
    'Everyone': '#14b8a6',
    'Dmall': '#ec4899',
    'Boost': '#eab308',
    'Manager': '#818cf8',
    'Raid': '#f43f5e',
  };
  const STATE_META = {
    online: ['En ligne', 'ok'],
    starting: ['Démarrage…', 'warn'],
    offline: ['Arrêté', 'muted'],
    stopped: ['Arrêté', 'muted'],
    no_token: ['Token manquant', 'muted'],
    suspended: ['Suspendu', 'danger'],
    expired: ['Expiré', 'danger'],
  };
  const STATUS_TYPES = ['Playing', 'Watching', 'Listening', 'Competing', 'Streaming', 'Custom'];
  const PRESENCES = [['online', 'En ligne'], ['idle', 'Inactif'], ['dnd', 'Ne pas déranger'], ['invisible', 'Invisible']];
  const AUDIT_META = {
    login: ['Connexion', 'muted'],
    start: ['Démarrage', 'ok'],
    stop: ['Arrêt', 'warn'],
    restart: ['Redémarrage', 'ok'],
    update: ['Mise à jour', 'ok'],
    token: ['Token', 'warn'],
    status: ['Statut', 'muted'],
    rename: ['Renommage', 'muted'],
    extend: ['Prolongation', 'ok'],
    suspend: ['Suspension', 'danger'],
    unsuspend: ['Réactivation', 'ok'],
    delete: ['Suppression', 'danger'],
    bulk_start: ['Groupé · démarrer', 'ok'],
    bulk_stop: ['Groupé · arrêter', 'warn'],
    bulk_restart: ['Groupé · redémarrer', 'ok'],
    bulk_update: ['Groupé · mise à jour', 'ok'],
    bl_add: ['Blacklist', 'danger'],
    bl_remove: ['Retrait blacklist', 'ok'],
    maintenance: ['Maintenance', 'warn'],
    errors_clear: ['Journal vidé', 'muted'],
  };
  const BULK_META = {
    start: ['Tout démarrer', 'Tous les bots éligibles (token valide, non suspendus, non expirés) seront démarrés.', 'Tout démarrer', false],
    restart: ['Tout redémarrer', 'Tous les bots éligibles seront redémarrés.', 'Tout redémarrer', false],
    stop: ['Tout arrêter', 'Tous les bots visibles seront arrêtés et désactivés.', 'Tout arrêter', true],
    update: ['Mettre à jour le code', 'Le code source des bots visibles sera recopié depuis le modèle, puis les bots seront redémarrés.', 'Mettre à jour', false],
  };

  // Icônes monochromes (style trait), sans emoji.
  const ico = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    overview: ico('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
    bots: ico('<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M8 4h8M9 13h.01M15 13h.01M9 17h6"/>'),
    servers: ico('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>'),
    errors: ico('<path d="M12 4 3 20h18L12 4z"/><path d="M12 10v4M12 17h.01"/>'),
    blacklist: ico('<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>'),
    audit: ico('<path d="M4 6h16M4 12h16M4 18h10"/>'),
    account: ico('<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>'),
    search: ico('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
    refresh: ico('<path d="M20 11a8 8 0 0 0-14.9-3M4 5v3h3M4 13a8 8 0 0 0 14.9 3M20 19v-3h-3"/>'),
    close: ico('<path d="M6 6l12 12M18 6L6 18"/>'),
  };

  const S = {
    brand: 'Glow Bots',
    configured: false,
    me: null,
    view: 'overview',
    bots: [],
    overview: null,
    servers: null,
    errors: null,
    audit: null,
    blacklist: null,
    errorBot: '',
    loading: true,
    filter: 'all',
    search: '',
    detail: null,
    modal: null,
    confirm: null,
    bulkBusy: false,
    busy: {},
  };

  // ---------------------------------- utils ----------------------------------

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function colorOf(product) {
    return PRODUCT_COLORS[product] || '#6d7cff';
  }

  function initialOf(product) {
    const t = String(product || '?').trim();
    return (t[0] || '?').toUpperCase();
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString('fr-FR');
  }

  // Affiche « — » quand la donnée n'existe pas, au lieu d'un faux 0.
  function fmtCount(n) {
    return n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? '—' : fmtNum(n);
  }

  function fmtRemaining(ms) {
    if (ms == null) return '—';
    if (ms <= 0) return 'expiré';
    const total = Math.floor(ms / 1000);
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    if (d > 0) return `${d} j ${h} h`;
    if (h > 0) return `${h} h ${m} min`;
    return `${m} min`;
  }

  function fmtDate(ms) {
    if (!ms) return '—';
    try {
      return new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return '—';
    }
  }

  function fmtAgo(ms) {
    if (!ms) return '—';
    const diff = Date.now() - ms;
    if (diff < 60000) return "à l'instant";
    const min = Math.floor(diff / 60000);
    if (min < 60) return `il y a ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `il y a ${h} h`;
    const d = Math.floor(h / 24);
    return `il y a ${d} j`;
  }

  function fmtUptime(ms) {
    if (!ms) return '—';
    const total = Math.floor(ms / 1000);
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    if (d > 0) return `${d} j ${h} h`;
    if (h > 0) return `${h} h ${m} min`;
    return `${m} min`;
  }

  function statePill(state) {
    const meta = STATE_META[state] || [state || 'Inconnu', 'muted'];
    return `<span class="pill ${meta[1]}"><i class="dot"></i>${esc(meta[0])}</span>`;
  }

  function productBadge(product) {
    return `<div class="product-badge" style="--pc:${esc(colorOf(product))}">${esc(initialOf(product))}</div>`;
  }

  function toast(message, kind) {
    if (!toastRoot) return;
    const el = document.createElement('div');
    el.className = `toast ${kind || 'info'}`;
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }, 4200);
  }

  async function api(path, opts) {
    const options = { method: opts && opts.method ? opts.method : 'GET', credentials: 'same-origin', headers: {} };
    if (opts && opts.body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, options);
    let data = null;
    try { data = await res.json(); } catch {}
    if (res.status === 401) {
      S.me = null;
      S.overview = null;
      S.bots = [];
      render();
      throw new Error('Connexion requise.');
    }
    if (!res.ok) throw new Error((data && data.error) || `Erreur ${res.status}`);
    return data;
  }

  // ---------------------------------- vues ----------------------------------

  function viewTitle() {
    if (S.view === 'overview') return "Accueil";
    if (S.view === 'bots') return S.me && S.me.isOwner ? 'Tous les bots' : 'Mes bots';
    if (S.view === 'servers') return 'Serveurs';
    if (S.view === 'errors') return 'Erreurs';
    if (S.view === 'blacklist') return 'Blacklist';
    if (S.view === 'audit') return 'Historique';
    return 'Mon compte';
  }

  function viewSubtitle() {
    if (S.view === 'overview') return 'Résumé de tes bots, mis à jour automatiquement.';
    if (S.view === 'bots') return S.me && S.me.isOwner ? 'Tous les bots des clients. Clique sur « Gérer » pour ouvrir un bot.' : 'Démarre, arrête ou règle tes bots. Clique sur « Gérer » pour ouvrir un bot.';
    if (S.view === 'servers') return S.me && S.me.isOwner ? 'Tous les serveurs où les bots sont présents.' : 'Les serveurs où tes bots sont présents.';
    if (S.view === 'errors') return S.me && S.me.isOwner ? 'Les derniers problèmes signalés par le manager et les bots.' : 'Les derniers problèmes signalés par tes bots.';
    if (S.view === 'blacklist') return 'Les personnes blacklistées : blacklist globale et blacklists des bots Blacklist.';
    if (S.view === 'audit') return 'Les dernières actions faites depuis le panneau.';
    return 'Ton compte Discord et ce que tu peux faire ici.';
  }

  // ---------------------------------- connexion ----------------------------------

  function loginHtml() {
    const configured = S.configured;
    const setup = configured ? '' : `
      <div class="setup-box">
        <b>Connexion Discord indisponible.</b> Le bot manager n'est pas encore connecté à Discord.
        Vérifie qu'il est démarré (token valide dans <code>config.js</code>), puis recharge cette page.
      </div>`;
    return `
      <div class="login-wrap">
        <div class="login-card">
          <div class="brand-row">
            <div class="brand-logo">${esc(initialOf(S.brand))}</div>
            <div><div class="brand-name">${esc(S.brand)}</div><div class="brand-sub">Panneau de gestion</div></div>
          </div>
          <h1>Connexion</h1>
          <p>Connecte-toi avec le compte Discord qui possède tes bots (ou un compte owner).</p>
          ${configured
            ? `<a class="btn-discord" href="/auth/login">Se connecter avec Discord</a>`
            : `<button class="btn-discord" disabled>Connexion indisponible</button>`}
          <div class="login-note">La connexion se fait avec Discord. Aucun mot de passe n'est demandé.</div>
          ${setup}
        </div>
      </div>`;
  }

  // ---------------------------------- contenu ----------------------------------

  function statCard(value, label, cls, sub) {
    return `<div class="stat-card ${cls || ''}"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div>${sub ? `<div class="stat-sub">${esc(sub)}</div>` : ''}</div>`;
  }

  function overviewHtml() {
    const o = S.overview;
    const name = S.me ? (S.me.globalName || S.me.username) : '';
    if (!o) {
      return `<div class="hero-card"><div><h2>Bonjour, ${esc(name)}</h2><p>Chargement de tes données...</p></div></div>`;
    }
    const b = o.bots || {};
    const expiring = o.expiring || [];
    const expiringTotal = o.expiringTotal != null && Number.isFinite(Number(o.expiringTotal)) ? Number(o.expiringTotal) : expiring.length;
    const owner = o.scope === 'owner';
    const notOnline = b.offline != null || b.stopped != null ? (Number(b.offline) || 0) + (Number(b.stopped) || 0) : null;
    const stats = [
      statCard(fmtCount(b.total), 'Bots', '', owner ? `Pour ${fmtCount(o.clients)} client(s)` : 'Liés à ton compte Discord'),
      statCard(fmtCount(b.online), 'En ligne', 'ok', b.starting ? `${fmtCount(b.starting)} en cours de démarrage` : 'Allumés et connectés'),
      statCard(fmtCount(notOnline), 'Pas en ligne', 'muted', 'Arrêtés ou sans token'),
      statCard(fmtCount(expiringTotal), 'Expirent bientôt', expiringTotal ? 'warn' : 'muted', 'Dans moins de 7 jours'),
    ].join('');

    let ownerBlock = '';
    if (owner) {
      const m = o.manager || {};
      const sv = o.servers || {};
      const managerSub = [m.tag, m.sync && m.sync.sha ? `version ${m.sync.sha}` : null].filter(Boolean).join(' · ') || 'Bot manager';
      ownerBlock = `
        <div class="stats-grid">
          ${statCard(fmtCount(o.clients), 'Clients', '', 'Comptes avec au moins un bot')}
          ${statCard(fmtCount(sv.count), 'Serveurs', '', `${fmtCount(sv.botCount)} bot(s) connecté(s)${sv.personalBots ? ` dont ${fmtCount(sv.personalBots)} perso` : ''}`)}
          ${statCard(fmtCount(o.errors24h), 'Erreurs (24 h)', o.errors24h ? 'danger' : 'muted', 'Dernières 24 heures')}
          ${statCard(m.ping != null && Number.isFinite(Number(m.ping)) ? `${m.ping} ms` : '—', 'Latence du manager', m.ping != null && m.ping > 400 ? 'warn' : 'ok', managerSub)}
        </div>`;
    }

    let maintBlock = '';
    if (owner) {
      const mt = o.maintenance || {};
      maintBlock = `
        <div class="card maintenance-card">
          <h3 class="card-title">Maintenance de la boutique ${mt.enabled ? '<span class="pill warn"><i class="dot"></i>Activée</span>' : '<span class="pill ok"><i class="dot"></i>Désactivée</span>'}</h3>
          ${mt.enabled
            ? `<p class="card-desc">La boutique est en pause : les clients ne peuvent plus acheter ni renouveler. Message montré aux clients : « ${esc(mt.message)} »${mt.since ? ` · depuis ${esc(fmtAgo(mt.since))}` : ''}</p>
               <button class="btn small danger" data-action="maintenance-off">Arrêter la maintenance</button>`
            : `<p class="card-desc">Met la boutique en pause : les clients ne peuvent plus acheter ni renouveler.</p>
               <form data-form="maintenance">
                 <div class="form-row">
                   <div class="field"><label>Message montré aux clients (facultatif)</label><input name="message" maxlength="300" placeholder="Les achats reprennent dans quelques minutes."></div>
                   <div class="field" style="justify-content:flex-end"><label>&nbsp;</label><button class="btn small danger" type="submit">Activer la maintenance</button></div>
                 </div>
               </form>`}
        </div>`;
    }

    const expiringHtml = expiring.length
      ? `<div class="list">${expiring.map(e => {
          const left = fmtRemaining(e.remainingMs);
          const color = colorOf(e.product);
          return `<div class="list-row">
            <div class="product-badge" style="--pc:${esc(color)}">${esc(initialOf(e.product))}</div>
            <div class="list-main"><div class="list-name">${esc(e.name || e.product)} <span class="muted small">· n°${esc(e.id)}</span></div><div class="list-sub">${esc(e.product)} · expire le ${esc(fmtDate(e.expiresAt))}</div></div>
            <div class="list-side"><b>${esc(left)}</b><span class="muted">restant</span></div>
            <button class="btn ghost small" data-act="detail" data-id="${esc(e.id)}">Gérer</button>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty"><b>Tout est à jour</b>Aucun bot n'expire dans les 7 prochains jours.</div>`;

    const products = Object.entries(o.products || {}).sort((a, b2) => b2[1] - a[1]);
    const total = b.total || 0;
    const productsHtml = products.length
      ? `<div class="progress-list">${products.map(([p, n]) => {
          const pct = total ? Math.round((n / total) * 100) : 0;
          return `<div class="progress-row">
            <div class="progress-head"><span>${esc(p)}</span><span class="muted">${n} bot${n > 1 ? 's' : ''} · ${pct}%</span></div>
            <div class="progress-bar"><i style="width:${pct}%;background:${esc(colorOf(p))}"></i></div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty">Aucun bot pour le moment.</div>`;

    const helpSteps = owner
      ? [
          'Dans « Tous les bots », choisis une action dans le sélecteur « Action… » d’un bot pour le démarrer, l’arrêter ou le redémarrer. « Action groupée… » agit sur tous les bots.',
          'Clique sur « Gérer » pour ouvrir un bot : token, statut, abonnement, suspension, suppression.',
          'Le chiffre « Clients », la maintenance de la boutique, la « Blacklist » et l’« Historique » servent à gérer les clients et la boutique.',
        ]
      : [
          'Dans « Mes bots », choisis une action dans le sélecteur « Action… » d’un bot pour le démarrer, l’arrêter ou le redémarrer.',
          'Clique sur « Gérer » pour ouvrir un bot : changer son token, son statut, l’inviter sur un serveur ou voir ses erreurs.',
          'Un bot expiré ou suspendu ne peut pas démarrer. Pour le renouveler, utilise /renewbot sur Discord.',
        ];
    const helpHtml = `
      <div class="card">
        <h3 class="card-title">Comment utiliser le panneau</h3>
        <ol class="help-list">${helpSteps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
      </div>`;

    return `
      <div class="hero-card">
        <div>
          <h2>Bonjour, ${esc(name)}</h2>
          <p>${owner ? 'Tu es owner : tu vois et gères tous les bots du manager.' : 'Voici l’état de tes bots. Ouvre « Mes bots » pour en gérer un.'}</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary" data-view="bots">Voir ${S.me.isOwner ? 'tous les bots' : 'mes bots'}</button>
          <button class="btn" data-action="refresh">Actualiser</button>
        </div>
      </div>
      <div class="stats-grid">${stats}</div>
      ${ownerBlock}
      ${maintBlock}
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Expirent bientôt</h3>
          <p class="card-desc">Bots dont l’abonnement se termine dans moins de 7 jours.${expiringTotal > expiring.length ? ` ${expiring.length} premier(s) affiché(s) sur ${expiringTotal}.` : ''}</p>
          ${expiringHtml}
        </div>
        <div class="card">
          <h3 class="card-title">Bots par produit</h3>
          <p class="card-desc">Nombre de bots pour chaque type de bot.</p>
          ${productsHtml}
        </div>
      </div>
      ${helpHtml}`;
  }

  function filteredBots() {
    let list = (S.bots || []).slice();
    if (S.filter === 'online') list = list.filter(b => b.state === 'online' || b.state === 'starting');
    else if (S.filter === 'stopped') list = list.filter(b => ['stopped', 'offline', 'no_token'].includes(b.state));
    else if (S.filter === 'expired') list = list.filter(b => b.state === 'expired' || b.state === 'suspended');
    const q = S.search.trim().toLowerCase();
    if (q) {
      list = list.filter(b => [b.name, b.product, b.id, b.tag, b.owner && b.owner.username, b.owner && b.owner.id].filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    return list;
  }

  function botCard(b) {
    const blocked = ['suspended', 'expired', 'no_token'].includes(b.state);
    const online = b.state === 'online' || b.state === 'starting';
    const busy = Boolean(S.busy[b.id]);
    const ownerLine = S.me && S.me.isOwner && b.owner && b.owner.id !== S.me.id
      ? `<div class="bot-owner"><img src="${esc(b.owner.avatar)}" alt=""> ${esc(b.owner.username || 'Client')} <span class="muted">(${esc(b.owner.id)})</span></div>`
      : '';
    const exp = b.expired ? 'Expiré' : (b.remainingMs != null ? fmtRemaining(b.remainingMs) : '—');
    return `
      <article class="bot-card" style="--pc:${esc(colorOf(b.product))}">
        <div class="bot-head">
          ${productBadge(b.product)}
          <div class="bot-title">
            <h3>${esc(b.name || b.product)}</h3>
            <div class="sub">${esc(b.product)} · n°${esc(b.id)}${b.tag ? ` · ${esc(b.tag)}` : ''}</div>
          </div>
          ${statePill(b.state)}
        </div>
        ${ownerLine}
        <div class="bot-meta">
          <div class="meta-item"><span class="meta-key">Temps restant</span><span class="meta-val">${esc(exp)}</span></div>
          <div class="meta-item"><span class="meta-key">Serveurs</span><span class="meta-val">${b.state === 'online' && b.guilds != null ? fmtNum(b.guilds) : '—'}</span></div>
          <div class="meta-item"><span class="meta-key">Latence</span><span class="meta-val">${b.ping != null ? `${b.ping} ms` : '—'}</span></div>
          <div class="meta-item"><span class="meta-key">Token</span><span class="meta-val">${b.hasToken ? 'Enregistré' : 'Manquant'}</span></div>
        </div>
        ${b.state === 'suspended' && b.suspendedReason ? `<div class="bot-owner muted">Motif : ${esc(b.suspendedReason)}</div>` : ''}
        <div class="bot-actions">
          <button class="btn small" data-act="detail" data-id="${esc(b.id)}">Gérer</button>
          <select class="filter-select bot-action-select" data-bot-action data-id="${esc(b.id)}" aria-label="Action pour ce bot" ${busy ? 'disabled' : ''}>
            <option value="">Action…</option>
            ${online
              ? `<option value="stop">Arrêter</option>`
              : `<option value="start" ${blocked ? 'disabled' : ''}>Démarrer</option>`}
            <option value="restart" ${blocked ? 'disabled' : ''}>Redémarrer</option>
          </select>
        </div>
      </article>`;
  }

  function botsHtml() {
    if (!S.overview) return `<div class="empty">Chargement des bots...</div>`;
    const list = filteredBots();
    const filters = [
      ['all', 'Tous', (S.bots || []).length],
      ['online', 'En ligne', (S.bots || []).filter(b => b.state === 'online' || b.state === 'starting').length],
      ['stopped', 'Pas en ligne', (S.bots || []).filter(b => ['stopped', 'offline', 'no_token'].includes(b.state)).length],
      ['expired', 'Expirés / suspendus', (S.bots || []).filter(b => b.state === 'expired' || b.state === 'suspended').length],
    ];
    const filterSel = `<select class="filter-select" data-bot-filter aria-label="Filtrer les bots">${filters.map(([id, label, n]) => `<option value="${id}" ${S.filter === id ? 'selected' : ''}>${esc(label)} (${n})</option>`).join('')}</select>`;
    const cards = list.length
      ? `<div class="bot-grid">${list.map(botCard).join('')}</div>`
      : `<div class="empty"><b>Aucun bot trouvé</b>${S.search || S.filter !== 'all' ? 'Essaie un autre filtre ou une autre recherche.' : (S.me && S.me.isOwner ? 'Aucun bot sur le manager.' : "Aucun bot n'est associé à ce compte Discord.")}</div>`;
    const bulk = `
      <select class="filter-select" data-bulk-select aria-label="Action groupée" ${S.bulkBusy ? 'disabled' : ''}>
        <option value="">Action groupée…</option>
        <option value="start">Tout démarrer</option>
        <option value="restart">Tout redémarrer</option>
        <option value="stop">Tout arrêter</option>
        <option value="update">Mettre à jour le code</option>
      </select>`;
    return `
      <div class="toolbar"><div class="filters">${filterSel}</div><div class="toolbar-right"><span class="muted small">${list.length === (S.bots || []).length ? `${list.length} bot(s)` : `${list.length} bot(s) affiché(s) sur ${(S.bots || []).length}`}</span>${bulk}</div></div>
      ${cards}`;
  }

  function serversHtml() {
    const d = S.servers;
    if (!d) return `<div class="empty">Chargement des serveurs...</div>`;
    const q = S.search.trim().toLowerCase();
    let list = (d.servers || []).slice();
    if (q) list = list.filter(s => String(s.name || '').toLowerCase().includes(q) || (Array.isArray(s.bots) && s.bots.some(b => typeof b === 'object' && String(b.name || '').toLowerCase().includes(q))));
    const allServers = d.servers || [];
    const biggest = allServers.length ? allServers.reduce((n, s) => Math.max(n, Number(s.members) || 0), 0) : null;
    const summary = `
      <div class="stats-grid">
        ${statCard(fmtCount(allServers.length), 'Serveurs', '', 'Où les bots sont présents')}
        ${statCard(fmtCount(d.botCount), 'Bots connectés', 'ok', d.personalBots ? `dont ${fmtCount(d.personalBots)} perso` : 'Bots en ligne comptés')}
        ${statCard(fmtCount(biggest), 'Plus gros serveur', 'muted', 'Nombre de membres')}
      </div>`;
    const rows = list.length
      ? `<div class="list">${list.map(s => {
          const botsLabel = Array.isArray(s.bots)
            ? s.bots.map(b => typeof b === 'object' ? (b.name || b.product || `Bot n°${b.id}`) : s.bots.length).join(', ')
            : `${s.bots || 0} bot(s)`;
          const ico = s.icon ? `<div class="srv-ico"><img src="${esc(s.icon)}" alt=""></div>` : `<div class="srv-ico">${esc(initialOf(s.name))}</div>`;
          const link = s.vanity ? ` · <a href="https://discord.gg/${esc(s.vanity)}" target="_blank" rel="noopener">discord.gg/${esc(s.vanity)}</a>` : '';
          return `<div class="list-row">
            ${ico}
            <div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">${esc(botsLabel)}${link}</div></div>
            <div class="list-side"><b>${fmtCount(s.members)}</b>membres</div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty"><b>Aucun serveur trouvé</b>${S.search ? 'Essaie une autre recherche.' : 'Les serveurs apparaissent quand les bots sont en ligne.'}</div>`;
    return `${summary}<div class="card">
      <h3 class="card-title">Liste des serveurs</h3>
      <p class="card-desc">${d.scope === 'owner' ? 'Chaque serveur avec le nombre de bots présents et de membres.' : 'Sous chaque serveur : les bots qui y sont. À droite : le nombre de membres.'}</p>
      ${rows}
    </div>`;
  }

  function errorsHtml() {
    const d = S.errors;
    if (!d) return `<div class="empty">Chargement des erreurs...</div>`;
    const q = S.search.trim().toLowerCase();
    let list = (d.errors || []).slice();
    if (q) list = list.filter(e => [e.product, e.name, e.source, e.message, e.subId].filter(Boolean).join(' ').toLowerCase().includes(q));
    const opts = [['', 'Tous les bots']].concat((S.bots || []).map(b => [String(b.id), `n°${b.id} · ${b.name || b.product}`]));
    if (d.scope === 'owner') opts.push(['manager', 'Manager (pas un bot)']);
    const sel = `<select data-errorbot class="filter-select" aria-label="Filtrer par bot">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(S.errorBot) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const errorTotal = q || d.total == null ? list.length : Number(d.total) || list.length;
    const errorCount = errorTotal > list.length ? `${fmtCount(errorTotal)} erreur(s) · ${list.length} affichée(s)` : `${fmtCount(errorTotal)} erreur(s)`;
    const bar = `
      <div class="toolbar">
        <div class="filters">${sel}</div>
        <div class="toolbar-right"><span class="muted small">${errorCount}</span>
        ${d.scope === 'owner' ? `<button class="btn small danger" data-action="clear-errors">Vider le journal</button>` : ''}</div>
      </div>`;
    if (!list.length) return `${bar}<div class="empty"><b>Aucune erreur</b>${S.errorBot ? 'Aucune erreur récente pour ce filtre.' : (d.scope === 'owner' ? 'Le journal du manager et des bots est vide.' : 'Aucune erreur récente pour tes bots.')}</div>`;
    return `${bar}<div class="list">${list.map(e => `
      <div class="err-row">
        <div class="err-head">
          <span class="pill danger">${esc(e.source || 'erreur')}</span>
          <b>${esc(e.subId ? `Bot n°${e.subId}` : 'Manager')}</b>${e.name ? ` · ${esc(e.name)}` : ''}${e.product ? ` · ${esc(e.product)}` : ''}
          <span>· ${esc(fmtAgo(e.at))}</span>
          ${S.me && S.me.isOwner && e.subId ? `<button class="btn ghost small" data-act="detail" data-id="${esc(e.subId)}">Voir le bot</button>` : ''}
        </div>
        <div class="err-msg">${esc(e.message)}</div>
        ${e.stack ? `<details><summary>Détails techniques</summary><pre>${esc(e.stack)}</pre></details>` : ''}
      </div>`).join('')}</div>`;
  }

  function blacklistHtml() {
    const d = S.blacklist;
    if (!d) return `<div class="empty">Chargement de la blacklist...</div>`;
    const q = S.search.trim().toLowerCase();
    const match = e => !q || [e.username, e.id, e.reason, e.by].filter(Boolean).join(' ').toLowerCase().includes(q);
    const all = d.items || [];
    const items = all.filter(match);
    const rows = items.length
      ? `<div class="list">${items.map(e => `
          <div class="list-row">
            <div class="srv-ico">${ICONS.blacklist}</div>
            <div class="list-main">
              <div class="list-name">${esc(e.username || 'Nom inconnu')} <span class="muted small">· ${esc(e.id)}</span></div>
              <div class="list-sub">${e.reason ? `Raison : ${esc(e.reason)} · ` : ''}ajouté ${esc(fmtAgo(e.at))}${e.by ? ` · par ${esc(e.by)}` : ''}</div>
            </div>
            <div class="list-side"><button class="btn small" data-action="unbl" data-id="${esc(e.id)}">Retirer</button></div>
          </div>`).join('')}</div>`
      : `<div class="empty"><b>${all.length ? 'Aucun résultat' : 'Personne dans la blacklist globale'}</b>${all.length ? 'Essaie une autre recherche.' : 'Aucune personne bannie par la commande /bl ni depuis ce formulaire.'}</div>`;
    const botCards = (d.botLists || []).map(list => {
      const listAll = list.items || [];
      const listItems = listAll.filter(match);
      const body = listItems.length
        ? `<div class="list">${listItems.map(e => `
            <div class="list-row">
              <div class="srv-ico">${ICONS.blacklist}</div>
              <div class="list-main">
                <div class="list-name">${esc(e.username || 'Nom inconnu')} <span class="muted small">· ${esc(e.id)}</span></div>
                <div class="list-sub">${e.reason ? `Raison : ${esc(e.reason)} · ` : ''}${e.at ? `ajouté ${esc(fmtAgo(e.at))}` : 'date inconnue'}${e.by ? ` · par ${esc(e.by)}` : ''}</div>
              </div>
            </div>`).join('')}</div>`
        : `<div class="empty"><b>Aucun résultat</b>Essaie une autre recherche.</div>`;
      return `
        <div class="card">
          <h3 class="card-title">Blacklist du bot n°${esc(list.subId)} · ${esc(list.name)} <span class="muted small">(${listItems.length}${q && listItems.length !== listAll.length ? ` sur ${listAll.length}` : ''})</span></h3>
          <p class="card-desc">Personnes blacklistées avec la commande du bot. Pour en retirer une, utilise la commande du bot sur Discord (<code>unblacklist</code>).</p>
          ${body}
        </div>`;
    }).join('');
    return `
      <div class="card">
        <h3 class="card-title">Blacklister une personne</h3>
        <p class="card-desc">La personne est bannie de tous les serveurs de tous les bots connectés. Elle est bannie de nouveau si elle revient.</p>
        <form data-form="blacklist">
          <div class="form-row">
            <div class="field"><label>ID Discord de la personne</label><input name="userId" maxlength="21" inputmode="numeric" placeholder="Ex. 123456789012345678" required></div>
            <div class="field"><label>Raison (facultatif)</label><input name="reason" maxlength="300" placeholder="Ex. Spam, arnaque…"></div>
          </div>
          <div class="form-actions"><button class="btn danger small" type="submit">Blacklister partout</button></div>
        </form>
      </div>
      <div class="card"><h3 class="card-title">Personnes blacklistées <span class="muted small">(${items.length}${q && items.length !== all.length ? ` sur ${all.length}` : ''})</span></h3>${rows}</div>
      ${botCards}`;
  }

  function auditHtml() {
    const d = S.audit;
    if (!d) return `<div class="empty">Chargement de l'historique...</div>`;
    const q = S.search.trim().toLowerCase();
    let list = (d.entries || []).slice();
    if (q) list = list.filter(e => [e.action, e.detail, e.actor, e.product, e.subId].filter(Boolean).join(' ').toLowerCase().includes(q));
    if (!list.length) return `<div class="empty"><b>Aucune action</b>Les actions faites depuis le panneau apparaîtront ici.</div>`;
    return `<div class="list">${list.map(e => {
      const meta = AUDIT_META[e.action] || [e.action || 'action', 'muted'];
      return `<div class="list-row audit-row">
        <span class="pill ${meta[1]}">${esc(meta[0])}</span>
        <div class="list-main"><div class="list-name">${esc(e.detail || meta[0])}</div><div class="list-sub">${esc(fmtAgo(e.at))} · par ${esc(e.actor || '—')}${e.product ? ` · ${esc(e.product)}` : ''}${e.subId ? ` · n°${esc(e.subId)}` : ''}</div></div>
      </div>`;
    }).join('')}</div>`;
  }

  function accountHtml() {
    const me = S.me;
    return `
      <div class="card">
        <div class="profile-card">
          <img class="avatar" src="${esc(me.avatar)}" alt="">
          <div>
            <div class="profile-name">${esc(me.globalName || me.username)}</div>
            <div class="muted">@${esc(me.username)} · <span class="user-role ${me.isOwner ? 'owner' : ''}">${me.isOwner ? 'Owner' : 'Client'}</span></div>
          </div>
          <div style="margin-left:auto"><button class="btn ghost" data-action="logout">Se déconnecter</button></div>
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Ton compte</h3>
          <div class="kv">
            <div class="mini"><span>ID Discord</span><b>${esc(me.id)}</b></div>
            <div class="mini"><span>Rôle</span><b>${me.isOwner ? 'Owner : voit et gère tous les bots' : 'Client : voit et gère ses bots'}</b></div>
            <div class="mini"><span>Connexion</span><b>Via Discord</b></div>
            <div class="mini"><span>Durée de la session</span><b>7 jours</b></div>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">Ce que tu peux faire</h3>
          <p class="card-desc">${me.isOwner ? 'Tu vois et gères tous les bots, tous les serveurs et toutes les erreurs. Tu as aussi la blacklist, la maintenance et l’historique.' : 'Tu vois et gères seulement les bots liés à ton compte Discord. Les autres clients ne voient pas tes bots.'}</p>
          <div class="kv">
            <div class="mini"><span>Bots visibles</span><b>${me.isOwner ? 'Tous les bots' : 'Tes bots'}</b></div>
            <div class="mini"><span>Actions</span><b>${me.isOwner ? 'Tout : démarrer, arrêter, token, statut, abonnement, suspension, suppression' : 'Démarrer, arrêter, redémarrer, token, statut, nom, mise à jour'}</b></div>
          </div>
        </div>
      </div>
      <div class="card">
        <h3 class="card-title">À savoir</h3>
        <ul class="help-list">
          <li>Pour renouveler un bot : commande <code>/renewbot</code> sur Discord${me.isOwner ? ', ou « Prolonger l’abonnement » dans « Gérer »' : ''}.</li>
          <li>L'action « Mettre à jour » dans « Gérer » remet le code du bot à jour.</li>
          <li>Ne partage jamais le token d’un bot : il donne le contrôle total du bot.</li>
          <li>Les chiffres du panneau viennent directement du bot manager. Le panneau se met à jour toutes les 20 secondes.</li>
        </ul>
      </div>`;
  }

  function contentHtml() {
    if (S.view === 'overview') return overviewHtml();
    if (S.view === 'bots') return botsHtml();
    if (S.view === 'servers') return serversHtml();
    if (S.view === 'errors') return errorsHtml();
    if (S.view === 'blacklist') return blacklistHtml();
    if (S.view === 'audit') return auditHtml();
    return accountHtml();
  }

  // ---------------------------------- shell ----------------------------------

  function shellHtml() {
    const me = S.me;
    const views = [
      ['overview', 'Accueil'],
      ['bots', me.isOwner ? 'Tous les bots' : 'Mes bots'],
      ['servers', 'Serveurs'],
      ['errors', 'Erreurs'],
      ...(me.isOwner ? [['blacklist', 'Blacklist']] : []),
      ['audit', 'Historique'],
      ['account', 'Mon compte'],
    ];
    const nav = views.map(([id, label]) => `<button class="nav-item ${S.view === id ? 'active' : ''}" data-view="${id}"><span class="nav-ico">${ICONS[id] || ''}</span><span>${esc(label)}</span></button>`).join('');
    const navSelect = `<select class="filter-select nav-select" data-view-select aria-label="Choisir une page">${views.map(([id, label]) => `<option value="${id}" ${S.view === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    return `
      <div class="layout">
        <aside class="sidebar">
          <div class="brand-row">
            <div class="brand-logo">${esc(initialOf(S.brand))}</div>
            <div><div class="brand-name">${esc(S.brand)}</div><div class="brand-sub">Panneau de gestion</div></div>
          </div>
          <nav class="nav">${nav}</nav>
          ${navSelect}
          <div class="side-foot">
            <div class="user-card">
              <img class="avatar" src="${esc(me.avatar)}" alt="">
              <div class="user-meta"><div class="user-name">${esc(me.globalName || me.username)}</div><div class="user-role ${me.isOwner ? 'owner' : ''}">${me.isOwner ? 'Owner' : 'Client'}</div></div>
            </div>
            <button class="btn ghost small" data-action="logout">Se déconnecter</button>
          </div>
        </aside>
        <main class="main">
          <header class="topbar">
            <div class="topbar-title"><h1>${esc(viewTitle())}</h1><p>${esc(viewSubtitle())}</p></div>
            <div class="topbar-tools">
              <div class="search"><span>${ICONS.search}</span><input id="search" type="search" placeholder="Rechercher…" aria-label="Rechercher" value="${esc(S.search)}" autocomplete="off"></div>
              <button class="btn ghost" data-action="refresh">${ICONS.refresh}Actualiser</button>
            </div>
          </header>
          <section id="content" class="content">${contentHtml()}</section>
        </main>
      </div>`;
  }

  function render() {
    if (!S.me) {
      app.innerHTML = loginHtml();
      return;
    }
    app.innerHTML = shellHtml();
  }

  function renderContent() {
    const el = document.getElementById('content');
    if (el) el.innerHTML = contentHtml();
  }

  // ---------------------------------- modales ----------------------------------

  function detailModalHtml() {
    const d = S.detail;
    const blocked = ['suspended', 'expired', 'no_token'].includes(d.state);
    const online = d.state === 'online' || d.state === 'starting';
    const st = d.status || { text: '', type: 'Playing', presence: 'online' };
    const typeOpts = STATUS_TYPES.map(t => `<option value="${esc(t)}" ${t === st.type ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const presOpts = PRESENCES.map(([v, l]) => `<option value="${esc(v)}" ${v === st.presence ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const servers = (d.servers || []).length
      ? d.servers.map(s => `<div class="list-row"><div class="srv-ico">${s.icon ? `<img src="${esc(s.icon)}" alt="">` : esc(initialOf(s.name))}</div><div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">#${esc(s.id)}</div></div><div class="list-side"><b>${fmtCount(s.members)}</b>membres</div></div>`).join('')
      : `<div class="empty"><b>Aucun serveur</b>${d.online ? "Ce bot n'est dans aucun serveur." : 'Le bot doit être en ligne pour afficher ses serveurs.'}</div>`;
    const errors = (d.errors || []).length
      ? d.errors.slice(0, 8).map(e => `<div class="err-row"><div class="err-head"><span class="pill danger">${esc(e.source || 'erreur')}</span><span>${esc(fmtAgo(e.at))}</span></div><div class="err-msg">${esc(e.message)}</div></div>`).join('')
      : `<div class="empty">Aucune erreur récente pour ce bot.</div>`;
    const isOwner = Boolean(S.me && S.me.isOwner);
    const ownerTools = isOwner ? `
          <h4>Options owner</h4>
      <div class="owner-tools">
        <div class="tool-block">
          <div class="tool-title">Prolonger l'abonnement</div>
          <form data-form="extend" data-id="${esc(d.id)}" class="inline-form">
            <select name="days" aria-label="Nombre de jours" required>
              <option value="1">1 jour</option>
              <option value="7">7 jours</option>
              <option value="30" selected>30 jours</option>
              <option value="90">90 jours</option>
              <option value="180">180 jours</option>
              <option value="365">365 jours</option>
            </select>
            <button class="btn small" type="submit">Ajouter</button>
          </form>
        </div>
        <div class="tool-block">
          <div class="tool-title">${d.suspended ? 'Bot suspendu' : 'Suspendre le bot'}</div>
          ${d.suspended
            ? `<button class="btn small primary" type="button" data-act="unsuspend" data-id="${esc(d.id)}">Réactiver le bot</button>`
            : `<form data-form="suspend" data-id="${esc(d.id)}" class="inline-form">
                 <input name="reason" maxlength="300" placeholder="Raison (facultatif)">
                 <button class="btn small danger" type="submit">Suspendre</button>
               </form>`}
        </div>
        <div class="tool-block danger-zone">
          <div class="tool-title">Supprimer le bot</div>
          <div class="muted small">Définitif : le bot est arrêté et son abonnement est supprimé.</div>
          <button class="btn small danger" type="button" data-action="ask-delete">Supprimer le bot</button>
        </div>
      </div>` : '';
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div class="bot-head">
              ${productBadge(d.product)}
              <div class="bot-title">
                <h3>${esc(d.name || d.product)} ${statePill(d.state)}</h3>
                <div class="sub">${esc(d.product)} · bot n°${esc(d.id)}${d.tag ? ` · ${esc(d.tag)}` : ''}</div>
              </div>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="Fermer">${ICONS.close}</button>
          </div>
          <h4 style="margin:0 0 8px">Actions</h4>
          <div class="modal-actions">
            <select class="filter-select detail-action-select" data-detail-action data-id="${esc(d.id)}" aria-label="Choisir une action">
              <option value="">Choisir une action…</option>
              ${online
                ? `<option value="stop">Arrêter</option>`
                : `<option value="start" ${blocked ? 'disabled' : ''}>Démarrer</option>`}
              <option value="restart" ${blocked ? 'disabled' : ''}>Redémarrer</option>
              <option value="update" ${d.suspended ? 'disabled' : ''}>Mettre à jour</option>
              <option value="token">Changer le token</option>
              ${isOwner ? '' : '<option value="renew">Comment renouveler ?</option>'}
            </select>
            ${d.invite ? `<a class="btn primary small" href="${esc(d.invite)}" target="_blank" rel="noopener">Inviter le bot</a>` : ''}
          </div>
          <div class="mini-grid">
            <div class="mini"><span>Numéro</span><b>#${esc(d.id)}</b></div>
            <div class="mini"><span>Propriétaire</span><b>${esc(d.owner ? (d.owner.globalName || d.owner.username || d.owner.id) : '—')}</b></div>
            <div class="mini"><span>Expire le</span><b>${d.expired ? 'Expiré' : esc(fmtDate(d.expiresAt))}${!d.expired && d.remainingMs != null ? ` (${esc(fmtRemaining(d.remainingMs))})` : ''}</b></div>
            <div class="mini"><span>Serveurs</span><b>${d.online && d.guilds != null ? fmtNum(d.guilds) : '—'}</b></div>
            <div class="mini"><span>Latence</span><b>${d.ping != null ? `${d.ping} ms` : '—'}</b></div>
            <div class="mini"><span>En ligne depuis</span><b>${d.online && d.uptime ? esc(fmtUptime(d.uptime)) : '—'}</b></div>
            <div class="mini"><span>Token</span><b>${d.hasToken ? 'Enregistré' : 'Manquant'}</b></div>
            <div class="mini"><span>ID de l'application</span><b>${esc(d.appId || '—')}</b></div>
          </div>
          ${d.suspended ? `<div class="setup-box"><b>Bot suspendu.</b> ${esc(d.suspendedReason || 'Contacte le support.')}</div>` : ''}
          ${ownerTools}

          <h4>Nom du bot</h4>
          <form data-form="rename" data-id="${esc(d.id)}" class="inline-form">
            <input name="name" maxlength="40" value="${esc(d.name || '')}" placeholder="${esc(d.product)}" required>
            <button class="btn small" type="submit">Renommer</button>
          </form>

          <h4>Statut affiché dans Discord</h4>
          <form data-form="status" data-id="${esc(d.id)}">
            <div class="form-row">
              <div class="field"><label>Texte du statut</label><input name="text" maxlength="128" value="${esc(st.text || '')}" placeholder="Ex. /help · Glow Bots"></div>
              <div class="field"><label>Type de statut</label><select name="type">${typeOpts}</select></div>
            </div>
            <div class="field"><label>Disponibilité</label><select name="presence">${presOpts}</select></div>
            <div class="form-actions"><button class="btn primary small" type="submit">Enregistrer le statut</button></div>
          </form>

          <h4>Serveurs où le bot est présent</h4>
          <div class="list">${servers}</div>
          <h4>Dernières erreurs</h4>
          <div class="list">${errors}</div>
          ${d.code ? `<div class="code-box">Code de récupération : <code>${esc(d.code)}</code> — utile si ton compte Discord est banni (commande <code>/recupbot</code>).</div>` : ''}
        </div>
      </div>`;
  }

  function tokenModalHtml() {
    const d = S.detail;
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal narrow" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3 style="margin:0;font-size:18px">Changer le token</h3>
              <div class="muted small">Bot ${esc(d.name || d.product)} · n°${esc(d.id)}</div>
            </div>
            <button class="icon-btn" type="button" data-action="back-detail" aria-label="Retour">${ICONS.close}</button>
          </div>
          <p class="hint">Colle ici le nouveau token du bot (Discord Developer Portal → Bot → Reset Token). Le bot redémarre avec ce token. Il n’est jamais affiché ensuite.</p>
          <form data-form="token" data-id="${esc(d.id)}">
            <div class="field"><label>Token du bot</label><input name="token" type="password" autocomplete="off" spellcheck="false" placeholder="Colle le token ici" required></div>
            <div class="form-actions">
              <button class="btn ghost small" type="button" data-action="back-detail">Annuler</button>
              <button class="btn primary small" type="submit">Enregistrer et démarrer</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  function confirmModalHtml() {
    const c = S.confirm;
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal narrow" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div><h3 style="margin:0;font-size:18px">${esc(c.title)}</h3></div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="Fermer">${ICONS.close}</button>
          </div>
          <p class="hint">${esc(c.text)}</p>
          <div class="form-actions">
            <button class="btn ghost small" type="button" data-action="close-modal">Annuler</button>
            <button class="btn small ${c.danger ? 'danger' : 'primary'}" type="button" data-action="confirm-ok">${esc(c.label || 'Confirmer')}</button>
          </div>
        </div>
      </div>`;
  }

  function renderModal() {
    if (S.confirm) {
      modalRoot.innerHTML = confirmModalHtml();
      return;
    }
    if (!S.detail) {
      modalRoot.innerHTML = '';
      return;
    }
    modalRoot.innerHTML = S.modal === 'token' ? tokenModalHtml() : detailModalHtml();
  }

  function closeModal() {
    S.detail = null;
    S.modal = null;
    S.confirm = null;
    renderModal();
  }

  async function openDetail(id) {
    try {
      S.detail = await api(`/api/bots/${id}`);
      S.modal = null;
      renderModal();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---------------------------------- actions ----------------------------------

  function goView(id) {
    if (!S.me || !id) return;
    const views = ['overview', 'bots', 'servers', 'errors', 'audit', 'account'];
    if (S.me.isOwner) views.push('blacklist');
    if (!views.includes(id)) return;
    S.view = id;
    S.search = '';
    S.filter = 'all';
    S.errorBot = '';
    render();
    if (!S.overview) loadAll();
  }

  async function loadAll() {
    if (!S.me) return;
    try {
      const errUrl = S.errorBot ? `/api/errors?bot=${encodeURIComponent(S.errorBot)}` : '/api/errors';
      const reqs = [api('/api/overview'), api('/api/bots'), api('/api/servers'), api(errUrl), api('/api/audit')];
      if (S.me.isOwner) reqs.push(api('/api/blacklist'));
      const [overview, botsData, serversData, errorsData, auditData, blData] = await Promise.all(reqs);
      S.overview = overview;
      S.bots = botsData.bots || [];
      S.servers = serversData;
      S.errors = errorsData;
      S.audit = auditData;
      if (S.me.isOwner) S.blacklist = blData || { items: [] };
      renderContent();
    } catch (e) {
      if (S.me) toast(e.message, 'error');
    }
  }

  async function handleBotAction(act, id, extra) {
    if (!Number.isFinite(Number(id))) return;
    if (act === 'detail') {
      await openDetail(id);
      return;
    }
    if (S.busy[id]) return;
    S.busy[id] = true;
    try {
      const body = act === 'extend' ? { days: Number(extra && extra.days) } : {};
      const res = await api(`/api/bots/${id}/${act}`, { method: 'POST', body });
      toast(res.message || 'C’est fait.', 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      S.busy[id] = false;
      await loadAll();
      if (S.detail && Number(S.detail.id) === Number(id)) await openDetail(id);
    }
  }

  function askBulk(action) {
    const meta = BULK_META[action];
    if (!meta) return;
    S.confirm = {
      kind: 'bulk',
      action,
      title: meta[0],
      text: `${meta[1]} ${S.me && S.me.isOwner ? 'Cela concerne tous les bots du manager.' : 'Cela concerne tes bots.'}`,
      label: meta[2],
      danger: meta[3],
    };
    renderModal();
  }

  async function runConfirm() {
    const c = S.confirm;
    if (!c) return;
    S.confirm = null;
    renderModal();
    try {
      if (c.kind === 'bulk') {
        if (S.bulkBusy) return;
        S.bulkBusy = true;
        toast('Action groupée en cours…', 'info');
        try {
          const res = await api('/api/bulk', { method: 'POST', body: { action: c.action } });
          toast(res.message || 'Action groupée terminée.', res.failed ? 'error' : 'success');
        } finally {
          S.bulkBusy = false;
        }
        await loadAll();
      } else if (c.kind === 'delete') {
        const res = await api(`/api/bots/${c.id}/delete`, { method: 'POST', body: { confirm: 'SUPPRIMER' } });
        toast(res.message || 'Bot supprimé.', 'success');
        closeModal();
        await loadAll();
      } else if (c.kind === 'clear-errors') {
        const res = await api('/api/errors/clear', { method: 'POST', body: {} });
        toast(res.message || 'Journal vidé.', 'success');
        await loadAll();
      } else if (c.kind === 'unbl') {
        const res = await api('/api/blacklist/remove', { method: 'POST', body: { userId: c.id } });
        toast(res.message || 'Retiré de la blacklist.', 'success');
        await loadAll();
      } else if (c.kind === 'maintenance-off') {
        const res = await api('/api/maintenance', { method: 'POST', body: { enabled: false } });
        toast(res.message || 'Maintenance désactivée.', 'success');
        await loadAll();
      }
    } catch (e) {
      S.bulkBusy = false;
      toast(e.message, 'error');
      await loadAll();
    }
  }

  async function handleSubmit(form) {
    const kind = form.dataset.form;
    const id = Number(form.dataset.id);
    try {
      if (kind === 'maintenance') {
        const message = String(form.querySelector('[name=message]')?.value || '').trim();
        const res = await api('/api/maintenance', { method: 'POST', body: { enabled: true, message } });
        toast(res.message || 'Maintenance activée.', 'success');
        await loadAll();
        return;
      }
      if (kind === 'blacklist') {
        const userId = String(form.querySelector('[name=userId]')?.value || '').trim();
        const reason = String(form.querySelector('[name=reason]')?.value || '').trim();
        if (!userId) return toast("Renseigne l'ID Discord de l'utilisateur.", 'error');
        const res = await api('/api/blacklist', { method: 'POST', body: { userId, reason } });
        toast(res.message || 'Utilisateur blacklisté.', 'success');
        form.reset();
        await loadAll();
        return;
      }
      if (!Number.isFinite(id)) return;
      if (kind === 'token') {
        const token = String(form.querySelector('[name=token]')?.value || '').trim();
        if (!token) return toast('Colle le token du bot.', 'error');
        const res = await api(`/api/bots/${id}/token`, { method: 'POST', body: { token } });
        toast(res.message || 'Token enregistré.', 'success');
        S.modal = null;
        await loadAll();
        await openDetail(id);
      } else if (kind === 'status') {
        const body = {
          text: String(form.querySelector('[name=text]')?.value || ''),
          type: String(form.querySelector('[name=type]')?.value || 'Playing'),
          presence: String(form.querySelector('[name=presence]')?.value || 'online'),
        };
        const res = await api(`/api/bots/${id}/status`, { method: 'POST', body });
        toast(res.message || 'Statut mis à jour.', 'success');
        await loadAll();
        await openDetail(id);
      } else if (kind === 'rename') {
        const name = String(form.querySelector('[name=name]')?.value || '').trim();
        if (!name) return toast('Renseigne un nom.', 'error');
        const res = await api(`/api/bots/${id}/rename`, { method: 'POST', body: { name } });
        toast(res.message || 'Bot renommé.', 'success');
        await loadAll();
        await openDetail(id);
      } else if (kind === 'extend') {
        const days = Number(form.querySelector('[name=days]')?.value);
        if (!Number.isFinite(days)) return toast('Nombre de jours invalide.', 'error');
        const res = await api(`/api/bots/${id}/extend`, { method: 'POST', body: { days } });
        toast(res.message || 'Abonnement prolongé.', 'success');
        await loadAll();
        await openDetail(id);
      } else if (kind === 'suspend') {
        const reason = String(form.querySelector('[name=reason]')?.value || '').trim();
        const res = await api(`/api/bots/${id}/suspend`, { method: 'POST', body: { reason } });
        toast(res.message || 'Bot suspendu.', 'success');
        await loadAll();
        await openDetail(id);
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---------------------------------- événements ----------------------------------

  document.addEventListener('click', async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    const viewBtn = target.closest('[data-view]');
    if (viewBtn) {
      goView(viewBtn.dataset.view);
      return;
    }

    const actBtn = target.closest('[data-act]');
    if (actBtn) {
      await handleBotAction(actBtn.dataset.act, Number(actBtn.dataset.id), { days: actBtn.dataset.days });
      return;
    }

    const actionBtn = target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      if (action === 'close-modal') {
        if (target !== actionBtn) return;
        closeModal();
      } else if (action === 'back-detail') {
        S.modal = null;
        renderModal();
      } else if (action === 'open-token') {
        S.modal = 'token';
        renderModal();
      } else if (action === 'logout') {
        window.location.href = '/auth/logout';
      } else if (action === 'refresh') {
        await loadAll();
        toast('Données actualisées.', 'info');
      } else if (action === 'renew') {
        toast('Pour renouveler un bot : utilise /renewbot sur Discord, ou demande à un owner.', 'info');
      } else if (action === 'ask-delete') {
        if (!S.detail) return;
        S.confirm = {
          kind: 'delete',
          id: S.detail.id,
          title: 'Supprimer le bot',
          text: `Le bot « ${S.detail.name || S.detail.product} » n°${S.detail.id} sera arrêté, son abonnement et son dossier seront supprimés définitivement.`,
          label: 'Supprimer définitivement',
          danger: true,
        };
        renderModal();
      } else if (action === 'clear-errors') {
        S.confirm = { kind: 'clear-errors', title: 'Vider le journal', text: 'Toutes les erreurs enregistrées seront effacées.', label: 'Vider le journal', danger: true };
        renderModal();
      } else if (action === 'maintenance-off') {
        S.confirm = { kind: 'maintenance-off', title: 'Désactiver la maintenance', text: 'Les achats et renouvellements seront de nouveau disponibles.', label: 'Désactiver', danger: false };
        renderModal();
      } else if (action === 'unbl') {
        const userId = actionBtn.dataset.id;
        S.confirm = { kind: 'unbl', id: userId, title: 'Retirer de la blacklist', text: `L'utilisateur ${userId} sera retiré de la blacklist et débanni de tous les serveurs.`, label: 'Retirer', danger: false };
        renderModal();
      } else if (action === 'confirm-ok') {
        await runConfirm();
      }
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target instanceof Element ? e.target.closest('form[data-form]') : null;
    if (!form) return;
    e.preventDefault();
    await handleSubmit(form);
  });

  document.addEventListener('input', (e) => {
    const target = e.target;
    if (target && target.id === 'search') {
      S.search = target.value;
      renderContent();
    }
  });

  document.addEventListener('change', async (e) => {
    const target = e.target;
    if (!target || !target.dataset) return;
    const ds = target.dataset;
    if (ds.errorbot !== undefined) {
      S.errorBot = target.value;
      loadAll();
    } else if (ds.viewSelect !== undefined) {
      goView(target.value);
    } else if (ds.botFilter !== undefined) {
      S.filter = target.value;
      renderContent();
    } else if (ds.bulkSelect !== undefined) {
      const action = target.value;
      target.value = '';
      if (action) askBulk(action);
    } else if (ds.botAction !== undefined) {
      const action = target.value;
      target.value = '';
      if (action) await handleBotAction(action, Number(ds.id));
    } else if (ds.detailAction !== undefined) {
      const action = target.value;
      target.value = '';
      if (!action) return;
      if (action === 'token') {
        S.modal = 'token';
        renderModal();
      } else if (action === 'renew') {
        toast('Pour renouveler un bot : utilise /renewbot sur Discord, ou demande à un owner.', 'info');
      } else {
        await handleBotAction(action, Number(ds.id));
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // ---------------------------------- démarrage ----------------------------------

  async function boot() {
    try {
      const st = await api('/api/state');
      S.brand = st.brand || 'Glow Bots';
      S.configured = Boolean(st.configured);
      S.me = st.user || null;
      if (!S.me) {
        render();
        return;
      }
      S.view = 'overview';
      S.errorBot = '';
      S.confirm = null;
      S.detail = null;
      S.modal = null;
      render();
      await loadAll();
    } catch (e) {
      app.innerHTML = `<div class="boot"><p>Impossible de charger le panneau : ${esc(e.message)}</p><button class="btn" onclick="location.reload()">Réessayer</button></div>`;
    }
  }

  // Le panneau garde la session active et se rafraîchit tout seul.
  setInterval(() => {
    if (S.me && !document.hidden && !S.detail && !S.confirm) loadAll();
  }, 20000);

  boot();
})();
