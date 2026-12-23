(function () {
  'use strict';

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
    offline: ['Hors ligne', 'muted'],
    stopped: ['Arrêté', 'muted'],
    no_token: ['Sans token', 'muted'],
    suspended: ['Suspendu', 'danger'],
    expired: ['Expiré', 'danger'],
  };
  const STATUS_TYPES = ['Playing', 'Watching', 'Listening', 'Competing', 'Streaming', 'Custom'];
  const PRESENCES = [['online', 'En ligne'], ['idle', 'Inactif'], ['dnd', 'Ne pas déranger'], ['invisible', 'Invisible']];

  const S = {
    brand: 'Glow Bots',
    info: null,
    configured: false,
    me: null,
    view: 'overview',
    bots: [],
    overview: null,
    servers: null,
    errors: null,
    loading: true,
    filter: 'all',
    search: '',
    detail: null,
    modal: null,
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
    if (S.view === 'overview') return "Vue d'ensemble";
    if (S.view === 'bots') return S.me && S.me.isOwner ? 'Tous les bots' : 'Mes bots';
    if (S.view === 'servers') return 'Serveurs';
    if (S.view === 'errors') return 'Journal des erreurs';
    return 'Mon compte';
  }

  function viewSubtitle() {
    if (S.view === 'overview') return 'État de tes bots et de ton abonnement en temps réel';
    if (S.view === 'bots') return S.me && S.me.isOwner ? 'Tous les bots de tous les clients' : 'Démarre, arrête, redémarre et configure tes bots';
    if (S.view === 'servers') return S.me && S.me.isOwner ? 'Tous les serveurs où les bots sont présents' : 'Les serveurs où tes bots sont présents';
    if (S.view === 'errors') return 'Les dernières erreurs enregistrées';
    return 'Ton compte Discord et tes accès';
  }

  // ---------------------------------- connexion ----------------------------------

  function loginHtml() {
    const configured = S.configured;
    const setup = configured ? '' : `
      <div class="setup-box">
        <b>Connexion Discord non configurée.</b> Pour activer le bouton :
        <ol>
          <li>Developer Portal → ton application (bot manager) → <b>OAuth2</b>.</li>
          <li>Dans <b>Redirects</b>, ajoute <code>https://nth-oficiell.github.io/Bot-plz/oauth.html</code>.</li>
          <li>Copie le <b>Client Secret</b> et mets-le dans la variable <code>WEB_CLIENT_SECRET</code> de l'hébergeur (ou <code>webPanel.clientSecret</code> dans <code>config.js</code>).</li>
          <li>Redémarre le manager puis recharge cette page.</li>
        </ol>
      </div>`;
    return `
      <div class="bg-orbs"><span></span><span></span><span></span></div>
      <div class="login-wrap">
        <div class="login-card">
          <div class="login-hero">
            <div class="brand-row">
              <div class="brand-logo">${esc(initialOf(S.brand))}</div>
              <div><div class="brand-name">${esc(S.brand)}</div><div class="brand-sub">Panneau de gestion</div></div>
            </div>
            <h1>Gère tous tes bots<br><em>depuis un seul panneau.</em></h1>
            <p>Connecte-toi avec Discord pour retrouver tes bots, suivre leur état en direct et tout contrôler.</p>
            <ul class="feature-list">
              <li><span>⚡</span><div><b>Contrôle complet</b> — démarre, arrête, redémarre et mets à jour tes bots en un clic.</div></li>
              <li><span>🔑</span><div><b>Tokens et statuts</b> — change le token, règle la présence et le texte d'activité.</div></li>
              <li><span>🌐</span><div><b>Serveurs et erreurs</b> — vois les serveurs de tes bots et les erreurs récentes.</div></li>
              <li><span>👑</span><div><b>Accès par compte</b> — chaque client voit ses bots, les owners voient tout.</div></li>
            </ul>
          </div>
          <div class="login-side">
            <h2>Connexion</h2>
            <p>Utilise le compte Discord qui possède tes bots (ou un compte owner).</p>
            ${configured
              ? `<a class="btn-discord" href="/auth/login"><span>Discord</span> Se connecter avec Discord</a>`
              : `<button class="btn-discord" disabled style="opacity:.5;cursor:not-allowed"><span>Discord</span> Connexion indisponible</button>`}
            <div class="login-note">Connexion sécurisée via Discord OAuth2. Aucun mot de passe n'est demandé.</div>
            ${setup}
          </div>
        </div>
      </div>`;
  }

  // ---------------------------------- contenu ----------------------------------

  function statCard(ico, value, label, cls, sub) {
    return `<div class="stat-card ${cls || ''}"><div class="stat-ico">${ico}</div><div><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div>${sub ? `<div class="stat-sub">${esc(sub)}</div>` : ''}</div></div>`;
  }

  function overviewHtml() {
    const o = S.overview;
    const name = S.me ? (S.me.globalName || S.me.username) : '';
    if (!o) {
      return `<div class="hero-card"><div><h2>Bonjour ${esc(name)} 👋</h2><p>Chargement de tes données...</p></div></div>`;
    }
    const b = o.bots || {};
    const expiring = o.expiring || [];
    const owner = o.scope === 'owner';
    const stats = [
      statCard('🤖', fmtNum(b.total), 'Bots', '', owner ? `Pour ${fmtNum(o.clients)} client(s)` : 'Liés à ton compte'),
      statCard('🟢', fmtNum(b.online), 'En ligne', 'ok', b.starting ? `${fmtNum(b.starting)} en démarrage` : ''),
      statCard('⏸️', fmtNum((b.offline || 0) + (b.stopped || 0)), 'Arrêtés / hors ligne', 'muted', ''),
      statCard('⏳', fmtNum(expiring.length), 'Expirent bientôt', expiring.length ? 'warn' : 'muted', 'Dans les 7 jours'),
    ].join('');

    let ownerBlock = '';
    if (owner) {
      const m = o.manager || {};
      ownerBlock = `
        <div class="stats-grid">
          ${statCard('👥', fmtNum(o.clients), 'Clients', '', '')}
          ${statCard('🌐', fmtNum((o.servers || {}).count), 'Serveurs', '', `${fmtNum((o.servers || {}).botCount)} bot(s) connecté(s)${o.servers && o.servers.personalBots ? ` dont ${fmtNum(o.servers.personalBots)} perso` : ''}`)}
          ${statCard('⚠️', fmtNum(o.errors24h), 'Erreurs (24 h)', o.errors24h ? 'danger' : 'muted', '')}
          ${statCard('🛰️', m.ping != null ? `${m.ping} ms` : '—', 'Manager', m.ping != null && m.ping > 400 ? 'warn' : 'ok', `${m.tag || 'Bot manager'}${m.sync && m.sync.sha ? ` · commit ${m.sync.sha}` : ''}`)}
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
            <button class="btn ghost small" data-act="detail" data-id="${esc(e.id)}">Détails</button>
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
            <div class="progress-bar"><i style="width:${pct}%;background:linear-gradient(90deg, ${esc(colorOf(p))}, ${esc(colorOf(p))}88)"></i></div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty">Aucun bot pour le moment.</div>`;

    return `
      <div class="hero-card">
        <div>
          <h2>Bonjour ${esc(name)} 👋</h2>
          <p>${owner ? 'Tu es owner : tu vois et gères tous les bots du manager.' : 'Voici l’état de tes bots. Tout se gère depuis ce panneau.'}</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary" data-view="bots">Voir ${S.me.isOwner ? 'tous les bots' : 'mes bots'}</button>
          <button class="btn ghost" data-action="refresh">Actualiser</button>
        </div>
      </div>
      <div class="stats-grid">${stats}</div>
      ${ownerBlock}
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">⏳ Prochaines expirations</h3>
          ${expiringHtml}
        </div>
        <div class="card">
          <h3 class="card-title">📦 Répartition par produit</h3>
          ${productsHtml}
        </div>
      </div>`;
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
    const ownerLine = S.me && S.me.isOwner && b.owner && b.owner.id !== S.me.id
      ? `<div class="bot-owner"><img src="${esc(b.owner.avatar)}" alt=""> ${esc(b.owner.username || 'Client')} <span class="muted">(${esc(b.owner.id)})</span></div>`
      : '';
    const exp = b.expired ? '<span class="pill danger">Expiré</span>' : (b.remainingMs != null ? fmtRemaining(b.remainingMs) : '—');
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
          <div class="meta-item"><span class="meta-key">Expiration</span><span class="meta-val">${esc(exp)}</span></div>
          <div class="meta-item"><span class="meta-key">Serveurs</span><span class="meta-val">${b.state === 'online' ? fmtNum(b.guilds) : '—'}</span></div>
          <div class="meta-item"><span class="meta-key">Latence</span><span class="meta-val">${b.ping != null ? `${b.ping} ms` : '—'}</span></div>
          <div class="meta-item"><span class="meta-key">Token</span><span class="meta-val">${b.hasToken ? 'Enregistré' : 'Manquant'}</span></div>
        </div>
        ${b.state === 'suspended' && b.suspendedReason ? `<div class="bot-owner muted">Motif : ${esc(b.suspendedReason)}</div>` : ''}
        <div class="bot-actions">
          ${online
            ? `<button class="btn danger small" data-act="stop" data-id="${esc(b.id)}">Arrêter</button>`
            : `<button class="btn primary small" data-act="start" data-id="${esc(b.id)}" ${blocked ? 'disabled' : ''}>Démarrer</button>`}
          <button class="btn small" data-act="restart" data-id="${esc(b.id)}" ${blocked ? 'disabled' : ''}>Redémarrer</button>
          <button class="btn ghost small" data-act="detail" data-id="${esc(b.id)}">Détails</button>
        </div>
      </article>`;
  }

  function botsHtml() {
    if (!S.overview) return `<div class="empty">Chargement des bots...</div>`;
    const list = filteredBots();
    const filters = [
      ['all', 'Tous', (S.bots || []).length],
      ['online', 'En ligne', (S.bots || []).filter(b => b.state === 'online' || b.state === 'starting').length],
      ['stopped', 'Arrêtés', (S.bots || []).filter(b => ['stopped', 'offline', 'no_token'].includes(b.state)).length],
      ['expired', 'Expirés / suspendus', (S.bots || []).filter(b => b.state === 'expired' || b.state === 'suspended').length],
    ];
    const pills = filters.map(([id, label, n]) => `<button class="filter ${S.filter === id ? 'active' : ''}" data-filter="${id}">${esc(label)} <span class="muted">${n}</span></button>`).join('');
    const cards = list.length
      ? `<div class="bot-grid">${list.map(botCard).join('')}</div>`
      : `<div class="empty"><b>Aucun bot trouvé</b>${S.search ? 'Essaie une autre recherche.' : (S.me && S.me.isOwner ? 'Aucun bot sur le manager.' : "Aucun bot n'est associé à ce compte Discord.")}</div>`;
    return `
      <div class="toolbar"><div class="filters">${pills}</div><span class="muted small">${list.length} bot(s) affiché(s)</span></div>
      ${cards}`;
  }

  function serversHtml() {
    const d = S.servers;
    if (!d) return `<div class="empty">Chargement des serveurs...</div>`;
    const q = S.search.trim().toLowerCase();
    let list = (d.servers || []).slice();
    if (q) list = list.filter(s => String(s.name || '').toLowerCase().includes(q) || (s.bots || []).some(b => typeof b === 'object' && String(b.name || '').toLowerCase().includes(q)));
    const summary = `
      <div class="stats-grid">
        ${statCard('🌐', fmtNum((d.servers || []).length), 'Serveurs', '', '')}
        ${statCard('🤖', fmtNum(d.botCount || 0), 'Bots connectés', 'ok', d.personalBots ? `dont ${fmtNum(d.personalBots)} perso` : '')}
        ${statCard('👥', fmtNum((d.servers || []).reduce((n, s) => Math.max(n, Number(s.members) || 0), 0)), 'Plus gros serveur', 'muted', 'Membres')}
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
            <div class="list-side"><b>${fmtNum(s.members)}</b>membres</div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty"><b>Aucun serveur trouvé</b>Les serveurs apparaissent quand les bots sont en ligne.</div>`;
    return `${summary}<div class="card">${rows}</div>`;
  }

  function errorsHtml() {
    const d = S.errors;
    if (!d) return `<div class="empty">Chargement du journal...</div>`;
    const q = S.search.trim().toLowerCase();
    let list = (d.errors || []).slice();
    if (q) list = list.filter(e => [e.product, e.name, e.source, e.message, e.subId].filter(Boolean).join(' ').toLowerCase().includes(q));
    if (!list.length) return `<div class="empty"><b>Aucune erreur</b>${d.scope === 'owner' ? 'Le journal du manager et des bots est vide.' : 'Aucune erreur récente pour tes bots.'}</div>`;
    return `<div class="list">${list.map(e => `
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

  function accountHtml() {
    const me = S.me;
    const info = S.info || {};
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
          <h3 class="card-title">🪪 Identité Discord</h3>
          <div class="kv">
            <div class="mini"><span>ID Discord</span><b>${esc(me.id)}</b></div>
            <div class="mini"><span>Rôle</span><b>${me.isOwner ? 'Owner (tous les bots)' : 'Client (ses bots)'}</b></div>
            <div class="mini"><span>Connexion</span><b>Discord OAuth2</b></div>
            <div class="mini"><span>Session</span><b>7 jours</b></div>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">🛡️ Accès</h3>
          <p class="muted small" style="margin-top:-4px">${me.isOwner ? "En tant qu'owner, tu vois et gères tous les bots, les serveurs de tous les bots et le journal complet des erreurs." : 'Tu vois et gères uniquement les bots liés à ton compte Discord. Les autres clients ne voient pas tes bots.'}</p>
          <div class="kv">
            <div class="mini"><span>Bots visibles</span><b>${me.isOwner ? 'Tous' : 'Les tiens'}</b></div>
            <div class="mini"><span>Actions</span><b>Démarrer, arrêter, token, statut…</b></div>
          </div>
        </div>
      </div>
      <div class="card">
        <h3 class="card-title">💡 Bon à savoir</h3>
        <p class="muted small" style="margin:0">• Le renouvellement d'un abonnement se fait avec <code>/renewbot</code> sur Discord.<br>
        • Le code source d'un bot se met à jour avec le bouton « Mettre à jour » dans ses détails.<br>
        • Ne partage jamais le token d'un bot : il donne le contrôle total du bot.<br>
        • Le panneau se trouve sur l'adresse de l'hébergeur, port du panneau web (configuré dans <code>webPanel</code>).</p>
      </div>`;
  }

  function contentHtml() {
    if (S.view === 'overview') return overviewHtml();
    if (S.view === 'bots') return botsHtml();
    if (S.view === 'servers') return serversHtml();
    if (S.view === 'errors') return errorsHtml();
    return accountHtml();
  }

  // ---------------------------------- shell ----------------------------------

  function shellHtml() {
    const me = S.me;
    const views = [
      ['overview', "Vue d'ensemble", '◈'],
      ['bots', me.isOwner ? 'Tous les bots' : 'Mes bots', '🤖'],
      ['servers', 'Serveurs', '🌐'],
      ['errors', 'Erreurs', '⚠️'],
      ['account', 'Compte', '👤'],
    ];
    const nav = views.map(([id, label, ico]) => `<button class="nav-item ${S.view === id ? 'active' : ''}" data-view="${id}"><span class="nav-ico">${ico}</span><span>${esc(label)}</span></button>`).join('');
    return `
      <div class="bg-orbs"><span></span><span></span><span></span></div>
      <div class="layout">
        <aside class="sidebar">
          <div class="brand-row">
            <div class="brand-logo">${esc(initialOf(S.brand))}</div>
            <div><div class="brand-name">${esc(S.brand)}</div><div class="brand-sub">Panneau de gestion</div></div>
          </div>
          <nav class="nav">${nav}</nav>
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
              <div class="search"><span>🔍</span><input id="search" type="search" placeholder="Rechercher…" value="${esc(S.search)}" autocomplete="off"></div>
              <button class="btn ghost" data-action="refresh">↻ Actualiser</button>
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

  function stateFromDetail() {
    const d = S.detail;
    if (!d) return '';
    return d.state;
  }

  function detailModalHtml() {
    const d = S.detail;
    const blocked = ['suspended', 'expired', 'no_token'].includes(d.state);
    const online = d.state === 'online' || d.state === 'starting';
    const st = d.status || { text: '', type: 'Playing', presence: 'online' };
    const typeOpts = STATUS_TYPES.map(t => `<option value="${esc(t)}" ${t === st.type ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const presOpts = PRESENCES.map(([v, l]) => `<option value="${esc(v)}" ${v === st.presence ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const servers = (d.servers || []).length
      ? d.servers.map(s => `<div class="list-row"><div class="srv-ico">${s.icon ? `<img src="${esc(s.icon)}" alt="">` : esc(initialOf(s.name))}</div><div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">#${esc(s.id)}</div></div><div class="list-side"><b>${fmtNum(s.members)}</b>membres</div></div>`).join('')
      : `<div class="empty"><b>Aucun serveur</b>${d.online ? "Ce bot n'est dans aucun serveur." : 'Le bot doit être en ligne pour afficher ses serveurs.'}</div>`;
    const errors = (d.errors || []).length
      ? d.errors.slice(0, 8).map(e => `<div class="err-row"><div class="err-head"><span class="pill danger">${esc(e.source || 'erreur')}</span><span>${esc(fmtAgo(e.at))}</span></div><div class="err-msg">${esc(e.message)}</div></div>`).join('')
      : `<div class="empty">Aucune erreur récente pour ce bot.</div>`;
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
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="Fermer">✕</button>
          </div>
          <div class="modal-actions">
            ${online
              ? `<button class="btn danger small" type="button" data-act="stop" data-id="${esc(d.id)}">Arrêter</button>`
              : `<button class="btn primary small" type="button" data-act="start" data-id="${esc(d.id)}" ${blocked ? 'disabled' : ''}>Démarrer</button>`}
            <button class="btn small" type="button" data-act="restart" data-id="${esc(d.id)}" ${blocked ? 'disabled' : ''}>Redémarrer</button>
            <button class="btn small" type="button" data-act="update" data-id="${esc(d.id)}" ${d.suspended ? 'disabled' : ''}>Mettre à jour</button>
            <button class="btn small" type="button" data-action="open-token">Changer le token</button>
            ${d.invite ? `<a class="btn primary small" href="${esc(d.invite)}" target="_blank" rel="noopener">Inviter le bot</a>` : ''}
            <button class="btn ghost small" type="button" data-action="renew">Renouveler</button>
          </div>
          <div class="mini-grid">
            <div class="mini"><span>ID</span><b>#${esc(d.id)}</b></div>
            <div class="mini"><span>Propriétaire</span><b>${esc(d.owner ? (d.owner.globalName || d.owner.username || d.owner.id) : '—')}</b></div>
            <div class="mini"><span>Expiration</span><b>${d.expired ? 'Expiré' : esc(fmtDate(d.expiresAt))}${!d.expired && d.remainingMs != null ? ` (${esc(fmtRemaining(d.remainingMs))})` : ''}</b></div>
            <div class="mini"><span>Serveurs</span><b>${d.online ? fmtNum(d.guilds) : '—'}</b></div>
            <div class="mini"><span>Latence</span><b>${d.ping != null ? `${d.ping} ms` : '—'}</b></div>
            <div class="mini"><span>En ligne depuis</span><b>${d.online && d.uptime ? esc(fmtUptime(d.uptime)) : '—'}</b></div>
            <div class="mini"><span>Token</span><b>${d.hasToken ? 'Enregistré' : 'Manquant'}</b></div>
            <div class="mini"><span>App ID</span><b>${esc(d.appId || '—')}</b></div>
          </div>
          ${d.suspended ? `<div class="setup-box"><b>Bot suspendu.</b> ${esc(d.suspendedReason || 'Contacte le support.')}</div>` : ''}

          <h4>📝 Statut personnalisé</h4>
          <form data-form="status" data-id="${esc(d.id)}">
            <div class="form-row">
              <div class="field"><label>Texte d'activité</label><input name="text" maxlength="128" value="${esc(st.text || '')}" placeholder="Ex. /help · Glow Bots"></div>
              <div class="field"><label>Type d'activité</label><select name="type">${typeOpts}</select></div>
            </div>
            <div class="field"><label>Présence</label><select name="presence">${presOpts}</select></div>
            <div class="form-actions"><button class="btn primary small" type="submit">Enregistrer le statut</button></div>
          </form>

          <h4>🌐 Serveurs du bot</h4>
          <div class="list">${servers}</div>
          <h4>⚠️ Erreurs récentes</h4>
          <div class="list">${errors}</div>
          ${d.code ? `<div class="code-box">🔐 Code de récupération : <code>${esc(d.code)}</code> — utile si ton compte Discord est banni (commande <code>/recupbot</code>).</div>` : ''}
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
            <button class="icon-btn" type="button" data-action="back-detail" aria-label="Retour">✕</button>
          </div>
          <p class="hint">Colle le token du bot (Developer Portal → Bot → Reset Token). Le bot redémarre avec le nouveau token. Le token n'est jamais affiché ni renvoyé.</p>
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

  function renderModal() {
    if (!S.detail) {
      modalRoot.innerHTML = '';
      return;
    }
    modalRoot.innerHTML = S.modal === 'token' ? tokenModalHtml() : detailModalHtml();
  }

  function closeModal() {
    S.detail = null;
    S.modal = null;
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

  async function loadAll() {
    if (!S.me) return;
    try {
      const [overview, botsData, serversData, errorsData] = await Promise.all([
        api('/api/overview'),
        api('/api/bots'),
        api('/api/servers'),
        api('/api/errors'),
      ]);
      S.overview = overview;
      S.bots = botsData.bots || [];
      S.servers = serversData;
      S.errors = errorsData;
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

  async function handleSubmit(form) {
    const kind = form.dataset.form;
    const id = Number(form.dataset.id);
    if (!Number.isFinite(id)) return;
    try {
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
      S.view = viewBtn.dataset.view;
      S.search = '';
      S.filter = 'all';
      render();
      if (!S.overview) loadAll();
      return;
    }

    const filterBtn = target.closest('[data-filter]');
    if (filterBtn) {
      S.filter = filterBtn.dataset.filter;
      renderContent();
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
        toast('Pour renouveler un bot : utilise /renewbot sur Discord.', 'info');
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

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // ---------------------------------- démarrage ----------------------------------

  async function boot() {
    try {
      const st = await api('/api/state');
      S.brand = st.brand || 'Glow Bots';
      S.info = st.info || null;
      S.configured = Boolean(st.configured);
      S.me = st.user || null;
      if (!S.me) {
        render();
        return;
      }
      S.view = 'overview';
      render();
      await loadAll();
    } catch (e) {
      app.innerHTML = `<div class="boot"><p>Impossible de charger le panneau : ${esc(e.message)}</p><button class="btn" onclick="location.reload()">Réessayer</button></div>`;
    }
  }

  // Le panneau garde la session active et se rafraîchit tout seul.
  setInterval(() => {
    if (S.me && !document.hidden && !S.detail) loadAll();
  }, 20000);

  boot();
})();
