(function () {
  'use strict';

  // Contrat des donnees (voir utils/webpanel.js) :
  // - /api/overview : expiring = les 8 premiers bots qui expirent, expiringTotal = le nombre total.
  // - /api/errors   : total = nombre d'erreurs filtrees, errors = les 80 premieres.
  // - /api/servers  : servers[].bots = un nombre (owner) ou une liste de bots (client).
  const app = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  // Infobulle du graphique des statistiques (survol ou focus clavier d'un jour).
  const showStatTip = e => {
    const day = e.target.closest && e.target.closest('.st-day');
    const wrap = day && day.closest('.st-wrap');
    const tip = wrap && wrap.querySelector('.st-tip');
    if (!tip) return;
    const box = day.querySelector('.st-hit').getBoundingClientRect();
    const host = wrap.getBoundingClientRect();
    tip.textContent = day.dataset.tip;
    tip.hidden = false;
    tip.style.left = `${Math.min(host.width - 70, Math.max(70, box.left - host.left + box.width / 2))}px`;
    tip.style.top = `${box.top - host.top + 8}px`;
  };
  const hideStatTip = e => {
    const wrap = e.target.closest && e.target.closest('.st-wrap');
    const tip = wrap && wrap.querySelector('.st-tip');
    if (tip && !(e.relatedTarget && wrap.contains(e.relatedTarget) && e.relatedTarget.closest('.st-day'))) tip.hidden = true;
  };
  modalRoot.addEventListener('mouseover', showStatTip);
  modalRoot.addEventListener('focusin', showStatTip);
  modalRoot.addEventListener('mouseout', hideStatTip);
  modalRoot.addEventListener('focusout', hideStatTip);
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
    gestion_config: ['Réglages serveur', 'muted'],
    bot_settings: ['Réglages du bot', 'muted'],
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
    blacklist: ico('<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>'),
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
    openFolds: {},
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

  function statePill(state) {
    const meta = STATE_META[state] || [state || 'Inconnu', 'muted'];
    return `<span class="pill ${meta[1]}"><i class="dot"></i>${esc(meta[0])}</span>`;
  }

  // Photo de profil du bot si on la connaît, sinon la première lettre du produit.
  function productBadge(product, avatar) {
    if (avatar && /^https:\/\/cdn\.discordapp\.com\//.test(avatar)) return `<div class="product-badge has-avatar" style="--pc:${esc(colorOf(product))}"><img src="${esc(avatar)}" alt="" loading="lazy" onerror="this.parentNode.classList.remove('has-avatar');this.parentNode.textContent='${esc(initialOf(product)).replace(/'/g, '')}'"></div>`;
    return `<div class="product-badge" style="--pc:${esc(colorOf(product))}">${esc(initialOf(product))}</div>`;
  }

  // Bloc repliable : une ligne visible, le contenu s'ouvre au clic.
  function foldHtml(key, title, body, open) {
    return `<details class="fold" data-fold="${esc(key)}"${open ? ' open' : ''}><summary><span class="fold-title">${title}</span><span class="fold-sign" aria-hidden="true"></span></summary><div class="fold-body">${body}</div></details>`;
  }

  function openFoldsInModal() {
    const map = {};
    document.querySelectorAll('.modal details.fold[data-fold]').forEach(d => { map[d.dataset.fold] = d.open; });
    return map;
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
    if (S.view === 'monitor') return 'Supervision';
    if (S.view === 'blacklist') return 'Blacklist';
    if (S.view === 'audit') return 'Historique';
    return 'Mon compte';
  }

  // ---------------------------------- connexion ----------------------------------

  const euros = (n) => `${Number(n).toLocaleString('fr-FR')} €`;

  function loginHtml() {
    const shop = S.shop || { prices: {}, durations: [], faq: [] };
    const okPrice = (v) => v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;
    const months = shop.durations.some((d) => d.months === S.months) ? S.months : ((shop.durations[0] && shop.durations[0].months) || 1);
    const login = S.configured
      ? '<a class="btn-discord" href="/auth/login">Se connecter avec Discord</a>'
      : '<button class="btn-discord" disabled>Connexion indisponible</button>';
    const products = Object.entries(shop.prices).filter(([, p]) => p && okPrice(p[months]))
      .map(([name, p]) => `<div class="card product"><h3>${esc(name)}</h3><div class="stat-value">${euros(p[months])}</div></div>`).join('');
    const durations = shop.durations.map((d) => `<button type="button" class="btn ${d.months === months ? 'primary' : ''}" data-months="${Number(d.months)}" aria-pressed="${d.months === months}">${esc(d.label)}</button>`).join('');
    const faq = shop.faq.map((f) => `<details class="card"><summary>${esc(f.q)}</summary><p>${esc(String(f.a).replace(/`/g, ''))}</p></details>`).join('');
    return `
      <div class="home">
        <header class="home-nav"><div class="brand-name">${esc(S.brand)}</div><a href="#tarifs">Tarifs</a><a href="#faq">Questions</a><a href="https://discord.gg/aHF89FbYR3" target="_blank" rel="noopener">Support</a></header>
        <section class="home-hero">
          <h1>Ton bot Discord, à toi, prêt à tourner</h1>
          <p>Choisis un bot ${esc(S.brand)}, puis gère-le depuis ton panneau : démarrage, statut et réglages.</p>
          <div class="home-login">${login}</div>
        </section>
        <section id="tarifs"><h2>Nos bots et leurs tarifs</h2>${products ? `<div class="home-durations">${durations}</div><div class="bot-grid">${products}</div>` : '<p class="hint">Les tarifs arrivent bientôt. Passe sur le Discord pour en savoir plus.</p>'}</section>
        <section id="faq"><h2>Questions fréquentes</h2><div class="list">${faq}</div></section>
      </div>`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-months]');
    if (!b || S.me) return;
    S.months = Number(b.dataset.months);
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  });

  // ---------------------------------- contenu ----------------------------------

  function statCard(value, label, cls) {
    return `<div class="stat-card ${cls || ''}"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div></div>`;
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
    const stats = (owner
      ? [statCard(fmtCount(b.total), 'Bots'), statCard(fmtCount(b.online), 'En ligne', 'ok'), statCard(fmtCount(o.clients), 'Clients'), statCard(fmtCount(expiringTotal), 'Expirent bientôt', expiringTotal ? 'warn' : 'muted')]
      : [statCard(fmtCount(b.total), 'Bots'), statCard(fmtCount(b.online), 'En ligne', 'ok'), statCard(fmtCount(notOnline), 'Pas en ligne', 'muted'), statCard(fmtCount(expiringTotal), 'Expirent bientôt', expiringTotal ? 'warn' : 'muted')]
    ).join('');

    let maintBlock = '';
    if (owner) {
      const mt = o.maintenance || {};
      const body = mt.enabled
        ? `<p class="hint">Les clients ne peuvent plus acheter ni renouveler. Message montré : « ${esc(mt.message)} »${mt.since ? ` · depuis ${esc(fmtAgo(mt.since))}` : ''}</p>
           <button class="btn small danger" data-action="maintenance-off">Arrêter la maintenance</button>`
        : `<form data-form="maintenance" class="inline-form">
             <input name="message" maxlength="300" placeholder="Message montré aux clients (facultatif)" aria-label="Message montré aux clients">
             <button class="btn small danger" type="submit">Activer</button>
           </form>`;
      maintBlock = foldHtml('maintenance', `Maintenance de la boutique <span class="pill ${mt.enabled ? 'warn' : 'ok'}"><i class="dot"></i>${mt.enabled ? 'Activée' : 'Désactivée'}</span>`, body, mt.enabled);
    }

    const expiringHtml = expiring.length
      ? `<div class="card">
          <h3 class="card-title">Expirent bientôt <span class="muted small">(${expiringTotal > expiring.length ? `${expiring.length} sur ${expiringTotal}` : expiringTotal})</span></h3>
          <div class="list">${expiring.map(e => {
            const left = fmtRemaining(e.remainingMs);
            return `<div class="list-row">
              ${productBadge(e.product, e.avatar)}
              <div class="list-main"><div class="list-name">${esc(e.name || e.product)} <span class="muted small">· n°${esc(e.id)}</span></div><div class="list-sub">${esc(e.product)} · expire le ${esc(fmtDate(e.expiresAt))}</div></div>
              <div class="list-side"><b>${esc(left)}</b>restant</div>
              <button class="btn ghost small" data-act="detail" data-id="${esc(e.id)}">Gérer</button>
            </div>`;
          }).join('')}</div>
        </div>`
      : '';

    return `
      <div class="hero-card">
        <div><h2>Bonjour, ${esc(name)}</h2></div>
        <div class="hero-actions">
          <button class="btn primary" data-view="bots">Voir ${owner ? 'tous les bots' : 'mes bots'}</button>
        </div>
      </div>
      <div class="stats-grid">${stats}</div>
      ${expiringHtml}
      ${maintBlock ? `<div class="fold-stack">${maintBlock}</div>` : ''}`;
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
          ${productBadge(b.product, b.avatar)}
          <div class="bot-title">
            <h3>${esc(b.name || b.product)}</h3>
            <div class="sub">${esc(b.product)} · n°${esc(b.id)}${b.tag ? ` · ${esc(b.tag)}` : ''}</div>
          </div>
          ${statePill(b.state)}
        </div>
        ${ownerLine}
        <div class="bot-facts">
          <span>Temps restant : <b>${esc(exp)}</b></span>
          <span>Serveurs : <b>${b.state === 'online' && b.guilds != null ? fmtNum(b.guilds) : '—'}</b></span>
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
      </select>`;
    return `
      <div class="toolbar"><div class="filters">${filterSel}</div><div class="toolbar-right">${bulk}</div></div>
      ${cards}`;
  }

  function serversHtml() {
    const d = S.servers;
    if (!d) return `<div class="empty">Chargement des serveurs...</div>`;
    const q = S.search.trim().toLowerCase();
    let list = (d.servers || []).slice();
    if (q) list = list.filter(s => String(s.name || '').toLowerCase().includes(q) || (Array.isArray(s.bots) && s.bots.some(b => typeof b === 'object' && String(b.name || '').toLowerCase().includes(q))));
    const allServers = d.servers || [];
    const rows = list.length
      ? `<div class="list">${list.map(s => {
          const botsLabel = Array.isArray(s.bots)
            ? s.bots.map(b => typeof b === 'object' ? (b.name || b.product || `Bot n°${b.id}`) : s.bots.length).join(', ')
            : `${s.bots || 0} bot(s)`;
          const srvIco = s.icon ? `<div class="srv-ico"><img src="${esc(s.icon)}" alt=""></div>` : `<div class="srv-ico">${esc(initialOf(s.name))}</div>`;
          const link = s.vanity ? ` · <a href="https://discord.gg/${esc(s.vanity)}" target="_blank" rel="noopener">discord.gg/${esc(s.vanity)}</a>` : '';
          return `<div class="list-row">
            ${srvIco}
            <div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">${esc(botsLabel)}${link}</div></div>
            <div class="list-side"><b>${fmtCount(s.members)}</b>membres</div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty"><b>Aucun serveur trouvé</b>${S.search ? 'Essaie une autre recherche.' : 'Les serveurs apparaissent quand les bots sont en ligne.'}</div>`;
    return `<div class="card">
      <h3 class="card-title">Serveurs <span class="muted small">(${list.length === allServers.length ? allServers.length : `${list.length} sur ${allServers.length}`})</span></h3>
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
    const match = e => !q || [e.username, e.id, e.reason, e.by, e.source].filter(Boolean).join(' ').toLowerCase().includes(q);
    // Blacklist globale + blacklists des bots Blacklist, dans une seule liste.
    const globalAll = (d.items || []).map(e => ({ ...e, source: 'Blacklist globale', canRemove: true }));
    const botAll = [];
    for (const list of d.botLists || []) {
      for (const e of list.items || []) botAll.push({ ...e, source: `Bot n°${list.subId} · ${list.name}`, canRemove: false });
    }
    const all = globalAll.concat(botAll);
    const items = all.filter(match);
    const rows = items.length
      ? `<div class="list">${items.map(e => `
          <div class="list-row">
            <div class="srv-ico">${ICONS.blacklist}</div>
            <div class="list-main">
              <div class="list-name">${esc(e.username || 'Nom inconnu')} <span class="muted small">· ${esc(e.id)}</span></div>
              <div class="list-sub">${esc(e.source)}${e.reason ? ` · Raison : ${esc(e.reason)}` : ''} · ${e.canRemove || e.at ? `ajouté ${esc(fmtAgo(e.at))}` : 'date inconnue'}${e.by ? ` · par ${esc(e.by)}` : ''}</div>
            </div>
            <div class="list-side">${e.canRemove ? `<button class="btn small" data-action="unbl" data-id="${esc(e.id)}">Retirer</button>` : ''}</div>
          </div>`).join('')}</div>`
      : `<div class="empty"><b>${all.length ? 'Aucun résultat' : 'Personne dans la blacklist'}</b>${all.length ? 'Essaie une autre recherche.' : 'Aucune personne bannie par la commande /bl, le formulaire ou un bot Blacklist.'}</div>`;
    return `
      <div class="card">
        <h3 class="card-title">Personnes blacklistées <span class="muted small">(${items.length}${q && items.length !== all.length ? ` sur ${all.length}` : ''})</span></h3>
        ${botAll.length ? '<p class="hint">Les lignes d\'un bot Blacklist se retirent avec <code>unblacklist</code> sur Discord.</p>' : ''}
        ${rows}
      </div>
      <div class="card">
        <h3 class="card-title">Blacklister une personne</h3>
        <p class="hint">Bannie de tous les serveurs de tous les bots, et bannie de nouveau si elle revient.</p>
        <form data-form="blacklist">
          <div class="form-row">
            <div class="field"><label>ID Discord de la personne</label><input name="userId" maxlength="21" inputmode="numeric" placeholder="Ex. 123456789012345678" required></div>
            <div class="field"><label>Raison (facultatif)</label><input name="reason" maxlength="300" placeholder="Ex. Spam, arnaque…"></div>
          </div>
          <div class="form-actions"><button class="btn danger small" type="submit">Blacklister partout</button></div>
        </form>
      </div>`;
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

  function viewSwitchBtn(small) {
    const me = S.me;
    if (!me || !me.realOwner) return '';
    const cls = small ? 'btn ghost small view-switch' : 'btn ghost view-switch';
    return me.clientMode
      ? `<button class="${cls} on" data-action="view-owner" title="Tu vois le panneau comme un client">Revenir en mode owner</button>`
      : `<button class="${cls}" data-action="view-client" title="Voir le panneau comme un client : seulement tes bots, sans les droits owner">Passer en mode client</button>`;
  }

  function roleLabel(me) {
    return me.isOwner ? 'Owner' : (me.clientMode ? 'Client (mode owner en pause)' : 'Client');
  }

  function accountHtml() {
    const me = S.me;
    return `
      <div class="card">
        <div class="profile-card">
          <img class="avatar" src="${esc(me.avatar)}" alt="">
          <div>
            <div class="profile-name">${esc(me.globalName || me.username)}</div>
            <div class="muted">@${esc(me.username)} · <span class="user-role ${me.isOwner ? 'owner' : ''}">${esc(roleLabel(me))}</span></div>
          </div>
          <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">${viewSwitchBtn(false)}<button class="btn ghost" data-action="logout">Se déconnecter</button></div>
        </div>
        <div class="kv" style="margin-top:16px">
          <div class="mini"><span>ID Discord</span><b>${esc(me.id)}</b></div>
          <div class="mini"><span>Rôle</span><b>${me.isOwner ? 'Owner : voit et gère tous les bots' : 'Client : voit et gère ses bots'}</b></div>
          <div class="mini"><span>Connexion</span><b>Via Discord</b></div>
        </div>
        <p class="hint" style="margin:12px 0 0">Pour renouveler un bot : <code>/renewbot</code> sur Discord${me.isOwner ? ' ou « Prolonger l’abonnement » dans « Gérer »' : ''}. Ne partage jamais le token d’un bot.</p>
      </div>`;
  }

  const duration = (ms) => `${Math.floor(ms / 86400000)} j ${Math.floor(ms / 3600000) % 24} h ${Math.floor(ms / 60000) % 60} min`;

  function monitorHtml() {
    const m = S.monitor;
    if (!m) return '<div class="card muted">Chargement…</div>';
    const p = m.process;
    const stats = p ? `<div class="stats-grid">${[['RAM (tous les bots)', `${p.ram} Mo`], ['CPU moyen', `${p.cpu} %`], ['En marche depuis', duration(p.uptime)]].map(([k, v]) => `<div class="stat-card"><div class="stat-label">${k}</div><div class="stat-value">${v}</div></div>`).join('')}</div>` : '';
    const rows = m.bots.map((b) => `<div class="list-row"><div class="list-main"><div class="list-name">${esc(b.name)} (n°${b.id})</div><div class="list-sub">${b.up ? `En ligne depuis ${duration(b.uptime)}, ping ${b.ping} ms` : 'Hors ligne'}</div></div><span class="pill ${b.up ? 'ok' : 'muted'}"><span class="dot"></span>${b.up ? 'En ligne' : 'Arrêté'}</span></div>`).join('');
    const term = m.lines ? `<div class="card"><h3 class="card-title">Console</h3><pre class="console">${m.lines.map((l) => `<span class="${l.level}">${new Date(l.at).toLocaleTimeString('fr-FR')} ${esc(l.text)}</span>`).join('\n') || 'Aucun message.'}</pre></div>` : '';
    return `${stats}<div class="list">${rows || '<div class="card muted">Aucun bot.</div>'}</div>${term}`;
  }

  async function loadMonitor() {
    if (S.view !== 'monitor' || !S.me || document.hidden) return;
    try {
      S.monitor = await api('/api/monitor');
      const el = document.getElementById('content');
      if (el && S.view === 'monitor') {
        el.innerHTML = monitorHtml();
        const pre = el.querySelector('.console');
        if (pre) pre.scrollTop = pre.scrollHeight;
      }
    } catch {}
  }
  setInterval(loadMonitor, 5000);

  function contentHtml() {
    if (S.view === 'overview') return overviewHtml();
    if (S.view === 'bots') return botsHtml();
    if (S.view === 'servers') return serversHtml();
    if (S.view === 'errors') return errorsHtml();
    if (S.view === 'blacklist') return blacklistHtml();
    if (S.view === 'audit') return auditHtml();
    if (S.view === 'monitor') return monitorHtml();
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
      ['monitor', 'Supervision'],
      ['audit', 'Historique'],
      ['account', 'Mon compte'],
    ];
    const navIcons = {overview: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z',bots: 'M5 8h14v11H5zM12 8V4M9 13h.01M15 13h.01',servers: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',errors: 'M12 3l10 18H2zM12 10v5M12 18h.01',blacklist: 'M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12',monitor: 'M3 12h4l3-8 4 16 3-8h4', audit: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l4 2',account: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-8 15-8 16 0'};
    const navHtml = views.map(([id, label]) => `<button type="button" class="nav-item" data-view="${id}" ${S.view === id ? 'aria-current="page"' : ''}><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${navIcons[id]}"/></svg>${label}</button>`).join('');
    return `
      <div class="layout">
        <aside class="sidebar">
          <div class="brand-row">
            <div class="brand-logo">${esc(initialOf(S.brand))}</div>
            <div><div class="brand-name">${esc(S.brand)}</div><div class="brand-sub">Panneau de gestion</div></div>
          </div>
          <nav class="nav" aria-label="Pages">${navHtml}</nav>
          <div class="side-foot">
            <div class="user-card">
              <img class="avatar" src="${esc(me.avatar)}" alt="">
              <div class="user-meta"><div class="user-name">${esc(me.globalName || me.username)}</div><div class="user-role ${me.isOwner ? 'owner' : ''}">${me.isOwner ? 'Owner' : (me.clientMode ? 'Mode client' : 'Client')}</div></div>
            </div>
            ${themeSwitchHtml()}
            ${viewSwitchBtn(true)}
            <button class="btn ghost small" data-action="logout">Se déconnecter</button>
          </div>
        </aside>
        <main class="main">
          <header class="topbar">
            <h1>${esc(viewTitle())}</h1>
            <div class="topbar-tools">
              <div class="search"><span>${ICONS.search}</span><input id="search" type="search" placeholder="Rechercher…" aria-label="Rechercher" value="${esc(S.search)}" autocomplete="off"></div>
              <button class="btn ghost" data-action="refresh">${ICONS.refresh}Actualiser</button>
            </div>
          </header>
          ${me.clientMode ? `<div class="view-banner"><span><b>Mode client</b> : tu vois seulement tes bots, avec les droits d’un client.</span><button class="btn small" data-action="view-owner">Revenir en mode owner</button></div>` : ''}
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
      ? d.servers.map(s => `<div class="list-row"><div class="srv-ico">${s.icon ? `<img src="${esc(s.icon)}" alt="">` : esc(initialOf(s.name))}</div><div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">#${esc(s.id)}</div></div><div class="list-side"><b>${fmtCount(s.members)}</b>membres</div>${d.stats ? `<button class="btn small ghost" type="button" data-action="stats-open" data-gid="${esc(s.id)}">Stats</button>` : ''}${d.configurable ? `<button class="btn small" type="button" data-action="gv4-open" data-gid="${esc(s.id)}">Réglages</button>` : ''}${d.guildSettings ? `<button class="btn small${d.configurable ? ' ghost' : ''}" type="button" data-action="bs-open" data-gid="${esc(s.id)}">${d.configurable ? 'Sanctions auto' : 'Réglages'}</button>` : ''}</div>`).join('')
      : `<div class="empty"><b>Aucun serveur</b>${d.online ? "Ce bot n'est dans aucun serveur." : 'Le bot doit être en ligne pour afficher ses serveurs.'}</div>`;
    const errors = (d.errors || []).length
      ? d.errors.slice(0, 8).map(e => `<div class="err-row"><div class="err-head"><span class="pill danger">${esc(e.source || 'erreur')}</span><span>${esc(fmtAgo(e.at))}</span></div><div class="err-msg">${esc(e.message)}</div></div>`).join('')
      : `<div class="empty">Aucune erreur récente pour ce bot.</div>`;
    const isOwner = Boolean(S.me && S.me.isOwner);
    const isOpen = key => Boolean(S.openFolds && S.openFolds[key]);
    const ownerTools = isOwner ? foldHtml('owner', 'Options owner', `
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
            </div>`, isOpen('owner')) : '';
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div class="bot-head">
              ${productBadge(d.product, d.avatar)}
              <div class="bot-title">
                <h3>${esc(d.name || d.product)} ${statePill(d.state)}</h3>
                <div class="sub">${esc(d.product)} · bot n°${esc(d.id)}${d.tag ? ` · ${esc(d.tag)}` : ''}</div>
              </div>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="Fermer">${ICONS.close}</button>
          </div>
          <div class="modal-actions">
            <select class="filter-select detail-action-select" data-detail-action data-id="${esc(d.id)}" aria-label="Choisir une action">
              <option value="">Choisir une action…</option>
              ${online
                ? `<option value="stop">Arrêter</option>`
                : `<option value="start" ${blocked ? 'disabled' : ''}>Démarrer</option>`}
              <option value="restart" ${blocked ? 'disabled' : ''}>Redémarrer</option>
              <option value="token">Changer le token</option>
              ${isOwner ? '' : '<option value="renew">Comment renouveler ?</option>'}
            </select>
            ${d.invite ? `<a class="btn primary small" href="${esc(d.invite)}" target="_blank" rel="noopener">Inviter le bot</a>` : ''}
          </div>
          <div class="mini-grid">
            <div class="mini"><span>Propriétaire</span><b>${esc(d.owner ? (d.owner.globalName || d.owner.username || d.owner.id) : '—')}</b></div>
            <div class="mini"><span>Expire le</span><b>${d.expired ? 'Expiré' : esc(fmtDate(d.expiresAt))}${!d.expired && d.remainingMs != null ? ` (${esc(fmtRemaining(d.remainingMs))})` : ''}</b></div>
            <div class="mini"><span>Serveurs</span><b>${d.online && d.guilds != null ? fmtNum(d.guilds) : '—'}</b></div>
            <div class="mini"><span>Token</span><b>${d.hasToken ? 'Enregistré' : 'Manquant'}</b></div>
          </div>
          ${d.suspended ? `<div class="setup-box"><b>Bot suspendu.</b> ${esc(d.suspendedReason || 'Contacte le support.')}</div>` : ''}
          ${d.botSettings || d.configurable || d.guildSettings ? `<div class="settings-bar">
            <div><b>Réglages</b><div class="muted small">${d.configurable || d.guildSettings ? 'Ouvre « Serveurs » puis « Réglages » à côté d’un serveur pour ses réglages à lui.' : 'Ce bot se règle pour tous ses serveurs à la fois.'}</div></div>
            ${d.botSettings ? `<button class="btn small primary" type="button" data-action="bs-open">Configuration du bot</button>` : ''}
          </div>` : ''}
          <div class="fold-stack">
            ${ownerTools}
            ${foldHtml('rename', 'Renommer le bot', `<form data-form="rename" data-id="${esc(d.id)}" class="inline-form">
              <input name="name" maxlength="40" value="${esc(d.name || '')}" placeholder="${esc(d.product)}" aria-label="Nouveau nom du bot" required>
              <button class="btn small" type="submit">Renommer</button>
            </form>`, isOpen('rename'))}
            ${foldHtml('status', 'Statut affiché dans Discord', `<form data-form="status" data-id="${esc(d.id)}">
              <div class="form-row">
                <div class="field"><label>Texte du statut</label><input name="text" maxlength="128" value="${esc(st.text || '')}" placeholder="Ex. /help · Glow Bots"></div>
                <div class="field"><label>Type de statut</label><select name="type">${typeOpts}</select></div>
              </div>
              <div class="field"><label>Disponibilité</label><select name="presence">${presOpts}</select></div>
              <div class="form-actions"><button class="btn primary small" type="submit">Enregistrer le statut</button></div>
            </form>`, isOpen('status'))}
            ${foldHtml('servers', `Serveurs <span class="muted small">(${(d.servers || []).length})</span>`, `<div class="list">${servers}</div>`, isOpen('servers'))}
            ${foldHtml('errors', `Dernières erreurs <span class="muted small">(${(d.errors || []).length})</span>`, `<div class="list">${errors}</div>`, isOpen('errors'))}
          </div>
          ${d.code ? `<div class="code-box">Code de récupération : <code>${esc(d.code)}</code> — utile si ton compte Discord est banni (commande <code>/recupbot</code>).</div>` : ''}
        </div>
      </div>`;
  }

  // ------------------------- réglages Gestion V4 d'un serveur -------------------------

  function gv4Options(list, selected, extra) {
    return (extra || []).concat(list.map(c => [c.id, c.name])).map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
  }

  function gv4Check(name, label, on) {
    return `<label class="gv4-check"><input type="checkbox" name="${esc(name)}" ${on ? 'checked' : ''}> <span>${esc(label)}</span></label>`;
  }

  function gv4Multi(name, list, selected, prefix) {
    const set = new Set((selected || []).map(String));
    return `<select name="${esc(name)}" multiple size="6" class="gv4-multi">${list.map(c => `<option value="${esc(c.id)}" ${set.has(String(c.id)) ? 'selected' : ''}>${esc(prefix(c) + c.name)}</option>`).join('')}</select>`;
  }

  function gv4RewardRow(r, roles) {
    const opts = roles.filter(x => x.usable || x.id === r.roleId).map(x => `<option value="${esc(x.id)}" ${x.id === r.roleId ? 'selected' : ''}>@${esc(x.name)}</option>`).join('');
    return `<div class="gv4-reward"><input type="number" min="1" max="500" data-rw="level" value="${esc(r.level || '')}" placeholder="Niveau"><select data-rw="role"><option value="">Choisir un rôle…</option>${opts}</select><button class="btn small ghost" type="button" data-action="gv4-rw-del">Retirer</button></div>`;
  }

  function gv4ModalHtml() {
    const c = S.gv4;
    const d = S.detail;
    if (!c) return '';
    const l = c.levels;
    const chName = ch => (ch.type === 4 ? 'Catégorie · ' : ch.type === 2 || ch.type === 13 ? 'Vocal · ' : '#');
    const textCh = c.channels;
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3 style="margin:0;font-size:18px">Réglages de ${esc(c.guild.name)}</h3>
              <div class="muted small">${esc(d.name || d.product)} · ces réglages ne valent que pour ce serveur</div>
            </div>
            <button class="icon-btn" type="button" data-action="back-detail" aria-label="Retour">${ICONS.close}</button>
          </div>
          <form data-form="gv4" data-id="${esc(d.id)}" data-gid="${esc(c.guild.id)}">
            <div class="fold-stack">
              ${foldHtml('gv4-general', 'Général', `
                <div class="form-row">
                  <div class="field"><label>Préfixe</label><input name="prefix" maxlength="5" value="${esc(c.prefix)}" placeholder="${esc(c.defaultPrefix)}"></div>
                  <div class="field"><label>Salon des logs</label><select name="logsChannel">${gv4Options(textCh, c.logsChannel, [['', 'Aucun']])}</select></div>
                </div>`, isGv4Open('gv4-general', true))}
              ${foldHtml('gv4-levels', 'Niveaux', `
                ${gv4Check('lv_enabled', 'Activer le système de niveaux', l.enabled)}
                <div class="form-row">
                  <div class="field"><label>XP minimum par message</label><input type="number" name="lv_xpMin" min="1" max="500" value="${esc(l.xpMin)}"></div>
                  <div class="field"><label>XP maximum par message</label><input type="number" name="lv_xpMax" min="1" max="1000" value="${esc(l.xpMax)}"></div>
                  <div class="field"><label>Délai entre deux gains (s)</label><input type="number" name="lv_cooldown" min="0" max="3600" value="${esc(l.cooldown)}"></div>
                </div>
                <div class="field"><label>Annonce des passages de niveau</label><select name="lv_channelId">${gv4Options(textCh, l.channelId ?? '', [['', 'Dans le salon du message'], ['off', 'Ne pas annoncer']])}</select></div>
                <div class="field"><label>Message d'annonce</label><input name="lv_message" maxlength="500" value="${esc(l.message)}"><div class="muted small">Variables : {user}, {username}, {level}, {server}</div></div>
                ${gv4Check('lv_stack', 'Garder tous les rôles de niveau (sinon seulement le plus haut)', l.stack)}
                <div class="field"><label>Rôles gagnés par niveau</label>
                  <div class="gv4-rewards">${l.rewards.map(r => gv4RewardRow(r, c.roles)).join('')}</div>
                  <button class="btn small" type="button" data-action="gv4-rw-add">Ajouter une récompense</button>
                </div>
                <div class="form-row">
                  <div class="field"><label>Salons sans XP</label>${gv4Multi('lv_noXpChannels', c.noXpChannelChoices, l.noXpChannels, chName)}</div>
                  <div class="field"><label>Rôles sans XP</label>${gv4Multi('lv_noXpRoles', c.roles, l.noXpRoles, () => '@')}</div>
                </div>
                <div class="muted small">Ctrl + clic pour en choisir plusieurs.</div>`, isGv4Open('gv4-levels', true))}
              ${foldHtml('gv4-automod', 'Automod', c.automod.map(a => gv4Check(`am_${a.key}`, a.label, a.on)).join(''), isGv4Open('gv4-automod'))}
              ${foldHtml('gv4-protect', 'Protections antiraid', `
                <div class="gv4-grid">${c.protections.map(a => gv4Check(`pr_${a.key}`, a.label, a.on)).join('')}</div>
                <div class="field"><label>Punition</label><select name="punition">${c.punitions.map(p => `<option value="${esc(p)}" ${p === c.punition ? 'selected' : ''}>${esc({ derank: 'Retirer les rôles', kick: 'Expulser', ban: 'Bannir' }[p] || p)}</option>`).join('')}</select></div>`, isGv4Open('gv4-protect'))}
            </div>
            <div class="form-actions">
              <button class="btn ghost small" type="button" data-action="back-detail">Retour</button>
              <button class="btn primary small" type="submit">Enregistrer</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  // ---- réglages génériques (tous les bots) : le serveur envoie un schéma de champs ----
  function bsFieldHtml(f, c) {
    const name = `f_${f.key}`;
    const ro = f.readOnly ? 'disabled' : '';
    const hint = f.readOnly ? 'Réservé aux owners.' : (f.hint || '');
    const wrap = (inner, full) => `<div class="field${full ? ' full' : ''}"><label>${esc(f.label)}</label>${inner}${hint ? `<div class="muted small">${esc(hint)}</div>` : ''}</div>`;
    if (f.type === 'bool') return `<div class="bs-check">${gv4Check(name, f.label, f.value).replace('<input', `<input ${ro}`)}</div>`;
    if (f.type === 'select') return wrap(`<select name="${esc(name)}" ${ro}>${f.options.map(o => `<option value="${esc(o.value)}" ${o.value === f.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`);
    if (f.type === 'channel') {
      const list = (c.channels && c.channels[f.source === 'voice' ? 'voice' : 'text']) || [];
      const pre = f.source === 'voice' ? '🔊 ' : '#';
      return wrap(`<select name="${esc(name)}" ${ro}>${gv4Options(list.map(x => ({ id: x.id, name: pre + x.name })), f.value || '', [['', 'Aucun']])}</select>`);
    }
    if (f.type === 'role') {
      const list = c.roles || [];
      return wrap(`<select name="${esc(name)}" ${ro}>${gv4Options(list.map(x => ({ id: x.id, name: '@' + x.name })), f.value || '', [['', 'Aucun']])}</select>`);
    }
    if (f.type === 'roles') return wrap(`${gv4Multi(name, (c.roles || []).filter(r => r.usable || (f.value || []).includes(r.id)), f.value, () => '@')}<div class="muted small">Ctrl + clic pour en choisir plusieurs.</div>`, true);
    if (f.type === 'textarea') return wrap(`<textarea name="${esc(name)}" rows="3" maxlength="${esc(f.maxLength || 2000)}" placeholder="${esc(f.placeholder || '')}" ${ro}>${esc(f.value || '')}</textarea>`, true);
    if (f.type === 'number') return wrap(`<input type="number" name="${esc(name)}" ${f.min != null ? `min="${esc(f.min)}"` : ''} ${f.max != null ? `max="${esc(f.max)}"` : ''} value="${esc(f.value ?? '')}" ${ro}>`);
    if (f.type === 'secret') return wrap(`<input type="password" name="${esc(name)}" autocomplete="new-password" placeholder="${f.isSet ? '•••••••• (déjà rempli)' : 'Non rempli'}" ${ro}>`);
    return wrap(`<input name="${esc(name)}" maxlength="${esc(f.maxLength || 300)}" value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${ro}>`);
  }

  function bsModalHtml() {
    const c = S.bs;
    const d = S.detail;
    if (!c) return '';
    const many = c.sections.length > 1;
    const body = c.sections.map((sec, i) => {
      // Les champs qui partagent un « row » (ex. un palier) s'affichent sur une même ligne.
      const parts = [];
      for (const f of sec.fields) {
        const prev = parts[parts.length - 1];
        if (f.row && prev && prev.row === f.row) prev.fields.push(f);
        else parts.push({ row: f.row || null, fields: [f] });
      }
      const grid = parts.map(p => (p.row
        ? `<div class="bs-row"><div class="bs-row-label">${esc(p.row)}</div><div class="bs-row-fields">${p.fields.map(f => bsFieldHtml(f, c)).join('')}</div></div>`
        : p.fields.map(f => bsFieldHtml(f, c)).join(''))).join('');
      const inner = `${sec.desc ? `<p class="muted small" style="margin:0 0 10px">${esc(sec.desc)}</p>` : ''}<div class="bs-grid">${grid}</div>`;
      return many ? foldHtml(`bs-${sec.id}`, esc(sec.title), inner, isGv4Open(`bs-${sec.id}`, i === 0)) : inner;
    }).join('');
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3 style="margin:0;font-size:18px">${esc(c.scope === 'guild' ? `Réglages de ${c.guild.name}` : 'Configuration du bot')}</h3>
              <div class="muted small">${esc(d.name || d.product)} · ${c.scope === 'guild' ? 'ces réglages ne valent que pour ce serveur' : 'valable sur tous ses serveurs'}</div>
            </div>
            <button class="icon-btn" type="button" data-action="back-detail" aria-label="Retour">${ICONS.close}</button>
          </div>
          <form data-form="bs" data-id="${esc(d.id)}" data-gid="${esc(c.scope === 'guild' ? c.guild.id : '')}">
            ${many ? `<div class="fold-stack">${body}</div>` : body}
            <div class="form-actions">
              <button class="btn ghost small" type="button" data-action="back-detail">Retour</button>
              <button class="btn primary small" type="submit">Enregistrer</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  // ---------- Statistiques d'un serveur ----------
  async function openStats(gid, days) {
    if (!S.detail) return;
    try {
      S.stats = await api(`/api/bots/${S.detail.id}/guilds/${gid}/stats?days=${days === 30 ? 30 : 7}`);
      S.modal = 'stats';
      renderModal();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function statsChartSvg(days) {
    // Barres groupées : arrivées (série 1) et départs (série 2), un groupe par jour.
    const W = 640, H = 220, padL = 34, padB = 26, padT = 10, padR = 6;
    const max = Math.max(1, ...days.map(d => Math.max(d.joins, d.leaves)));
    const step = Math.max(1, Math.ceil(max / 4));
    const top = step * 4;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const gw = plotW / days.length;
    const bw = Math.max(3, Math.min(18, (gw - 6) / 2 - 1));
    const y = v => padT + plotH - (v / top) * plotH;
    const dayLabel = iso => { const [, m, dd] = iso.split('-'); return `${Number(dd)}/${Number(m)}`; };
    const every = days.length > 10 ? Math.ceil(days.length / 8) : 1;
    const bar = (x, v, cls) => {
      if (!v) return '';
      const h = Math.max(2, plotH - (y(v) - padT));
      const yy = padT + plotH - h, r = Math.min(4, bw / 2, h);
      // Bout arrondi en haut, ancré à la ligne de base.
      return `<path class="${cls}" d="M${x},${padT + plotH} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${padT + plotH} Z"/>`;
    };
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const v = step * i, yy = y(v);
      grid += `<line class="st-grid" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/><text class="st-axis" x="${padL - 6}" y="${yy + 4}" text-anchor="end">${v}</text>`;
    }
    const groups = days.map((d, i) => {
      const x0 = padL + i * gw + (gw - (bw * 2 + 2)) / 2;
      const label = (i % every === 0 && days.length - 1 - i >= Math.ceil(every / 2)) || i === days.length - 1 ? `<text class="st-axis" x="${padL + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle">${dayLabel(d.date)}</text>` : '';
      return `<g class="st-day" tabindex="0" data-tip="${esc(`${dayLabel(d.date)} · ${d.joins} arrivée${d.joins > 1 ? 's' : ''} · ${d.leaves} départ${d.leaves > 1 ? 's' : ''}`)}">
        <rect class="st-hit" x="${padL + i * gw}" y="${padT}" width="${gw}" height="${plotH}"/>
        ${bar(x0, d.joins, 'st-b1')}${bar(x0 + bw + 2, d.leaves, 'st-b2')}${label}</g>`;
    }).join('');
    return `<svg class="st-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Arrivées et départs par jour">${grid}<line class="st-base" x1="${padL}" x2="${W - padR}" y1="${padT + plotH}" y2="${padT + plotH}"/>${groups}</svg>`;
  }

  function statsModalHtml() {
    const c = S.stats;
    const d = S.detail;
    if (!c) return '';
    const t = c.totals;
    const sanctions = t.bans + t.kicks + t.timeouts;
    const net = t.joins - t.leaves;
    const off = new Set(c.unavailable || []);
    const na = (...keys) => keys.every(k => off.has(k));
    const NA = 'Non suivi par ce bot';
    const tile = (label, value, sub) => `<div class="st-tile"><div class="st-label">${esc(label)}</div><div class="st-value">${esc(value)}</div>${sub ? `<div class="st-sub">${esc(sub)}</div>` : ''}</div>`;
    const empty = !c.since;
    const rows = c.days.slice().reverse().map(r => `<tr><td>${esc(r.date.split('-').reverse().join('/'))}</td><td>${off.has('joins') ? '—' : r.joins}</td><td>${off.has('leaves') ? '—' : r.leaves}</td><td>${off.has('messages') ? '—' : fmtCount(r.messages)}</td><td>${off.has('bans') ? '—' : r.bans}</td><td>${off.has('kicks') ? '—' : r.kicks}</td><td>${off.has('timeouts') ? '—' : r.timeouts}</td></tr>`).join('');
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="st-title">
          <div class="modal-head">
            <div>
              <h3 id="st-title" style="margin:0;font-size:18px">${esc(c.guild.name || 'Serveur')}</h3>
              <div class="muted small">${esc(d.name || d.product)} · ${c.guild.members != null ? `${fmtCount(c.guild.members)} membres · ` : ''}statistiques des ${c.period} derniers jours</div>
            </div>
            <button class="icon-btn" type="button" data-action="back-detail" aria-label="Retour">${ICONS.close}</button>
          </div>
          <div class="seg" role="tablist" aria-label="Période">
            <button type="button" role="tab" aria-selected="${c.period === 7}" class="${c.period === 7 ? 'on' : ''}" data-action="stats-period" data-days="7" data-gid="${esc(c.guild.id)}">7 jours</button>
            <button type="button" role="tab" aria-selected="${c.period === 30}" class="${c.period === 30 ? 'on' : ''}" data-action="stats-period" data-days="30" data-gid="${esc(c.guild.id)}">30 jours</button>
          </div>
          ${empty ? `<div class="empty small" style="margin-top:14px">Pas encore de chiffres pour ce serveur. Le bot compte à partir de maintenant : reviens demain.</div>` : `
          <div class="st-tiles">
            ${na('joins') ? tile('Arrivées', '—', NA) : tile('Arrivées', fmtCount(t.joins))}
            ${na('leaves') ? tile('Départs', '—', NA) : tile('Départs', fmtCount(t.leaves))}
            ${na('joins', 'leaves') ? '' : tile('Solde', (net > 0 ? '+' : '') + fmtCount(net), net >= 0 ? 'membres gagnés' : 'membres perdus')}
            ${na('messages') ? tile('Messages', '—', NA) : tile('Messages', fmtCount(t.messages))}
            ${na('bans', 'kicks', 'timeouts') ? tile('Sanctions', '—', NA) : tile('Sanctions', fmtCount(sanctions), [!off.has('bans') && `${t.bans} ban`, !off.has('kicks') && `${t.kicks} kick`, !off.has('timeouts') && `${t.timeouts} mute`].filter(Boolean).join(' · '))}
          </div>
          ${na('joins', 'leaves') ? `<div class="empty small">Ce bot ne reçoit pas les arrivées et départs de Discord (intent « Server Members » non demandé), donc pas de graphique.</div>` : `<div class="st-card">
            <div class="st-legend"><span><i class="st-k1"></i>Arrivées</span><span><i class="st-k2"></i>Départs</span></div>
            <div class="st-wrap">${statsChartSvg(c.days)}<div class="st-tip" hidden></div></div>
          </div>`}
          <details class="st-table"><summary>Voir le tableau jour par jour</summary>
            <div class="table-scroll"><table><thead><tr><th>Jour</th><th>Arrivées</th><th>Départs</th><th>Messages</th><th>Bans</th><th>Kicks</th><th>Mutes</th></tr></thead><tbody>${rows}</tbody></table></div>
          </details>
          <p class="muted small" style="margin:10px 0 0">Comptés depuis le ${esc(c.since.split('-').reverse().join('/'))}. Gardés 30 jours. Les bans et kicks ne sont comptés que si le bot voit le journal de modération.</p>`}
        </div>
      </div>`;
  }

  // Thème du site : « Aurore » (sombre violet) par défaut, « Clair » au choix, retenu sur cet appareil.
  function themeSwitchHtml() {
    const t = document.documentElement.dataset.theme === 'clair' ? 'clair' : 'aurore';
    return `<div class="theme-switch" role="group" aria-label="Thème du site">
      <button type="button" data-action="theme" data-theme="aurore" aria-pressed="${t === 'aurore'}">Aurore</button>
      <button type="button" data-action="theme" data-theme="clair" aria-pressed="${t === 'clair'}">Clair</button>
    </div>`;
  }

  async function openBs(gid) {
    if (!S.detail) return;
    try {
      S.bs = await api(gid ? `/api/bots/${S.detail.id}/guilds/${gid}/settings` : `/api/bots/${S.detail.id}/settings`);
      S.openFolds = {};
      S.modal = 'bs';
      renderModal();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function bsBody(form) {
    const values = {};
    for (const sec of S.bs.sections) {
      for (const f of sec.fields) {
        if (f.readOnly) continue;
        const el = form.querySelector(`[name="${CSS.escape(`f_${f.key}`)}"]`);
        if (!el) continue;
        if (f.type === 'bool') values[f.key] = el.checked;
        else if (f.type === 'roles') values[f.key] = [...el.selectedOptions].map(o => o.value);
        else if (f.type === 'number') values[f.key] = el.value === '' ? f.value : Number(el.value);
        else if (f.type === 'channel' || f.type === 'role') values[f.key] = el.value || null;
        else values[f.key] = el.value;
      }
    }
    return { values };
  }

  function isGv4Open(key, dflt) {
    if (S.openFolds && key in S.openFolds) return Boolean(S.openFolds[key]);
    return Boolean(dflt);
  }

  async function openGv4(gid) {
    if (!S.detail) return;
    try {
      S.gv4 = await api(`/api/bots/${S.detail.id}/guilds/${gid}/config`);
      S.openFolds = {};
      S.modal = 'gv4';
      renderModal();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function gv4Body(form) {
    const val = n => form.querySelector(`[name="${n}"]`);
    const checked = n => Boolean(val(n) && val(n).checked);
    const multi = n => [...(val(n) ? val(n).selectedOptions : [])].map(o => o.value);
    const c = S.gv4;
    const rewards = [...form.querySelectorAll('.gv4-reward')].map(row => ({
      level: Number(row.querySelector('[data-rw=level]').value),
      roleId: row.querySelector('[data-rw=role]').value,
    })).filter(r => r.level && r.roleId);
    const body = {
      prefix: val('prefix').value.trim(),
      logsChannel: val('logsChannel').value || null,
      levels: {
        enabled: checked('lv_enabled'),
        xpMin: Number(val('lv_xpMin').value),
        xpMax: Number(val('lv_xpMax').value),
        cooldown: Number(val('lv_cooldown').value),
        channelId: val('lv_channelId').value || null,
        message: val('lv_message').value,
        stack: checked('lv_stack'),
        rewards,
        noXpChannels: multi('lv_noXpChannels'),
        noXpRoles: multi('lv_noXpRoles'),
      },
      automod: {},
      protections: {},
      punition: val('punition').value,
    };
    for (const a of c.automod) body.automod[a.key] = checked(`am_${a.key}`);
    for (const a of c.protections) body.protections[a.key] = checked(`pr_${a.key}`);
    return body;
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
    modalRoot.innerHTML = S.modal === 'token' ? tokenModalHtml() : S.modal === 'gv4' && S.gv4 ? gv4ModalHtml() : S.modal === 'bs' && S.bs ? bsModalHtml() : S.modal === 'stats' && S.stats ? statsModalHtml() : detailModalHtml();
  }

  function closeModal() {
    S.gv4 = null;
    S.bs = null;
    S.stats = null;
    S.detail = null;
    S.openFolds = {};
    S.modal = null;
    S.confirm = null;
    renderModal();
  }

  async function openDetail(id) {
    const same = Boolean(S.detail && Number(S.detail.id) === Number(id));
    const folds = same ? openFoldsInModal() : {};
    try {
      S.detail = await api(`/api/bots/${id}`);
      S.openFolds = folds;
      S.modal = null;
      renderModal();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---------------------------------- actions ----------------------------------

  function goView(id) {
    if (!S.me || !id) return;
    const views = ['overview', 'bots', 'servers', 'errors', 'audit', 'account', 'monitor'];
    if (S.me.isOwner) views.push('blacklist');
    if (!views.includes(id)) return;
    S.view = id;
    S.search = '';
    S.filter = 'all';
    S.errorBot = '';
    render();
    const c = document.getElementById('content');
    if (c) { c.classList.add('enter'); setTimeout(() => c.classList.remove('enter'), 900); }
    if (!S.overview) loadAll();
    loadMonitor();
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

  async function handleBotAction(act, id) {
    if (!Number.isFinite(Number(id))) return;
    if (act === 'detail') {
      await openDetail(id);
      return;
    }
    if (S.busy[id]) return;
    S.busy[id] = true;
    try {
      const res = await api(`/api/bots/${id}/${act}`, { method: 'POST', body: {} });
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
      if (kind === 'gv4') {
        const gid = form.dataset.gid;
        const res = await api(`/api/bots/${id}/guilds/${gid}/config`, { method: 'POST', body: gv4Body(form) });
        S.openFolds = openFoldsInModal();
        S.gv4 = res.config || S.gv4;
        renderModal();
        toast(res.message || 'Réglages enregistrés.', 'success');
        return;
      }
      if (kind === 'bs') {
        const gid = form.dataset.gid;
        const res = await api(gid ? `/api/bots/${id}/guilds/${gid}/settings` : `/api/bots/${id}/settings`, { method: 'POST', body: bsBody(form) });
        S.openFolds = openFoldsInModal();
        S.bs = res.settings || S.bs;
        renderModal();
        toast(res.message || 'Réglages enregistrés.', 'success');
        return;
      }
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
      await handleBotAction(actBtn.dataset.act, Number(actBtn.dataset.id));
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
        S.gv4 = null;
        S.bs = null;
        S.stats = null;
        renderModal();
      } else if (action === 'stats-open' || action === 'stats-period') {
        await openStats(actionBtn.dataset.gid, Number(actionBtn.dataset.days) || 7);
      } else if (action === 'bs-open') {
        await openBs(actionBtn.dataset.gid || '');
      } else if (action === 'gv4-open') {
        await openGv4(actionBtn.dataset.gid);
      } else if (action === 'gv4-rw-add') {
        const box = modalRoot.querySelector('.gv4-rewards');
        if (box && S.gv4) box.insertAdjacentHTML('beforeend', gv4RewardRow({ level: '', roleId: '' }, S.gv4.roles));
      } else if (action === 'gv4-rw-del') {
        const row = actionBtn.closest('.gv4-reward');
        if (row) row.remove();
      } else if (action === 'view-client' || action === 'view-owner') {
        const mode = action === 'view-client' ? 'client' : 'owner';
        const r = await api('/api/view', { method: 'POST', body: { mode } });
        if (r && r.ok) {
          await boot();
          toast(r.message, 'success');
        }
      } else if (action === 'theme') {
        const t = actionBtn.dataset.theme === 'clair' ? 'clair' : 'aurore';
        try { localStorage.setItem('gp_theme', t); } catch {}
        document.documentElement.dataset.theme = t;
        render();
      } else if (action === 'logout') {
        window.location.href = '/auth/logout';
      } else if (action === 'refresh') {
        await loadAll();
        toast('Données actualisées.', 'info');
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
      S.shop = st.shop;
      S.me = st.user || null;
      if (!S.me) {
        render();
        return;
      }
      S.view = 'overview';
      S.errorBot = '';
      S.confirm = null;
      S.detail = null;
      S.openFolds = {};
      S.modal = null;
      render();
      await loadAll();
    } catch (e) {
      app.innerHTML = `<div class="boot"><p>Impossible de charger le panneau : ${esc(e.message)}</p><button class="btn" onclick="location.reload()">Réessayer</button></div>`;
    }
  }

  // Le panneau garde la session active et se rafraîchit tout seul,
  // sauf si l'utilisateur remplit un champ ou a un bloc ouvert.
  function panelBusy() {
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.id !== 'search') return true;
    return Boolean(document.querySelector('#content details[open]'));
  }

  setInterval(() => {
    if (S.me && !document.hidden && !S.detail && !S.confirm && !panelBusy()) loadAll();
  }, 20000);

  boot();
  // Halo qui suit la souris sur les cartes
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest && e.target.closest('.bot-card, .stat-card, .card, .hero-card, .login-card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--x', `${e.clientX - r.left}px`);
    card.style.setProperty('--y', `${e.clientY - r.top}px`);
  }, { passive: true });
})();
