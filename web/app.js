(function () {
  'use strict';

  // Contrat des donnees (voir utils/webpanel.js) :
  // - /api/overview : expiring = les 8 premiers bots qui expirent, expiringTotal = le nombre total.
  // - /api/errors   : total = nombre d'erreurs filtrees, errors = les 80 premieres.
  // - /api/servers  : servers[].bots = un nombre (owner) ou une liste de bots (client).
  const app = document.getElementById('app');
  // L'appli Windows embarque ce fichier avec sa propre interface : elle remplace le cadre, l'accueil et la connexion.
  const APP = window.GLOW_APP || null;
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
  document.addEventListener('mouseover', showStatTip);
  document.addEventListener('focusin', showStatTip);
  document.addEventListener('mouseout', hideStatTip);
  document.addEventListener('focusout', hideStatTip);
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
    'Gestion V4': '#7c6cff',
    'Coin': '#fbbf24',
    'Event': '#fb7185',
    'Musique V2': '#c084fc',
    'Ghost backup JS': '#94a3b8',
    'OAuth2 Restore': '#2dd4bf',
    'Games': '#34d399',
    'Tribunal': '#a8a29e',
  };
  const STATE_META = {
    online: ['En ligne', 'ok'],
    starting: ['Démarrage…', 'warn'],
    offline: ['Arrêté', 'muted'],
    stopped: ['Arrêté', 'muted'],
    no_token: ['Token manquant', 'muted'],
    suspended: ['Suspendu', 'danger'],
    expired: ['Expiré', 'danger'],
    retired: ['Plus proposé', 'muted'],
  };
  const STATUS_TYPES = [['Playing', 'Joue à'], ['Watching', 'Regarde'], ['Listening', 'Écoute'], ['Competing', 'Participe à'], ['Streaming', 'En stream'], ['Custom', 'Texte libre']];
  const PRESENCES = [['online', 'En ligne'], ['idle', 'Inactif'], ['dnd', 'Ne pas déranger'], ['invisible', 'Invisible']];
  const AUDIT_META = {
    login: ['Connexion', 'muted'],
    logout_all: ['Déconnexion partout', 'warn'],
    start: ['Démarrage', 'ok'],
    stop: ['Arrêt', 'warn'],
    restart: ['Redémarrage', 'ok'],
    update: ['Mise à jour', 'ok'],
    token: ['Token', 'warn'],
    status: ['Statut', 'muted'],
    rename: ['Renommage', 'muted'],
    extend: ['Prolongation', 'ok'],
    duration: ['Durée modifiée', 'warn'],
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
    files: ['Fichier GitHub', 'ok'],
    manager: ['Manager', 'warn'],
    debug: ['Débogage', 'warn'],
    share: ['Partage', 'muted'],
    message: ['Message', 'muted'],
    team: ['Équipe', 'warn'],
    refund: ['Remboursement', 'warn'],
    ticket_reply: ['Réponse ticket', 'muted'],
    ticket_close: ['Ticket fermé', 'warn'],
    gestion_config: ['Réglages serveur', 'muted'],
    bot_settings: ['Réglages du bot', 'muted'],
  };
  const BULK_META = {
    start: ['Tout démarrer', 'Tous les bots éligibles (token valide, non suspendus, non expirés) seront démarrés.', 'Tout démarrer', false],
    restart: ['Tout redémarrer', 'Tous les bots éligibles seront redémarrés.', 'Tout redémarrer', false],
    stop: ['Tout arrêter', 'Tous les bots visibles seront arrêtés et désactivés.', 'Tout arrêter', true],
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
    picked: new Set(), // chemins cochés dans la page Fichiers
    configured: false,
    me: null,
    view: 'overview',
    bots: [],
    overview: null,
    servers: null,
    errors: null,
    audit: null,
    blacklist: null,
    tickets: null,
    ticket: null,
    errorBot: '',
    loading: true,
    filter: 'all',
    search: '',
    detail: null,
    page: null,      // page d'un bot : { id, tab, gid, section }
    cfg: null,       // réglages affichés (schéma + valeurs)
    cfgError: '',
    base: {},        // valeurs d'origine des champs
    draft: {},       // changements pas encore enregistrés
    perf: null,
    stats: null,
    monitor: null,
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

  // Code caché sous une poussière de particules. La souris (ou le doigt) la souffle depuis l'endroit touché,
  // les lettres deviennent nettes autour, puis la poussière se reforme quand on part.
  const calm = () => document.documentElement.dataset.motion === 'off';
  class InkCode extends HTMLElement {
    connectedCallback() {
      if (!this.canvas) {
        this.innerHTML = `<span class="ink-text">${[...this.dataset.code].map(ch => `<i>${esc(ch)}</i>`).join('')}</span><canvas aria-hidden="true"></canvas>`;
        this.canvas = this.querySelector('canvas');
        this.letters = [...this.querySelectorAll('i')];
        this.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') this.open(e); });
        this.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.pinned) this.close(); });
        // Clic, doigt ou clavier : le code reste affiché jusqu'au prochain appui.
        this.addEventListener('click', e => { this.pinned = !this.pinned; if (this.pinned) this.open(e); else this.close(); });
        this.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); } });
        this.addEventListener('blur', () => { this.pinned = false; if (!this.matches(':hover')) this.close(); });
      }
      this.size = new ResizeObserver(() => this.seed());
      this.size.observe(this);
    }

    disconnectedCallback() {
      this.size.disconnect();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }

    seed() {
      const w = this.clientWidth, h = this.clientHeight;
      if (!w || (w === this.w && h === this.h)) return;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      Object.assign(this, { w, h });
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
      this.ctx = this.canvas.getContext('2d');
      this.ctx.scale(dpr, dpr);
      const css = getComputedStyle(this);
      const colors = [css.getPropertyValue('--text'), css.getPropertyValue('--text'), css.getPropertyValue('--accent'), '#22d3ee', '#ff7ad9'].map(c => c.trim() || '#fff');
      this.dust = Array.from({ length: Math.min(2200, Math.round(w * h / 9)) }, () => {
        const x = Math.random() * w, y = Math.random() * h;
        return { x, y, hx: x, hy: y, vx: 0, vy: 0, a: 1, t: Math.random() * 6.28, s: 0.7 + Math.random() * 1.1, c: colors[Math.floor(Math.random() * colors.length)] };
      }).sort((p, q) => (p.c < q.c ? -1 : 1));
      this.run();
    }

    open(e) {
      if (this.shown) return;
      this.shown = true;
      const r = this.getBoundingClientRect();
      const inside = e && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      const px = inside ? e.clientX - r.left : r.width / 2, py = inside ? e.clientY - r.top : r.height / 2;
      for (const i of this.letters) i.style.setProperty('--d', `${Math.round(Math.abs(i.offsetLeft + i.offsetWidth / 2 - px) * 1.6)}ms`);
      this.classList.add('open');
      if (!calm()) for (const p of this.dust || []) {
        const dx = p.x - px, dy = p.y - py, far = Math.hypot(dx, dy) || 1;
        // L'onde part du pointeur : les grains lointains partent plus tard.
        p.wait = far / 9;
        const push = 3 + Math.random() * 6;
        p.kx = dx / far * push + (Math.random() - 0.5) * 2;
        p.ky = dy / far * push * 0.7 + (Math.random() - 0.5) * 3;
      }
      this.run();
    }

    close() {
      if (!this.shown) return;
      this.shown = false;
      this.classList.remove('open');
      this.run();
    }

    run() {
      if (this.raf || !this.isConnected) return;
      let last = performance.now();
      const step = now => {
        const k = Math.min(3, (now - last) / 16.7);
        last = now;
        this.raf = this.draw(k) ? requestAnimationFrame(step) : 0;
      };
      this.raf = requestAnimationFrame(step);
    }

    // Renvoie false quand il n'y a plus rien à animer.
    draw(k) {
      const { ctx, w, h, dust, shown } = this;
      if (!dust) return false;
      ctx.clearRect(0, 0, w, h);
      let alive = false;
      for (const p of dust) {
        if (shown) {
          if (p.wait > 0) p.wait -= k;
          else {
            if (p.kx != null) { p.vx = p.kx; p.vy = p.ky; p.kx = null; }
            p.vx *= 0.95 ** k; p.vy = p.vy * 0.95 ** k + 0.05 * k;
            p.x += p.vx * k; p.y += p.vy * k;
            p.a = Math.max(0, p.a - 0.03 * k);
          }
        } else {
          p.kx = null;
          p.t += 0.05 * k;
          const still = calm() ? 0 : 1;
          const tx = p.hx + Math.sin(p.t * 0.7 + p.hy) * 3.5 * still, ty = p.hy + Math.cos(p.t * 0.9 + p.hx) * 3.5 * still;
          p.x += (tx - p.x) * 0.13 * k; p.y += (ty - p.y) * 0.13 * k;
          p.a = Math.min(1, p.a + 0.05 * k);
        }
        if (p.a <= 0) continue;
        alive = true;
        ctx.globalAlpha = p.a * (0.55 + 0.45 * Math.sin(p.t * 2.3));
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x, p.y, p.s, p.s);
      }
      if (calm() && !shown) return dust[0].a < 1;
      return shown ? alive : true;
    }
  }
  customElements.define('ink-code', InkCode);

  // Affiché quand le bot n'a pas de photo.
  const BOT_EMOJI = '<span class="bot-emoji" aria-hidden="true">🤖</span>';

  // Photo de profil du bot, ou 🤖. Une photo qui ne charge plus est remplacée (voir « error » plus bas).
  function productBadge(product, avatar, state) {
    const asleep = Boolean(state) && state !== 'online' && state !== 'starting';
    const ok = avatar && /^https:\/\/cdn\.discordapp\.com\//.test(avatar);
    return `<div class="product-badge${ok ? ' has-avatar' : ''}${asleep ? ' asleep' : ''}" style="--pc:${esc(colorOf(product))}" data-product="${esc(product || '')}" data-tried="${esc(avatar || '')}">${ok ? `<img src="${esc(avatar)}" alt="" loading="lazy">` : BOT_EMOJI}</div>`;
  }

  // Badge d'un bot connu seulement par son numéro (erreurs, historique, performances…).
  function badgeById(id, product, avatar) {
    const b = (S.bots || []).find(x => Number(x.id) === Number(id));
    return productBadge((b && b.product) || product, (b && b.avatar) || avatar, b && b.state);
  }

  document.addEventListener('error', (e) => {
    const srv = e.target.tagName === 'IMG' && e.target.closest('.srv-ico');
    if (srv) { srv.textContent = srv.dataset.letter || '?'; return; }
    const box = e.target.tagName === 'IMG' && e.target.closest('.product-badge');
    if (!box) return;
    // La photo du bot ne charge plus : on essaie celle du produit avant 🤖.
    const spare = S.overview && S.overview.pictures && S.overview.pictures[box.dataset.product];
    if (spare && spare !== box.dataset.tried) { box.dataset.tried = spare; e.target.src = spare; return; }
    box.classList.remove('has-avatar');
    box.innerHTML = BOT_EMOJI;
  }, true);

  // Confettis quand un bot se réveille.
  function party() {
    if (calm()) return;
    const box = document.createElement('div');
    box.className = 'party';
    box.setAttribute('aria-hidden', 'true');
    const colors = ['#8b7cff', '#22d3ee', '#ff5ad1', '#ffd23f', '#4ade80'];
    box.innerHTML = Array.from({ length: 44 }, (_, i) => `<i style="--x:${Math.round((Math.random() - 0.5) * 90)}vw;--y:${Math.round(30 + Math.random() * 60)}vh;--r:${Math.round(Math.random() * 900)}deg;--d:${(Math.random() * 0.25).toFixed(2)}s;background:${colors[i % colors.length]}"></i>`).join('');
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 2200);
  }

  // Bloc repliable : une ligne visible, le contenu s'ouvre au clic.
  function foldHtml(key, title, body, open) {
    return `<details class="fold" data-fold="${esc(key)}"${open ? ' open' : ''}><summary><span class="fold-title">${title}</span><span class="fold-sign" aria-hidden="true"></span></summary><div class="fold-body">${body}</div></details>`;
  }

  function toast(message, kind, undo) {
    if (!toastRoot) return;
    const el = document.createElement('div');
    el.className = `toast ${kind || 'info'}`;
    el.textContent = message;
    if (undo) el.insertAdjacentHTML('beforeend', `<button class="btn small" type="button" data-action="file-undo" data-sha="${esc(undo)}">Annuler</button>`);
    toastRoot.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }, undo ? 12000 : 4200);
  }

  async function api(path, opts) {
    const options = { method: opts && opts.method ? opts.method : 'GET', credentials: 'same-origin', headers: APP ? APP.headers() : {} };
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
    if (S.view === 'monitor') return 'Performances';
    if (S.view === 'live') return 'En direct';
    if (S.view === 'app') return 'Réglages de l’appli';
    if (S.view === 'bot') return S.detail ? (S.detail.name || S.detail.product) : 'Bot';
    if (S.view === 'blacklist') return 'Blacklist';
    if (S.view === 'tickets') return 'Tickets';
    if (S.view === 'createur') return 'Créateur de messages';
    if (S.view === 'audit') return 'Historique';
    if (S.view === 'files') return 'Fichiers';
    if (S.view === 'sales') return 'Ventes';
    if (S.view === 'manager') return 'Manager';
    return 'Mon compte';
  }

  // ---------------------------------- connexion ----------------------------------

  // Ces bots ne sont pas mis en avant en haut de la page d'accueil.
  const HERO_SKIP = new Set(['Raid', 'Dmall', 'Everyone', 'Boost']);
  const euros = (n) => `${Number(n).toLocaleString('fr-FR')} €`;

  function loginHtml() {
    const shop = S.shop || { prices: {}, durations: [], faq: [] };
    const okPrice = (v) => v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;
    const months = shop.durations.some((d) => d.months === S.months) ? S.months : ((shop.durations[0] && shop.durations[0].months) || 1);
    const login = S.configured
      ? '<a class="btn-discord" href="/auth/login">Se connecter avec Discord</a>'
      : '<button class="btn-discord" disabled>Connexion indisponible</button>';
    const products = Object.entries(shop.prices).filter(([, p]) => p && okPrice(p[months]))
      .map(([name, p]) => `<div class="card product">${productBadge(name, (shop.avatars || {})[name])}<h3>${esc(name)}</h3><div class="stat-value">${euros(p[months])}</div></div>`).join('');
    const durations = shop.durations.map((d) => `<button type="button" class="btn ${d.months === months ? 'primary' : ''}" data-months="${Number(d.months)}" aria-pressed="${d.months === months}">${esc(d.label)}</button>`).join('');
    const faq = shop.faq.map((f) => `<details class="card"><summary>${esc(f.q)}</summary><p>${esc(String(f.a).replace(/`/g, ''))}</p></details>`).join('');
    return `
      <div class="home">
        <header class="home-nav"><div class="brand-name">${esc(S.brand)}</div><a href="#tarifs">Tarifs</a><a href="#faq">Questions</a><a href="https://discord.gg/glowbots" target="_blank" rel="noopener">Support</a></header>
        <section class="home-hero">
          <div class="crew home-crew" aria-hidden="true">${Object.keys(shop.prices).filter(n => !HERO_SKIP.has(n)).slice(0, 7).map((n, i) => `<span class="crew-bot" style="--i:${i}">${productBadge(n, (shop.avatars || {})[n])}</span>`).join('')}</div>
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

  // La bande : tous les bots avec leur photo. Ceux qui tournent sautillent, les autres dorment.
  function crewHtml() {
    const awake = b => b.state === 'online' || b.state === 'starting';
    const list = (S.bots || []).slice().sort((a, b) => awake(b) - awake(a));
    if (!list.length) return '';
    const max = 18;
    return `<div class="crew">${list.slice(0, max).map((b, i) => `<a class="crew-bot ${awake(b) ? '' : 'zzz'}" style="--i:${i % 7}" href="#/bot/${esc(b.id)}/apercu" title="${esc(`${b.name || b.product}, ${(STATE_META[b.state] || ['?'])[0]}`)}">${productBadge(b.product, b.avatar, b.state)}<span class="crew-name">${esc(b.name || b.product)}</span></a>`).join('')}${list.length > max ? `<a class="crew-bot crew-more" href="#/bots"><span class="crew-count">+${list.length - max}</span><span class="crew-name">Voir tout</span></a>` : ''}</div>`;
  }

  function helloText(b) {
    const total = Number(b.total) || 0;
    const on = (Number(b.online) || 0) + (Number(b.starting) || 0);
    if (!total) return 'Pas encore de bot ici. Passe sur le Discord pour choisir le premier !';
    if (on === total) return total > 1 ? `Tes ${fmtNum(total)} bots sont réveillés et au travail.` : 'Ton bot est réveillé et au travail.';
    if (!on) return total > 1 ? 'Chut, tous les bots dorment. Clique sur un bot pour le réveiller.' : 'Chut, ton bot dort. Clique dessus pour le réveiller.';
    const off = total - on;
    return `${fmtNum(on)} bot${on > 1 ? 's' : ''} au travail, ${fmtNum(off)} qui dor${off > 1 ? 'ment' : 't'}.`;
  }

  function foldMaintenance(o) {
    const mt = o.maintenance || {};
    const body = mt.enabled
      ? `<p class="hint">Les clients ne peuvent plus acheter ni renouveler. Message montré : « ${esc(mt.message)} »${mt.since ? ` · depuis ${esc(fmtAgo(mt.since))}` : ''}</p>
         <button class="btn small danger" data-action="maintenance-off">Arrêter la maintenance</button>`
      : `<form data-form="maintenance" class="inline-form">
           <input name="message" maxlength="300" placeholder="Message montré aux clients (facultatif)" aria-label="Message montré aux clients">
           <button class="btn small danger" type="submit">Activer</button>
         </form>`;
    return foldHtml('maintenance', `Maintenance de la boutique <span class="pill ${mt.enabled ? 'warn' : 'ok'}"><i class="dot"></i>${mt.enabled ? 'Activée' : 'Désactivée'}</span>`, body, mt.enabled);
  }

  function overviewHtml() {
    const o = S.overview;
    const name = S.me ? (S.me.globalName || S.me.username) : '';
    if (!o) {
      return `<div class="hero-card"><div><h2>Salut ${esc(name)} !</h2><p>Chargement de tes données...</p></div></div>`;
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

    const maintBlock = owner && S.me && S.me.isOwner ? foldMaintenance(o) : '';

    const expiringHtml = expiring.length
      ? `<div class="card">
          <h3 class="card-title">Expirent bientôt <span class="muted small">(${expiringTotal > expiring.length ? `${expiring.length} sur ${expiringTotal}` : expiringTotal})</span></h3>
          <div class="list">${expiring.map(e => {
            const left = fmtRemaining(e.remainingMs);
            return `<div class="list-row">
              ${badgeById(e.id, e.product, e.avatar)}
              <div class="list-main"><div class="list-name">${esc(e.name || e.product)} <span class="muted small">· n°${esc(e.id)}</span></div><div class="list-sub">${esc(e.product)} · expire le ${esc(fmtDate(e.expiresAt))}</div></div>
              <div class="list-side"><b>${esc(left)}</b>restant</div>
              <button class="btn ghost small" data-act="detail" data-id="${esc(e.id)}">Gérer</button>
            </div>`;
          }).join('')}</div>
        </div>`
      : '';

    return `
      <div class="hero-card hello">
        <div><h2>Salut ${esc(name)} !</h2><p>${esc(helloText(b))}</p></div>
        <div class="hero-actions">
          <button class="btn primary" data-view="bots">Voir ${owner ? 'tous les bots' : 'mes bots'}</button>
        </div>
        ${crewHtml()}
      </div>
      <div class="stats-grid">${stats}</div>
      ${expiringHtml}
      ${maintBlock ? `<div class="fold-stack">${maintBlock}</div>` : ''}`;
  }

  // Bots favoris : gardés sur cet appareil, toujours en haut de la liste.
  const favs = new Set((() => { try { return JSON.parse(localStorage.getItem('glow-favs') || '[]'); } catch { return []; } })().map(Number));
  const isFav = id => favs.has(Number(id));
  function toggleFav(id) {
    id = Number(id);
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    try { localStorage.setItem('glow-favs', JSON.stringify([...favs])); } catch {}
  }

  function filteredBots() {
    let list = (S.bots || []).slice().sort((a, b) => isFav(b.id) - isFav(a.id));
    if (S.filter === 'online') list = list.filter(b => b.state === 'online' || b.state === 'starting');
    else if (S.filter === 'stopped') list = list.filter(b => ['stopped', 'offline', 'no_token'].includes(b.state));
    else if (S.filter === 'expired') list = list.filter(b => ['expired', 'suspended', 'retired'].includes(b.state));
    const q = S.search.trim().toLowerCase();
    if (q) {
      list = list.filter(b => [b.name, b.product, b.id, b.tag, b.owner && b.owner.username, b.owner && b.owner.id].filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    return list;
  }

  function botCard(b) {
    const blocked = ['suspended', 'expired', 'no_token', 'retired'].includes(b.state);
    const online = b.state === 'online' || b.state === 'starting';
    const busy = Boolean(S.busy[b.id]);
    const ownerLine = S.me && S.me.isOwner && b.owner && b.owner.id !== S.me.id
      ? `<div class="bot-owner"><img src="${esc(b.owner.avatar)}" alt=""> ${esc(b.owner.username || 'Client')} <span class="muted">(${esc(b.owner.id)})</span></div>`
      : '';
    const exp = b.expired ? 'Expiré' : (b.remainingMs != null ? fmtRemaining(b.remainingMs) : '—');
    return `
      <article class="bot-card" style="--pc:${esc(colorOf(b.product))}">
        <div class="bot-head">
          ${productBadge(b.product, b.avatar, b.state)}
          <div class="bot-title">
            <h3>${esc(b.name || b.product)}</h3>
            <div class="sub">${esc(b.product)} · n°${esc(b.id)}${b.tag ? ` · ${esc(b.tag)}` : ''}</div>
          </div>
          <button class="fav-btn${isFav(b.id) ? ' on' : ''}" data-fav="${esc(b.id)}" aria-pressed="${isFav(b.id)}" aria-label="${isFav(b.id) ? 'Retirer des favoris' : 'Épingler en favori'}" title="${isFav(b.id) ? 'Retirer des favoris' : 'Épingler en favori'}">${isFav(b.id) ? '★' : '☆'}</button>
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
      ['expired', 'Expirés / suspendus', (S.bots || []).filter(b => ['expired', 'suspended', 'retired'].includes(b.state)).length],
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
          const srvIco = serverIcon(s);
          const who = Array.isArray(s.who) ? s.who : [];
          const faces = who.length ? `<div class="faces" aria-hidden="true">${who.map(w => w.id ? badgeById(w.id, w.product, w.avatar) : productBadge(w.product, w.avatar)).join('')}${s.whoTotal > who.length ? `<span class="faces-more">+${s.whoTotal - who.length}</span>` : ''}</div>` : '';
          const link = s.vanity ? ` · <a href="https://discord.gg/${esc(s.vanity)}" target="_blank" rel="noopener">discord.gg/${esc(s.vanity)}</a>` : '';
          return `<div class="list-row">
            ${srvIco}
            <div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">${esc(botsLabel)}${link}</div></div>
            ${faces}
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
          ${e.subId ? badgeById(e.subId, e.product) : productBadge('Manager', S.brandAvatar)}
          <span class="pill danger">${esc(e.source || 'erreur')}</span>
          <b>${esc(e.subId ? `Bot n°${e.subId}` : 'Manager')}</b>${e.name || e.product ? `<span>${esc([e.name, e.product].filter(Boolean).join(' · '))}</span>` : ''}
          <span class="err-at">${esc(fmtAgo(e.at))}</span>
          ${S.me && S.me.isOwner && e.subId ? `<button class="btn ghost small" data-act="detail" data-id="${esc(e.subId)}">Voir le bot</button>` : ''}
        </div>
        <div class="err-msg">${esc(e.message)}</div>
        ${e.stack ? `<details><summary>Détails techniques</summary><pre>${esc(e.stack)}</pre></details>` : ''}
      </div>`).join('')}</div>`;
  }

  function ticketsHtml() {
    if (!S.tickets) return `<div class="empty">Chargement des tickets…</div>`;
    const T = S.ticket;
    const list = S.tickets.length ? `<div class="list">${S.tickets.map(t => `
        <button type="button" class="list-row" data-action="ticket-open" data-id="${esc(t.channelId)}" ${T?.ticket?.channelId === t.channelId ? 'aria-current="true"' : ''} style="text-align:left;width:100%;cursor:pointer">
          <div class="list-main">
            <div class="list-name">${esc(t.title || t.type)} <span class="muted small">n°${esc(t.id)}</span></div>
            <div class="list-sub">${esc(t.type)}, ouvert par ${esc(t.user)} ${esc(fmtAgo(t.createdAt))}${t.claimedBy ? `, pris par ${esc(t.claimedBy)}` : ''}</div>
          </div>
        </button>`).join('')}</div>`
      : `<div class="empty"><b>Aucun ticket ouvert</b>Les tickets ouverts sur ton serveur de support apparaîtront ici.</div>`;
    const conv = !T ? '' : `
      <div class="card">
        <h3 class="card-title">${esc(T.ticket?.title || 'Ticket')} <span class="muted small">n°${esc(T.ticket?.id || '')}</span></h3>
        <div class="list" style="max-height:420px;overflow:auto">${(T.messages || []).map(m => `
          <div class="list-row" style="align-items:flex-start"><div class="list-main">
            <div class="list-name">${esc(m.author)}${m.bot ? ' <span class="muted small">bot</span>' : ''} <span class="muted small">${esc(fmtAgo(m.at))}</span></div>
            <div class="list-sub" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.text || '…')}</div>
          </div></div>`).join('') || '<div class="empty">Pas encore de message.</div>'}</div>
        <form data-form="ticket-reply" style="margin-top:12px;display:flex;flex-direction:column;gap:8px">
          <label class="field" style="margin:0"><textarea name="text" rows="3" maxlength="1800" placeholder="Ta réponse, envoyée par le bot avec ton nom" aria-label="Ta réponse"></textarea></label>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="btn danger" data-action="ticket-close">Fermer le ticket</button>
            <button class="btn primary">Envoyer</button>
          </div>
        </form>
      </div>`;
    return `<div class="cols"><div class="card"><h3 class="card-title">Tickets ouverts <span class="muted small">(${S.tickets.length})</span></h3>${list}</div>${conv}</div>`;
  }

  async function loadTickets(openId) {
    try {
      S.tickets = (await api('/api/tickets')).tickets || [];
      const id = openId || S.ticket?.ticket?.channelId;
      S.ticket = id && S.tickets.some(t => t.channelId === id) ? await api('/api/tickets?id=' + encodeURIComponent(id)) : null;
      if (S.view === 'tickets') renderContent();
    } catch (e) { toast(e.message, 'error'); }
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
      for (const e of list.items || []) botAll.push({ ...e, source: `Bot n°${list.subId} · ${list.name}`, subId: list.subId, canRemove: false });
    }
    const all = globalAll.concat(botAll);
    const items = all.filter(match);
    const rows = items.length
      ? `<div class="list">${items.map(e => `
          <div class="list-row">
            ${e.subId ? badgeById(e.subId, 'Blacklist') : `<div class="srv-ico">${ICONS.blacklist}</div>`}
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
        ${e.subId ? badgeById(e.subId, e.product) : productBadge('Manager', S.brandAvatar)}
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

  function can(right) { return Boolean(S.me?.team?.includes(right)); }

  function teamHtml() {
    if (!S.me?.isOwner || S.me.clientMode) return '';
    const d = S.team;
    if (!d) return `<div class="card"><h3 class="card-title">Équipe</h3><div class="empty">Chargement…</div></div>`;
    const R = d.rights || {};
    const rows = (d.members || []).map(m => `
      <div class="list-row"><div class="list-main">
        <div class="list-name">${esc(m.name)} <span class="muted small">${esc(m.id)}</span></div>
        <div class="list-sub">${m.rights.map(r => esc(R[r] || r)).join(', ')}${m.folders?.length ? ` <span class="muted small">(${m.folders.map(esc).join(', ')})</span>` : ''}</div>
      </div><div class="list-side"><button class="btn small" data-action="team-edit" data-id="${esc(m.id)}">Modifier</button><button class="btn small danger" data-action="team-remove" data-id="${esc(m.id)}">Retirer</button></div></div>`).join('');
    const edit = (d.members || []).find(m => m.id === S.teamEdit);
    return `
      <div class="card">
        <h3 class="card-title">Équipe</h3>
        <p class="hint">Donne à quelqu’un une partie des droits d’owner. Jamais le manager, la maintenance, la suppression ou la prolongation des bots. Pour les fichiers, seulement les dossiers de bots que tu coches.</p>
        ${rows ? `<div class="list">${rows}</div>` : '<div class="empty">Personne dans l’équipe pour l’instant.</div>'}
        <form data-form="team" style="margin-top:14px;display:flex;flex-direction:column;gap:10px">
          <label class="field"><span>Identifiant Discord</span><input name="userId" inputmode="numeric" maxlength="20" value="${esc(edit?.id || '')}" placeholder="Ex. 123456789012345678"></label>
          ${Object.entries(R).map(([k, label]) => `<label class="check"><input type="checkbox" name="r" value="${esc(k)}" ${edit?.rights.includes(k) ? 'checked' : ''}> ${esc(label)}</label>`).join('')}
          ${(d.folders || []).length ? `<div class="field"><span>Dossiers de bots modifiables (droit Fichiers)</span><div class="checks">${d.folders.map(f => `<label class="check"><input type="checkbox" name="f" value="${esc(f)}" ${edit?.folders?.includes(f) ? 'checked' : ''}> ${esc(f)}</label>`).join('')}</div></div>` : ''}
          <div><button class="btn primary">${edit ? 'Enregistrer' : 'Ajouter à l’équipe'}</button></div>
        </form>
      </div>`;
  }

  async function loadTeam() {
    try { S.team = await api('/api/team'); if (S.view === 'account') renderContent(); } catch (e) { toast(e.message, 'error'); }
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
          <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">${viewSwitchBtn(false)}<button class="btn ghost" data-action="logout">Se déconnecter</button><button class="btn ghost danger" data-action="logout-all">Déconnecter tous mes appareils</button></div>
        </div>
        <div class="kv" style="margin-top:16px">
          <div class="mini"><span>ID Discord</span><b>${esc(me.id)}</b></div>
          <div class="mini"><span>Rôle</span><b>${me.isOwner ? 'Owner : voit et gère tous les bots' : me.team?.length ? 'Équipe : ' + me.team.length + ' droit(s) donné(s) par un owner' : 'Client : voit et gère ses bots'}</b></div>
          <div class="mini"><span>Connexion</span><b>Via Discord</b></div>
        </div>
        <p class="hint" style="margin:12px 0 0">Pour renouveler un bot : <code>/renewbot</code> sur Discord${me.isOwner ? ' ou « Prolonger l’abonnement » dans « Gérer »' : ''}. Ne partage jamais le token d’un bot.</p>
      </div>
      ${alertsHtml()}
      ${teamHtml()}`;
  }

  // Alertes en message privé Discord, pour le téléphone.
  function alertsHtml() {
    const p = S.alerts;
    if (!p) { loadAlerts(); return '<div class="card muted" id="alerts-card">Chargement des alertes…</div>'; }
    const line = (key, label) => `<label class="field switch-row"><span class="f-label">${label}</span><input type="checkbox" class="switch" data-alert="${key}" ${p[key] ? 'checked' : ''}></label>`;
    return `<div class="card" id="alerts-card"><h3 class="card-title">Alertes sur ton téléphone</h3>
      <p class="hint">Le bot t’écrit en message privé sur Discord. Ça marche même quand ton ordinateur est éteint.</p>
      <div class="stack">${line('down', 'Un bot est tombé et ne redémarre pas tout seul')}${line('back', 'Il est revenu en ligne')}</div>
      <div class="form-actions"><button class="btn small" type="button" data-action="alert-test">M’envoyer un essai</button></div>
      <p class="hint">Si Discord est ouvert sur ton ordinateur, le téléphone peut rester muet : règle-le dans Discord, Notifications, « Délai d’inactivité ».</p></div>`;
  }
  async function loadAlerts() {
    try { S.alerts = await api('/api/alerts'); } catch { return; }
    const el = document.getElementById('alerts-card');
    if (el) el.outerHTML = alertsHtml();
  }

  // Durée courte : « 3 j 4 h », « 2 h 10 min », « 5 min ».
  const duration = (ms) => {
    const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, min = Math.floor(ms / 60000) % 60;
    return d ? `${d} j ${h} h` : h ? `${h} h ${min} min` : `${min} min`;
  };

  // Recherche globale : sur les pages sans recherche à elles, on cherche partout (pages, bots, serveurs).
  function globalSearchHtml(q) {
    const low = q.toLowerCase();
    const pages = [['overview', 'Accueil'], ['bots', 'Bots'], ['servers', 'Serveurs'], ['errors', 'Erreurs'], ['monitor', 'Performances'], ['audit', 'Historique'], ['account', 'Mon compte'],
      ...(S.me.isOwner || can('tickets') ? [['tickets', 'Tickets']] : []), ...(S.me.isOwner || can('blacklist') ? [['blacklist', 'Blacklist']] : []), ...(S.me.isOwner || can('sales') ? [['sales', 'Ventes']] : []),
      ...(S.me.isOwner ? [['manager', 'Manager'], ['live', 'En direct']] : [])].filter(([, l]) => l.toLowerCase().includes(low));
    const bots = (S.bots || []).filter(b => [b.name, b.product, b.id, b.tag, b.owner && b.owner.username].filter(Boolean).join(' ').toLowerCase().includes(low)).slice(0, 12);
    const servers = ((S.servers && S.servers.servers) || []).filter(s => String(s.name || '').toLowerCase().includes(low)).slice(0, 12);
    const row = (href, title, sub) => `<a class="card" style="display:block;padding:12px 16px;margin-bottom:8px;text-decoration:none;color:inherit" href="${esc(href)}"><b>${esc(title)}</b>${sub ? `<div class="muted" style="font-size:13px">${esc(sub)}</div>` : ''}</a>`;
    const block = (title, items) => items.length ? `<h2 style="margin:18px 0 10px">${esc(title)}</h2>${items.join('')}` : '';
    const html = block('Pages', pages.map(([id, l]) => row(`#/${id}`, l, ''))) +
      block('Bots', bots.map(b => row(`#/bot/${b.id}/apercu`, b.name || b.product, [b.product, b.owner && b.owner.username].filter(Boolean).join(', ')))) +
      block('Serveurs', servers.map(s => row('#/servers', s.name, Array.isArray(s.bots) ? s.bots.map(b => (typeof b === 'object' ? b.name : b)).filter(Boolean).join(', ') : '')));
    return `<div class="global-search">${html || `<p class="muted">Rien ne correspond à « ${esc(q)} ».</p>`}</div>`;
  }

  // Créateur de messages : on écrit à gauche, l'aperçu façon Discord se met à jour à droite.
  function mkPreview() {
    const m = S.mk || {};
    const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/^-# (.*)$/gm, '<small style="opacity:.7">$1</small>').replace(/^## (.*)$/gm, '<b style="font-size:1.15em">$1</b>').replace(/\n/g, '<br>');
    const color = /^#[0-9a-f]{6}$/i.test(m.color || '') ? m.color : '#5865F2';
    if (!m.title && !m.text && !m.image) return '<p class="muted">L’aperçu apparaît ici dès que tu écris.</p>';
    if (m.plain) return `<div style="background:#313338;color:#dbdee1;border-radius:8px;padding:12px 14px;font-family:system-ui,sans-serif;line-height:1.4">
      ${m.title ? `<div style="font-size:1.25em;font-weight:700;color:#fff">${esc(m.title)}</div>` : ''}${m.text ? `<div>${md(m.text)}</div>` : ''}
      ${m.image && /^https:\/\//.test(m.image) ? `<img src="${esc(m.image)}" alt="" style="max-width:100%;border-radius:6px;margin-top:8px">` : ''}
      ${m.label ? `<div style="margin-top:8px"><span style="display:inline-block;background:#4e5058;color:#fff;border-radius:4px;padding:6px 14px">${esc(m.label)}</span></div>` : ''}</div>`;
    return `<div style="background:#2b2d31;color:#dbdee1;border-radius:8px;border-left:4px solid ${color};padding:14px 16px;font-family:system-ui,sans-serif;line-height:1.4">
      ${m.title ? `<div style="font-size:1.25em;font-weight:700;color:#fff">${esc(m.title)}</div>` : ''}
      ${m.title && (m.text || m.image) ? '<hr style="border:0;border-top:1px solid #3f4147;margin:10px 0">' : ''}
      ${m.text ? `<div>${md(m.text)}</div>` : ''}
      ${m.image && /^https:\/\//.test(m.image) ? `<img src="${esc(m.image)}" alt="" style="max-width:100%;border-radius:6px;margin-top:10px">` : ''}
      ${m.label ? `<div style="margin-top:10px"><span style="display:inline-block;background:#4e5058;color:#fff;border-radius:4px;padding:6px 14px">${esc(m.label)}</span></div>` : ''}
    </div>`;
  }
  async function loadMk() {
    try { S.mkData = await api('/api/messages'); } catch { S.mkData = { templates: [], queue: [] }; }
    if (S.view === 'createur') renderContent();
  }
  function mkFields() { const m = S.mk || {}; return { title: m.title, text: m.text, color: m.color, image: m.image, label: m.label, link: m.link, plain: !!m.plain }; }
  function mkExtrasHtml() {
    const d = S.mkData || { templates: [], queue: [] };
    const tpl = d.templates || [], q = d.queue || [];
    const botName = id => { const b = (S.bots || []).find(x => Number(x.id) === Number(id)); return b ? (b.name || b.product) : `Bot n°${id}`; };
    return `<div class="card" style="padding:18px">
        <h2 style="margin:0 0 10px">Modèles</h2>
        ${tpl.length ? tpl.map(t => `<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><span style="flex:1">${esc(t.name)}</span><button class="btn small" data-action="mk-tpl-use" data-name="${esc(t.name)}">Utiliser</button><button class="btn small ghost" data-action="mk-tpl-del" data-name="${esc(t.name)}">Supprimer</button></div>`).join('') : '<p class="muted">Aucun modèle. Écris un message puis enregistre-le ici.</p>'}
        <div class="inline-form" style="margin-top:8px"><input id="mk-tpl-name" maxlength="60" placeholder="Nom du modèle" aria-label="Nom du modèle"><button class="btn small" data-action="mk-tpl-save">Enregistrer le message actuel</button></div>
      </div>
      <div class="card" style="padding:18px">
        <h2 style="margin:0 0 10px">Messages programmés</h2>
        ${q.length ? q.map(x => `<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><span style="flex:1"><b>${esc(new Date(x.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }))}</b> · ${esc(botName(x.subId))} · #${esc(x.channelName || '')}<br><span class="muted">${esc(x.title || '')}</span></span><button class="btn small ghost" data-action="mk-cancel" data-id="${esc(x.id)}">Annuler</button></div>`).join('') : '<p class="muted">Rien de programmé.</p>'}
      </div>`;
  }
  function createurHtml() {
    const m = (S.mk ||= { bot: '', guild: '', channel: '', title: '', text: '', color: '#5865F2', image: '', label: '', link: '', guilds: [], channels: [] });
    const bots = (S.bots || []).filter(b => b.state === 'online');
    const opt = (v, l, sel) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`;
    return `<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px">
      <div class="card" style="padding:18px">
        <form data-form="mk-send" style="display:flex;flex-direction:column;gap:10px">
          <div class="field"><label for="mk-bot">Bot</label><select id="mk-bot" data-mk-pick="bot" required><option value="">Choisis un bot en ligne</option>${bots.map(b => opt(b.id, b.name || b.product, m.bot)).join('')}</select></div>
          <div class="field"><label for="mk-guild">Serveur</label><select id="mk-guild" data-mk-pick="guild" required ${m.guilds.length ? '' : 'disabled'}><option value="">Choisis un serveur</option>${m.guilds.map(g => opt(g.id, g.name, m.guild)).join('')}</select></div>
          <div class="field"><label for="mk-channel">Salon</label><select id="mk-channel" data-mk-pick="channel" required ${m.channels.length ? '' : 'disabled'}><option value="">Choisis un salon</option>${m.channels.map(c => opt(c.id, '#' + c.name, m.channel)).join('')}</select></div>
          <div class="field"><label for="mk-title">Titre</label><input id="mk-title" data-mk="title" maxlength="200" value="${esc(m.title)}"></div>
          <div class="field"><label for="mk-text">Texte</label><textarea id="mk-text" data-mk="text" rows="6" maxlength="3800" placeholder="**gras**, *italique*, -# petit texte">${esc(m.text)}</textarea></div>
          <div class="field"><label for="mk-color">Couleur</label><input id="mk-color" data-mk="color" type="color" value="${esc(m.color)}"></div>
          <div class="field"><label for="mk-image">Image (lien https)</label><input id="mk-image" data-mk="image" value="${esc(m.image)}" placeholder="https://…"></div>
          <div class="field"><label for="mk-label">Bouton lien (facultatif)</label><input id="mk-label" data-mk="label" maxlength="80" value="${esc(m.label)}" placeholder="Texte du bouton"><input data-mk="link" value="${esc(m.link)}" placeholder="https://…" style="margin-top:6px" aria-label="Lien du bouton"></div>
          <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-mk-check="plain" ${m.plain ? 'checked' : ''}> Sans container (texte et image classiques)</label>
          <div class="field"><label for="mk-at">Programmer (facultatif)</label><input id="mk-at" data-mk="at" type="datetime-local" value="${esc(m.at || '')}"></div>
          <button class="btn" type="submit">${m.at ? 'Programmer' : 'Envoyer'}</button>
        </form>
      </div>
      <div class="card" style="padding:18px"><h2 style="margin:0 0 12px">Aperçu</h2><div id="mk-preview">${mkPreview()}</div></div>
      ${mkExtrasHtml()}
    </div>`;
  }

  function contentHtml() {
    if (S.search.trim() && !['bots', 'servers', 'errors', 'blacklist', 'audit', 'files'].includes(S.view)) return globalSearchHtml(S.search.trim());
    if (APP && APP.views[S.view]) return APP.views[S.view]();
    if (S.view === 'overview') return overviewHtml();
    if (S.view === 'live') return liveHtml();
    if (S.view === 'sales') return salesHtml();
    if (S.view === 'manager') return managerHtml();
    if (S.view === 'bots') return botsHtml();
    if (S.view === 'servers') return serversHtml();
    if (S.view === 'errors') return errorsHtml();
    if (S.view === 'blacklist') return blacklistHtml();
    if (S.view === 'tickets') return ticketsHtml();
    if (S.view === 'createur') return createurHtml();
    if (S.view === 'audit') return auditHtml();
    if (S.view === 'monitor') return monitorHtml();
    if (S.view === 'bot') return botPageHtml();
    if (S.view === 'files') return filesHtml();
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
      ...(me.isOwner || can('blacklist') ? [['blacklist', 'Blacklist']] : []),
      ...(me.isOwner || can('tickets') ? [['tickets', 'Tickets']] : []),
      ...(me.files ? [['files', 'Fichiers']] : []),
      ...(me.isOwner || can('sales') ? [['sales', 'Ventes']] : []),
      ...(me.isOwner ? [['manager', 'Manager'], ['live', 'En direct']] : []),
      ['createur', 'Messages'],
      ['monitor', 'Performances'],
      ['audit', 'Historique'],
      ['account', 'Mon compte'],
    ];
    const navIcons = {overview: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z',bots: 'M5 8h14v11H5zM12 8V4M9 13h.01M15 13h.01',servers: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',errors: 'M12 3l10 18H2zM12 10v5M12 18h.01',blacklist: 'M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12',tickets: 'M4 6h16v12H4zM4 7l8 6 8-6',files: 'M3 6h7l2 3h9v10H3z',sales: 'M4 20V10M10 20V4M16 20v-7M21 20H3',manager: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',live: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.6-7 12.4-7 13 0M16 4.5a3.5 3.5 0 010 6M18 14c2.2.8 3.3 3 3.5 6',createur: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',monitor: 'M3 12h4l3-8 4 16 3-8h4', audit: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l4 2',account: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-8 15-8 16 0'};
    const navHtml = views.map(([id, label]) => `<button type="button" class="nav-item" data-view="${id}" ${S.view === id || (S.view === 'bot' && id === 'bots') ? 'aria-current="page"' : ''}><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${navIcons[id]}"/></svg>${label}</button>`).join('');
    return `
      <div class="layout" data-view="${esc(S.view)}">
        <div class="menu-scrim" data-action="menu-close" aria-hidden="true"></div>
        <aside class="sidebar" id="side-menu">
          <div class="sheet-grip" aria-hidden="true"></div>
          <div class="brand-row">
            ${S.brandAvatar ? productBadge('Manager', S.brandAvatar) : `<div class="brand-logo">${esc(initialOf(S.brand))}</div>`}
            <div><div class="brand-name">${esc(S.brand)}</div><div class="brand-sub">Panneau de gestion</div></div>
          </div>
          <nav class="nav" aria-label="Pages">${navHtml}</nav>
          <div class="side-foot">
            <div class="user-card">
              <img class="avatar" src="${esc(me.avatar)}" alt="">
              <div class="user-meta"><div class="user-name">${esc(me.globalName || me.username)}</div><div class="user-role ${me.isOwner ? 'owner' : ''}">${me.isOwner ? 'Owner' : (me.clientMode ? 'Mode client' : 'Client')}</div></div>
            </div>
            ${themeSwitchHtml()}
            ${motionSwitchHtml()}
            ${langSwitchHtml()}
            ${viewSwitchBtn(true)}
            <button class="btn ghost small" data-action="logout">Se déconnecter</button>
          </div>
        </aside>
        <main class="main">
          <header class="topbar">
            <div class="topbar-title">${S.view === 'bot' && S.detail ? productBadge(S.detail.product, S.detail.avatar, S.detail.state) : ''}<h1>${esc(viewTitle())}</h1></div>
            <div class="topbar-tools">
              <div class="search"><span>${ICONS.search}</span><input id="search" type="search" placeholder="Rechercher…" aria-label="Rechercher" value="${esc(S.search)}" autocomplete="off"></div>
              <button class="btn ghost" data-action="refresh">${ICONS.refresh}Actualiser</button>
            </div>
          </header>
          ${me.clientMode ? `<div class="view-banner"><span><b>Mode client</b> : tu vois seulement tes bots, avec les droits d’un client.</span><button class="btn small" data-action="view-owner">Revenir en mode owner</button></div>` : ''}
          ${motionBarHtml()}
          <section id="content" class="content">${contentHtml()}</section>
        </main>
        <nav class="tabbar" aria-label="Pages principales">${tabbarHtml(views, navIcons)}</nav>
      </div>`;
  }

  // Téléphone : quatre pages sous le pouce, le reste dans « Plus ».
  function tabbarHtml(views, icons) {
    const main = ['overview', 'bots', S.me.isOwner ? 'sales' : 'servers'];
    const cur = S.view === 'bot' ? 'bots' : S.view === 'manager' ? 'manager' : S.view;
    const ico = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
    const short = { overview: 'Accueil', bots: S.me.isOwner ? 'Bots' : 'Mes bots', sales: 'Ventes', servers: 'Serveurs' };
    return main.map(id => `<button type="button" class="tb-item" data-view="${id}" ${cur === id ? 'aria-current="page"' : ''}>${ico(icons[id])}<span>${short[id]}</span></button>`).join('')
      + `<button type="button" class="tb-item" data-action="menu" aria-controls="side-menu" aria-expanded="false" ${main.includes(cur) ? '' : 'aria-current="page"'}>${ico('M4 7h16M4 12h16M4 17h16')}<span>Plus</span></button>`;
  }

  function setMenu(open) {
    document.documentElement.classList.toggle('menu-open', open);
    const b = document.querySelector('[data-action="menu"]');
    if (b) b.setAttribute('aria-expanded', String(open));
  }

  function render() {
    setMenu(false);
    if (!S.me) {
      app.innerHTML = APP ? APP.login() : loginHtml();
      return;
    }
    app.innerHTML = APP ? APP.shell() : shellHtml();
    if (APP) APP.drawn();
    if (S.view === 'bot' || S.view === 'manager') { collect(true); collect(); showTab(); }
  }

  function renderContent() {
    const el = document.getElementById('content');
    if (el) el.innerHTML = contentHtml();
    if (APP) APP.drawn();
  }

  const toTop = () => (APP ? APP.toTop() : window.scrollTo(0, 0));

  // ---------------------------------- modales ----------------------------------

  // ---------------------------------- page d'un bot ----------------------------------

  function tabsOf(d) {
    return [
      ['apercu', 'Aperçu'],
      ...(d.guildSettings ? [['reglages', 'Réglages']] : []),
      ...(d.botSettings ? [['config', 'Configuration']] : []),
      ...(d.stats ? [['stats', 'Statistiques']] : []),
      ['perf', 'Performances'],
      ['erreurs', 'Erreurs'],
      ...(S.me && S.me.isOwner && d.stats ? [['debug', 'Débogage']] : []),
    ];
  }

  const hashOf = p => (p.id === 'manager' ? `#/manager${p.section ? `/${p.section}` : ''}` : `#/bot/${p.id}/${p.tab}${p.gid ? `/${p.gid}${p.section ? `/${p.section}` : ''}` : (p.section ? `/-/${p.section}` : '')}`);

  // Photo du serveur, ou sa première lettre.
  function serverIcon(s) {
    return `<span class="srv-ico" data-letter="${esc(initialOf(s.name))}">${s.icon ? `<img src="${esc(s.icon)}" alt="" loading="lazy">` : esc(initialOf(s.name))}</span>`;
  }

  function serverPicker(d, gid) {
    const list = d.servers || [];
    if (!list.length) return '';
    const cur = list.find(s => s.id === gid) || list[0];
    return `<label class="srv-pick">${serverIcon(cur)}<span>Serveur</span><select class="filter-select" data-server-pick aria-label="Choisir un serveur">${list.map(s => `<option value="${esc(s.id)}" ${s.id === gid ? 'selected' : ''}>${esc(s.name)} (${fmtCount(s.members)} membres)</option>`).join('')}</select></label>`;
  }

  function noServer(d) {
    return `<div class="empty"><b>Aucun serveur à régler</b>${d.online ? 'Invite d’abord le bot sur un serveur.' : 'Démarre le bot pour voir ses serveurs et leurs réglages.'}</div>`;
  }

  function botPageHtml() {
    const d = S.detail;
    const p = S.page;
    if (!d || Number(d.id) !== Number(p.id)) return `<div class="empty">Chargement du bot…</div>`;
    const blocked = ['suspended', 'expired', 'no_token', 'retired'].includes(d.state);
    const online = d.state === 'online' || d.state === 'starting';
    const busy = Boolean(S.busy[d.id]);
    const tabs = tabsOf(d).map(([id, label]) => `<a class="tab" href="${esc(hashOf({ id: d.id, tab: id, gid: ['reglages', 'stats'].includes(id) ? p.gid : null }))}" ${p.tab === id ? 'aria-current="page"' : ''}>${label}</a>`).join('');
    const body = p.tab === 'reglages' || p.tab === 'config' ? settingsHtml() : p.tab === 'stats' ? statsPageHtml() : p.tab === 'perf' ? botPerfHtml() : p.tab === 'erreurs' ? botErrorsHtml(d) : p.tab === 'debug' ? debugHtml() : botOverviewHtml(d);
    return `
      <a class="back-link" href="#/bots">Retour aux bots</a>
      <div class="hero-card bot-hero">
        <div class="bot-head">
          ${productBadge(d.product, d.avatar, d.state)}
          <div class="bot-title"><h2>${esc(d.name || d.product)}</h2><div class="sub">${esc(d.product)}, bot n°${esc(d.id)}${d.tag ? `, ${esc(d.tag)}` : ''}</div></div>
          ${statePill(d.state)}
        </div>
        <div class="hero-actions">
          ${online
            ? `<button class="btn" type="button" data-act="restart" data-id="${esc(d.id)}" ${blocked || busy ? 'disabled' : ''}>Redémarrer</button><button class="btn danger" type="button" data-act="stop" data-id="${esc(d.id)}" ${busy ? 'disabled' : ''}>Arrêter</button>`
            : `<button class="btn primary" type="button" data-act="start" data-id="${esc(d.id)}" ${blocked || busy ? 'disabled' : ''}>Démarrer</button>`}
          ${d.invite ? `<a class="btn" href="${esc(d.invite)}" target="_blank" rel="noopener">Inviter le bot</a>` : ''}
        </div>
      </div>
      ${d.suspended ? `<div class="setup-box"><b>Bot suspendu.</b> ${esc(d.suspendedReason || 'Contacte le support.')}</div>` : ''}
      ${d.state === 'retired' ? '<div class="setup-box"><b>Ce bot n’est plus proposé.</b> Ses données sont gardées.</div>' : ''}
      <nav class="tabs" aria-label="Pages du bot">${tabs}</nav>
      <div id="bot-body">${body}</div>`;
  }

  function botErrorsHtml(d) {
    const list = d.errors || [];
    return list.length
      ? `<div class="list">${list.map(e => `<div class="err-row"><div class="err-head"><span class="pill danger">${esc(e.source || 'erreur')}</span><span>${esc(fmtAgo(e.at))}</span></div><div class="err-msg">${esc(e.message)}</div></div>`).join('')}</div>`
      : `<div class="empty"><b>Aucune erreur récente</b>Ce bot tourne sans problème connu.</div>`;
  }

  function botOverviewHtml(d) {
    const st = d.status || { text: '', type: 'Playing', presence: 'online' };
    const typeOpts = STATUS_TYPES.map(([v, l]) => `<option value="${esc(v)}" ${v === st.type ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const presOpts = PRESENCES.map(([v, l]) => `<option value="${esc(v)}" ${v === st.presence ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const isOwner = Boolean(S.me && S.me.isOwner);
    const servers = (d.servers || []).length
      ? `<div class="list">${d.servers.map(s => `<div class="list-row">${serverIcon(s)}<div class="list-main"><div class="list-name">${esc(s.name)}</div><div class="list-sub">${fmtCount(s.members)} membres</div></div>
          ${d.stats ? `<a class="btn small ghost" href="${esc(hashOf({ id: d.id, tab: 'stats', gid: s.id }))}">Statistiques</a>` : ''}${d.guildSettings ? `<a class="btn small" href="${esc(hashOf({ id: d.id, tab: 'reglages', gid: s.id }))}">Régler</a>` : ''}</div>`).join('')}</div>`
      : `<p class="hint">${d.online ? "Ce bot n'est dans aucun serveur." : 'Le bot doit être en ligne pour afficher ses serveurs.'}</p>`;
    return `
      <div class="kv">
        <div class="mini"><span>Propriétaire</span><b>${esc(d.owner ? (d.owner.globalName || d.owner.username || d.owner.id) : '—')}</b></div>
        <div class="mini"><span>Expire le</span><b>${d.expired ? 'Expiré' : esc(fmtDate(d.expiresAt))}${!d.expired && d.remainingMs != null ? ` (${esc(fmtRemaining(d.remainingMs))})` : ''}</b></div>
        <div class="mini"><span>Serveurs</span><b>${d.online && d.guilds != null ? fmtNum(d.guilds) : '—'}</b></div>
        <div class="mini"><span>Token</span><b>${d.hasToken ? 'Enregistré' : 'Manquant'}</b></div>
      </div>
      <div class="cols">
        <div class="card"><h3 class="card-title">Serveurs</h3>${servers}</div>
        <div class="card"><h3 class="card-title">Identité</h3>
          <form data-form="rename" data-id="${esc(d.id)}">
            <div class="field"><label for="bn">Nom du bot sur le panneau</label><div class="inline-form"><input id="bn" name="name" maxlength="40" value="${esc(d.name || '')}" placeholder="${esc(d.product)}" required><button class="btn small" type="submit">Renommer</button></div></div>
          </form>
          <form data-form="status" data-id="${esc(d.id)}">
            <div class="field"><label for="bst">Statut affiché dans Discord</label><input id="bst" name="text" maxlength="128" value="${esc(st.text || '')}" placeholder="+help"></div>
            <div class="form-row">
              <div class="field"><label for="bty">Type</label><select id="bty" name="type">${typeOpts}</select></div>
              <div class="field"><label for="bpr">Disponibilité</label><select id="bpr" name="presence">${presOpts}</select></div>
            </div>
            <div class="form-actions"><button class="btn small" type="button" data-action="token-open">Changer le token</button><button class="btn primary small" type="submit">Enregistrer le statut</button></div>
          </form>
        </div>
      </div>
      ${d.sharedWithMe ? `<p class="hint">Ce bot t’a été partagé par ${esc(d.owner?.globalName || d.owner?.username || 'son propriétaire')}. Tu peux le gérer, mais pas changer son token.</p>` : ''}
      ${d.canShare ? `<div class="card"><h3 class="card-title">Partager l’accès</h3>
        <p class="hint">Un ami peut gérer ce bot sur le panel avec son compte Discord (démarrer, régler, voir les erreurs). Il ne peut pas changer le token ni le partager. 5 personnes au plus.</p>
        ${(d.shared || []).length ? `<div class="list">${d.shared.map(u => `<div class="list-row"><div class="list-main"><div class="list-name">${esc(u.name)} <span class="muted small">${esc(u.id)}</span></div></div><div class="list-side"><button class="btn small danger" data-action="share-remove" data-id="${esc(d.id)}" data-user="${esc(u.id)}">Retirer</button></div></div>`).join('')}</div>` : ''}
        <form data-form="share" data-id="${esc(d.id)}" style="margin-top:10px"><div class="field"><label for="shu">Identifiant Discord de ton ami</label><div class="inline-form"><input id="shu" name="userId" inputmode="numeric" maxlength="20" placeholder="Ex. 123456789012345678" required><button class="btn small" type="submit">Partager</button></div></div></form>
      </div>` : ''}
      ${isOwner ? `<div class="card"><h3 class="card-title">Options owner</h3>
        <div class="owner-tools">
          <div class="tool-block"><div class="tool-title">Prolonger l'abonnement</div>
            <form data-form="extend" data-id="${esc(d.id)}" class="inline-form"><select name="days" aria-label="Nombre de jours" required>${[1, 7, 30, 90, 180, 365].map(n => `<option value="${n}" ${n === 30 ? 'selected' : ''}>${n} jour${n > 1 ? 's' : ''}</option>`).join('')}</select><button class="btn small" type="submit">Ajouter</button></form></div>
          <div class="tool-block"><div class="tool-title">${d.suspended ? 'Bot suspendu' : 'Suspendre le bot'}</div>
            ${d.suspended ? `<button class="btn small primary" type="button" data-act="unsuspend" data-id="${esc(d.id)}">Réactiver le bot</button>` : `<form data-form="suspend" data-id="${esc(d.id)}" class="inline-form"><input name="reason" maxlength="300" placeholder="Raison (facultatif)" aria-label="Raison"><button class="btn small danger" type="submit">Suspendre</button></form>`}</div>
          <div class="tool-block danger-zone"><div class="tool-title">Supprimer le bot</div><div class="muted small">Définitif : le bot est arrêté et son abonnement est supprimé.</div><button class="btn small danger" type="button" data-action="ask-delete">Supprimer le bot</button></div>
        </div></div>` : d.state === 'retired' ? '' : '<p class="hint">Pour renouveler ce bot, utilise <code>/renewbot</code> sur Discord.</p>'}
      ${d.code ? `<div class="card code-card"><div class="code-info"><h3>Code de récupération</h3><p>Garde-le pour toi. Il te rend ton bot si ton compte Discord est banni, avec <code>/recupbot</code>.</p></div>
        <div class="code-side"><ink-code tabindex="0" role="button" aria-label="Voir le code de récupération" data-code="${esc(d.code)}"></ink-code><button class="btn small" type="button" data-action="copy-code">Copier</button></div></div>` : ''}`;
  }

  // ---------------------------------- réglages (schéma envoyé par le serveur) ----------------------------------

  const CH_ICON = { 2: '🔊 ', 13: '🔊 ', 4: '📁 ' };
  const chLabel = c => `${CH_ICON[c.type] || '#'}${c.name}`;

  function optionsHtml(list, value, empty) {
    return (empty ? [['', empty]] : []).concat(list).map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
  }

  // Choix de plusieurs rôles ou salons : des étiquettes, et un menu pour en ajouter.
  function picksHtml(list, value, label, locked) {
    const set = new Set((value || []).map(String));
    const names = new Map(list);
    const chips = [...set].filter(id => names.has(id)).map(id => chipHtml(id, names.get(id))).join('');
    return `<div class="picks${locked ? ' locked' : ''}"><div class="chips">${chips}</div><select data-pick ${locked ? 'hidden' : ''} aria-label="Ajouter : ${esc(label)}"><option value="">Ajouter…</option>${list.map(([v, l]) => `<option value="${esc(v)}" ${set.has(v) ? 'hidden' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  }
  const chipHtml = (id, name) => `<span class="chip" data-id="${esc(id)}">${esc(name)}<button type="button" data-action="chip-del" aria-label="Retirer ${esc(name)}">${ICONS.close}</button></span>`;

  function fieldHtml(f, value, c, sub) {
    const dis = f.readOnly ? 'disabled' : '';
    const attr = `${sub ? 'data-sub' : 'data-field'}="${esc(f.key)}" data-type="${esc(f.type)}"`;
    const hint = f.readOnly ? (f.lockHint || 'Réservé aux owners.') : (f.hint || '');
    const wrap = (inner, full, tag) => `<${tag || 'label'} class="field${full ? ' full' : ''}" ${attr}><span class="f-label">${esc(f.label)}</span>${inner}${hint ? `<span class="muted small">${esc(hint)}</span>` : ''}</${tag || 'label'}>`;
    const channels = () => ((c.channels && c.channels[f.source || 'text']) || []).map(x => [x.id, chLabel(x)]);
    const roles = keep => (c.roles || []).filter(r => !keep || r.usable || String(value) === r.id).map(x => [x.id, `@${x.name}`]);
    if (f.type === 'bool') return `<label class="field switch-row" ${attr}><span class="f-label">${esc(f.label)}</span><input type="checkbox" class="switch" ${value ? 'checked' : ''} ${dis}></label>`;
    if (f.type === 'select') return wrap(`<select ${dis}>${optionsHtml(f.options.map(o => [o.value, o.label]), value)}</select>`);
    if (f.type === 'channel') return wrap(`<select ${dis}>${optionsHtml(channels(), value, f.required ? 'Choisir…' : 'Aucun')}</select>`);
    if (f.type === 'role') return wrap(`<select ${dis}>${optionsHtml(roles(f.give), value, f.required ? 'Choisir…' : 'Aucun')}</select>`);
    if (f.type === 'roles') return wrap(picksHtml(roles(false), value, f.label), true, 'div');
    if (f.type === 'channels') return wrap(picksHtml(channels(), value, f.label), true, 'div');
    if (f.type === 'choices') return wrap(picksHtml(f.options.map(o => [o.value, o.label]), value, f.label, f.readOnly), true, 'div');
    if (f.type === 'image') {
      const src = value && (/^data:image\//.test(value) || /^https:\/\/cdn\.discordapp\.com\//.test(value)) ? value : '';
      return wrap(`<span class="img-pick ${f.shape === 'banner' ? 'wide' : ''}"><span class="img-prev">${src ? `<img src="${esc(src)}" alt="">` : ''}</span>${f.readOnly ? '' : `<span class="btn small">Choisir une image</span><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" data-image="${esc(f.shape || '')}">`}</span>`, f.shape === 'banner');
    }
    if (f.type === 'lines') return wrap(`<textarea rows="4" placeholder="${esc(f.placeholder || 'Un par ligne')}" ${dis}>${esc((value || []).join('\n'))}</textarea>${hint ? '' : '<span class="muted small">Un par ligne.</span>'}`, true);
    if (f.type === 'textarea') return wrap(`<textarea rows="4" maxlength="${esc(f.maxLength || 2000)}" placeholder="${esc(f.placeholder || '')}" ${dis}>${esc(value || '')}</textarea>`, true);
    if (f.type === 'number') return wrap(`<input type="number" ${f.decimals ? 'step="0.01"' : ''} ${f.min != null ? `min="${esc(f.min)}"` : ''} ${f.max != null ? `max="${esc(f.max)}"` : ''} value="${esc(value ?? '')}" ${dis}>`);
    if (f.type === 'color') return wrap(`<span class="color-row"><input type="color" data-color-pick aria-label="Choisir la couleur" value="${esc(/^#[0-9a-f]{6}$/i.test(value || '') ? value : '#8b7cff')}"><input data-color-text maxlength="7" value="${esc(value || '')}" placeholder="${esc(f.placeholder || 'Aucune')}"></span>`);
    if (f.type === 'secret') return wrap(`<input type="password" autocomplete="new-password" value="${esc(value || '')}" placeholder="${f.isSet ? '•••••••• (déjà rempli)' : 'Non rempli'}" ${dis}>`);
    if (f.type === 'list') {
      const items = (value || []).map(it => listItemHtml(f, it, c)).join('');
      return `<div class="field full" ${attr}><div class="li-items${f.compact ? ' compact' : ''}">${items}</div><button class="btn small" type="button" data-action="li-add">${esc(f.addLabel || 'Ajouter')}</button></div>`;
    }
    return wrap(`<input maxlength="${esc(f.maxLength || 300)}" value="${esc(value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${dis}>`);
  }

  function listItemHtml(f, item, c) {
    const fields = f.fields.map(x => fieldHtml(x, item && x.key in item ? item[x.key] : x.value, c, true)).join('');
    return `<div class="li" ${item && item._id ? `data-iid="${esc(item._id)}"` : ''}><div class="bs-grid">${fields}</div><button class="btn small ghost li-del" type="button" data-action="li-del">Retirer</button></div>`;
  }

  // Lit la valeur d'un champ affiché.
  function readField(el, f) {
    if (f.type === 'bool') return el.querySelector('input').checked;
    if (f.type === 'roles' || f.type === 'channels' || f.type === 'choices') return [...el.querySelectorAll('.chip')].map(x => x.dataset.id);
    if (f.type === 'image') { const im = el.querySelector('.img-prev img'); return im && im.src.startsWith('data:') ? im.src : ''; }
    if (f.type === 'lines') return el.querySelector('textarea').value.split('\n').map(x => x.trim()).filter(Boolean);
    if (f.type === 'color') return el.querySelector('[data-color-text]').value.trim().toLowerCase();
    if (f.type === 'list') {
      return [...el.querySelectorAll('.li')].map(li => {
        const out = li.dataset.iid ? { _id: li.dataset.iid } : {};
        for (const x of f.fields) out[x.key] = readField(li.querySelector(`[data-sub="${CSS.escape(x.key)}"]`), x);
        return out;
      });
    }
    const v = el.querySelector('input, select, textarea').value;
    if (f.type === 'number') return v === '' ? null : Number(v);
    if (f.type === 'channel' || f.type === 'role') return v || null;
    return v;
  }

  // Prépare une image avant l'envoi : redimensionnée ici, sauf les GIF pour garder l'animation.
  async function readImage(file, shape) {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('Choisis une image PNG, JPG, GIF ou WebP.');
    const raw = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Image illisible.')); r.readAsDataURL(file); });
    if (file.type === 'image/gif') {
      if (file.size > 2 * 1024 * 1024) throw new Error('Ce GIF est trop lourd, 2 Mo maximum.');
      return raw;
    }
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('Image illisible.')); img.src = raw; });
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    if (shape === 'banner') {
      const k = Math.min(1, 1360 / img.width, 1360 / img.height);
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.9);
    }
    const side = Math.min(img.width, img.height);
    c.width = c.height = Math.min(512, side);
    g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }

  const currentSection = () => S.cfg && (S.cfg.sections.find(s => s.id === S.page.section) || S.cfg.sections[0]);

  // Compare la section affichée à ce que le serveur avait envoyé et garde seulement ce qui change.
  function collect(first) {
    const sec = currentSection();
    const box = document.getElementById('sec-fields');
    if (!sec || !box) return;
    for (const f of sec.fields) {
      const el = box.querySelector(`[data-field="${CSS.escape(f.key)}"]`);
      if (!el || f.readOnly) continue;
      const v = readField(el, f);
      if (first) { if (!(f.key in S.base) && !(f.key in S.draft)) S.base[f.key] = JSON.stringify(v); continue; }
      if (JSON.stringify(v) === S.base[f.key]) delete S.draft[f.key];
      else S.draft[f.key] = v;
    }
    const n = Object.keys(S.draft).length;
    const bar = document.getElementById('save-bar');
    if (bar) {
      bar.classList.toggle('on', n > 0);
      bar.inert = n === 0;
      bar.querySelector('[data-count]').textContent = n > 1 ? `${n} réglages modifiés, pas encore enregistrés` : 'Un réglage modifié, pas encore enregistré';
    }
    document.querySelectorAll('.sec-link').forEach(a => {
      const s = S.cfg.sections.find(x => x.id === a.dataset.sec);
      a.classList.toggle('changed', Boolean(s && s.fields.some(f => f.key in S.draft)));
    });
  }

  // Éléments déjà en place (giveaways, sauvegardes…) avec leurs boutons.
  function itemsHtml(sec) {
    if (!sec.items) return '';
    if (!sec.items.length) return `<p class="hint items-empty">${esc(sec.empty || 'Rien pour l’instant.')}</p>`;
    return `<div class="list sec-items">${sec.items.map(it => `<div class="list-row">
      <div class="list-main"><div class="list-name">${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title)}</div><div class="list-sub">${esc(it.sub || '')}</div></div>
      ${(it.actions || []).map(a => `<button class="btn small" type="button" data-action="guild-action" data-gaction="${esc(a.id)}" ${a.confirm ? `data-confirm="${esc(a.confirm)}" data-label="${esc(a.label)}"` : ''}>${esc(a.label)}</button>`).join('')}
    </div>`).join('')}</div>`;
  }

  function sectionHtml(sec, c) {
    const val = f => (f.key in S.draft ? S.draft[f.key] : f.value);
    const parts = [];
    for (const f of sec.fields) {
      const prev = parts[parts.length - 1];
      if (f.row && prev && prev.row === f.row) prev.fields.push(f);
      else parts.push({ row: f.row || null, fields: [f] });
    }
    const grid = parts.map(p => (p.row
      ? `<div class="bs-row"><div class="bs-row-label">${esc(p.row)}</div><div class="bs-row-fields">${p.fields.map(f => fieldHtml(f, val(f), c)).join('')}</div></div>`
      : p.fields.map(f => fieldHtml(f, val(f), c)).join(''))).join('');
    const actions = (sec.actions || []).map(a => `<div class="sec-action"><button class="btn${a.primary ? ' primary' : ''}" type="button" data-action="guild-action" data-gaction="${esc(a.id)}" ${a.confirm ? `data-confirm="${esc(a.confirm)}" data-label="${esc(a.label)}"` : ''}>${esc(a.label)}</button><span class="muted small">${esc(a.hint || '')}</span></div>`).join('');
    return `<div class="card sec-card"><h2>${esc(sec.title)}</h2>${sec.desc ? `<p class="hint">${esc(sec.desc)}</p>` : ''}<div class="bs-grid" id="sec-fields">${grid}</div>${actions}${itemsHtml(sec)}</div>`;
  }

  function settingsHtml() {
    const d = S.detail;
    const p = S.page;
    const guildScope = p.tab === 'reglages';
    if (guildScope && !(d.servers || []).length) return noServer(d);
    const picker = guildScope ? `<div class="toolbar">${serverPicker(d, p.gid)}<span class="muted small">Ces réglages ne valent que pour ce serveur.</span></div>` : '';
    const c = S.cfg;
    if (S.cfgError) return `${picker}<div class="empty"><b>Réglages indisponibles</b>${esc(S.cfgError)}</div>`;
    if (!c) return `${picker}<div class="empty">Chargement des réglages…</div>`;
    const sec = currentSection();
    const isOn = s => s.fields[0] && s.fields[0].type === 'bool' && (s.fields[0].key in S.draft ? S.draft[s.fields[0].key] : s.fields[0].value);
    const groups = [];
    for (const s of c.sections) {
      const name = s.group || '';
      let g = groups.find(x => x.name === name);
      if (!g) groups.push(g = { name, items: [] });
      g.items.push(s);
    }
    const nav = c.sections.length > 1 ? `<nav class="sec-nav" aria-label="Réglages">${groups.map(g => `<div class="sec-group">${g.name ? `<div class="sec-group-name">${esc(g.name)}</div>` : ''}${g.items.map(s => `<a class="sec-link" data-sec="${esc(s.id)}" href="${esc(hashOf({ ...p, section: s.id }))}" ${s === sec ? 'aria-current="page"' : ''}>${esc(s.title)}${isOn(s) ? '<i class="sec-on" title="Activé"></i>' : ''}</a>`).join('')}</div>`).join('')}</nav>
      <label class="sec-select"><span class="muted small">Page de réglages</span><select data-sec-pick>${groups.map(g => `<optgroup label="${esc(g.name || 'Réglages')}">${g.items.map(s => `<option value="${esc(s.id)}" ${s === sec ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</optgroup>`).join('')}</select></label>` : '';
    return `${picker}
      <form data-form="settings" class="setup${nav ? '' : ' single'}" novalidate>
        ${nav}
        <div class="sec-main">${sectionHtml(sec, c)}</div>
        <div class="save-bar" id="save-bar" inert><span data-count></span><div><button class="btn small ghost" type="button" data-action="draft-reset">Annuler</button><button class="btn small primary" type="submit">Enregistrer</button></div></div>
      </form>`;
  }

  async function saveSettings() {
    collect();
    const p = S.page;
    if (!Object.keys(S.draft).length || S.saving) return true;
    S.saving = true;
    try {
      const base = p.id === 'manager' ? '/api/manager' : p.tab === 'reglages' ? `/api/bots/${p.id}/guilds/${p.gid}/settings` : `/api/bots/${p.id}/settings`;
      const res = await api(base, { method: 'POST', body: { values: S.draft } });
      if (S.page !== p && scopeOf(S.page) !== scopeOf(p)) return true;
      const profile = Object.keys(S.draft).some(k => k.startsWith('pf.'));
      S.cfg = res.settings || S.cfg;
      S.draft = {};
      S.base = {};
      renderBotBody();
      toast(res.message || 'Réglages enregistrés.', 'success');
      if (profile) { await loadAll(); S.detail = await api(`/api/bots/${p.id}`); if (S.page === p) render(); }
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally { S.saving = false; }
  }

  async function guildAction(id) {
    if (!(await saveSettings())) return;
    const p = S.page;
    try {
      const res = await api(`/api/bots/${p.id}/guilds/${p.gid}/action`, { method: 'POST', body: { action: id } });
      toast(res.message, 'success');
      // La liste (giveaways, sauvegardes…) a pu changer.
      const cfg = await api(`/api/bots/${p.id}/guilds/${p.gid}/settings`);
      if (scopeOf(S.page) !== scopeOf(p) || isDirty()) return;
      S.cfg = cfg;
      S.base = {};
      renderBotBody();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------------------------- fichiers GitHub (owners) ----------------------------------

  const CHANGES = '@changements'; // fausse adresse, à la place d'un chemin de fichier
  const fileHash = path => `#/files${path ? `/${path.split('/').map(encodeURIComponent).join('/')}` : ''}`;
  const parentOf = path => path.split('/').slice(0, -1).join('/');
  const nameOf = path => path.split('/').pop();
  const fileSize = n => (n < 1024 ? `${n} o` : n < 1048576 ? `${Math.round(n / 1024)} Ko` : `${(n / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`);
  const isLocked = path => (S.repo.locked || []).some(p => `${path}/`.toLowerCase().startsWith(p));
  const svgIcon = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const FILE_ICONS = { rename: svgIcon('M4 20h4L19 9l-4-4L4 16zM13 7l4 4'), copy: svgIcon('M9 9h11v11H9zM5 15H4V4h11v1'), download: svgIcon('M12 4v11M7 11l5 5 5-5M5 20h14'), delete: svgIcon('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M11 11v5M13 11v5') };
  const rowAction = (act, path, label) => `<button class="icon-btn${act === 'delete' ? ' danger' : ''}" type="button" data-action="file-${act}" data-path="${esc(path)}" title="${label}" aria-label="${label} ${esc(nameOf(path))}">${FILE_ICONS[act]}</button>`;
  // Une ligne : case à cocher, lien, puis les actions. « dir » : nombre de fichiers si c'est un dossier.
  function fileRow(f) {
    const name = f.label || nameOf(f.path), locked = isLocked(f.path);
    const icon = f.dir ? '📁' : /\.(png|jpe?g|gif|webp)$/i.test(f.path) ? '🖼️' : '📄';
    return `<div class="file-row"><input type="checkbox" data-file-pick="${esc(f.path)}" aria-label="Choisir ${esc(name)}" ${S.picked.has(f.path) ? 'checked' : ''}>
      <a href="${esc(fileHash(f.path))}"><span aria-hidden="true">${icon}</span><b>${esc(name)}</b><span class="muted">${f.dir ? `${f.dir} fichier${f.dir > 1 ? 's' : ''}` : fileSize(f.size)}</span></a>
      <div class="file-acts">${locked ? '' : rowAction('rename', f.path, 'Renommer') + rowAction('copy', f.path, 'Copier')}${f.dir ? '' : rowAction('download', f.path, 'Télécharger')}${rowAction('delete', f.path, 'Supprimer')}</div></div>`;
  }

  // Barre affichée dès qu'une ligne est cochée.
  function pickBarHtml() {
    const n = S.picked.size;
    return `<div class="pick-bar" ${n ? '' : 'hidden'}><b aria-live="polite">${n} choisi${n > 1 ? 's' : ''}</b><div><button class="btn small ghost" type="button" data-action="file-unpick">Tout décocher</button>${[...S.picked].some(isLocked) ? '' : '<button class="btn small" type="button" data-action="file-move">Déplacer</button>'}<button class="btn small danger" type="button" data-action="file-delete-picked">Supprimer</button></div></div>`;
  }

  function refreshPicks() {
    const boxes = [...document.querySelectorAll('[data-file-pick]')];
    boxes.forEach(b => { b.checked = S.picked.has(b.dataset.filePick); });
    const all = document.querySelector('[data-file-all]');
    if (all) { all.checked = boxes.length > 0 && boxes.every(b => b.checked); all.indeterminate = !all.checked && boxes.some(b => b.checked); }
    const bar = document.querySelector('.pick-bar');
    if (bar) bar.outerHTML = pickBarHtml();
  }

  const pickAll = '<label class="pick-all"><input type="checkbox" data-file-all> Tout cocher</label>';

  // Page « Derniers changements » : chaque ligne peut s'annuler.
  function changesHtml() {
    const back = '<div class="toolbar"><nav class="crumbs" aria-label="Dossier"><a href="#/files">Bot-plz</a><span aria-hidden="true">/</span><b aria-current="page">Derniers changements</b></nav></div>';
    if (!S.changes) return `${back}<div class="card muted">Chargement…</div>`;
    return `${back}<p class="hint" style="margin:0">« Annuler » remet les fichiers comme avant ce changement. Fais ensuite <code>/sync</code>.</p>
      <div class="files-drop">${S.changes.map(c => `<div class="file-row change"><a href="${esc(`${S.repo.url}/commit/${c.sha}`)}" target="_blank" rel="noopener"><b>${esc(c.title)}</b><span class="muted">${esc(c.by)}, ${esc(new Date(c.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span></a>${c.undo ? `<button class="btn small" type="button" data-action="file-undo-ask" data-sha="${esc(c.sha)}">Annuler</button>` : ''}</div>`).join('')}</div>`;
  }

  const lineNumbers = text => Array.from({ length: text.split('\n').length }, (_, i) => i + 1).join('\n');

  function filesHtml() {
    if (S.repoError) return `<div class="card"><h3 class="card-title">GitHub n’est pas accessible</h3><p class="hint" style="margin:0">${esc(S.repoError)}</p></div>`;
    if (!S.repo) return '<div class="card muted">Chargement…</div>';
    if (S.path === CHANGES) return changesHtml();
    const q = S.search.trim().toLowerCase();
    if (q) {
      const hits = S.repo.files.filter(f => f.path.toLowerCase().includes(q));
      return hits.length ? `${pickAll}<div class="files-drop">${hits.slice(0, 100).map(f => fileRow({ ...f, label: f.path })).join('')}</div>${pickBarHtml()}${hits.length > 100 ? `<p class="hint">Les 100 premiers sur ${hits.length}. Précise ta recherche.</p>` : ''}` : '<div class="card muted">Aucun fichier avec ce nom.</div>';
    }
    const path = S.path, parts = path ? path.split('/') : [];
    const crumbs = `<nav class="crumbs" aria-label="Dossier"><a href="#/files">Bot-plz</a>${parts.map((p, i) => `<span aria-hidden="true">/</span>${i === parts.length - 1 ? `<b aria-current="page">${esc(p)}</b>` : `<a href="${esc(fileHash(parts.slice(0, i + 1).join('/')))}">${esc(p)}</a>`}`).join('')}</nav>`;
    const locked = path && isLocked(path);
    const tools = path ? `${S.file && S.file.kind !== 'other' ? `<button class="btn small" type="button" data-action="file-download">Télécharger</button>` : ''}${locked ? '' : '<button class="btn small" type="button" data-action="file-rename">Renommer</button>'}<button class="btn small danger" type="button" data-action="file-delete">Supprimer</button>` : '';
    if (S.repo.files.some(f => f.path === path)) {
      const f = S.file;
      const body = !f ? '<div class="card muted">Chargement…</div>'
        : f.kind === 'image' ? `<div class="card"><img class="file-image" src="${esc(f.image)}" alt="${esc(nameOf(path))}"></div>`
        : f.kind !== 'text' ? '<div class="card muted">Ce fichier ne s’affiche pas ici.</div>'
        : `<div class="code-edit"><pre aria-hidden="true">${lineNumbers(f.draft ?? f.text)}</pre><textarea id="file-text" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Contenu de ${esc(nameOf(path))}" ${f.locked ? 'readonly' : ''}>\n${esc(f.draft ?? f.text)}</textarea></div>
          ${f.locked ? '<p class="hint">Les fichiers de ce bot se lisent, mais ne se modifient pas depuis le site.</p>' : `<div class="commit-bar"><input id="file-message" maxlength="150" placeholder="Ce que tu as changé (facultatif)" aria-label="Ce que tu as changé"><button class="btn primary" type="button" data-action="file-save" ${fileDirty() ? '' : 'disabled'}>Enregistrer sur GitHub</button></div>`}`;
      return `<div class="toolbar">${crumbs}<div class="toolbar-right"><a class="btn small" href="${esc(`${S.repo.url}/commits/${S.repo.branch}/${path.split('/').map(encodeURIComponent).join('/')}`)}" target="_blank" rel="noopener">Anciennes versions</a>${tools}</div></div>${body}`;
    }
    const base = path ? `${path}/` : '';
    const inside = S.repo.files.filter(f => f.path.startsWith(base));
    if (path && !inside.length) return `<div class="toolbar">${crumbs}</div><div class="card muted">Ce dossier n’existe pas sur GitHub.</div>`;
    const dirs = new Map(), files = [];
    for (const f of inside) {
      const rest = f.path.slice(base.length), cut = rest.indexOf('/');
      if (cut < 0) files.push(f); else dirs.set(rest.slice(0, cut), (dirs.get(rest.slice(0, cut)) || 0) + 1);
    }
    const byName = (a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true });
    return `<div class="toolbar">${crumbs}<div class="toolbar-right">${locked ? '' : '<button class="btn small primary" type="button" data-action="file-new">Nouveau fichier</button><button class="btn small" type="button" data-action="file-upload">Envoyer des fichiers</button><input id="file-input" type="file" multiple hidden>'}<a class="btn small" href="${fileHash(CHANGES)}">Derniers changements</a>${tools}</div></div>
      <p class="hint" style="margin:0">Ce que tu changes ici part directement sur GitHub. Les bots le reçoivent quand tu fais <code>/sync</code>.</p>
      ${pickAll}
      <div class="files-drop" ${locked ? '' : 'data-drop'}>${[...dirs].sort((a, b) => byName(a[0], b[0])).map(([d, n]) => fileRow({ path: base + d, dir: n })).join('')}${files.sort((a, b) => byName(a.path, b.path)).map(fileRow).join('')}</div>${pickBarHtml()}`;
  }

  async function loadFiles(force) {
    const path = S.path;
    try {
      if (!S.repo || force) S.repo = await api('/api/files');
      S.repoError = '';
      if (S.view !== 'files' || S.path !== path) return;
      renderContent();
      if (path === CHANGES) {
        const changes = (await api('/api/files?history=1')).commits;
        if (S.view !== 'files' || S.path !== path) return;
        S.changes = changes;
        renderContent();
      }
      if (S.repo.files.some(f => f.path === path)) {
        const file = await api(`/api/files?path=${encodeURIComponent(path)}`);
        if (S.view !== 'files' || S.path !== path) return;
        S.file = file;
        renderContent();
      }
    } catch (e) {
      if (S.view !== 'files') return;
      S.repoError = e.message;
      renderContent();
    }
  }

  // Un seul commit pour tous les changements, puis la liste est relue. « next » : page à ouvrir ensuite.
  // « changes » peut aussi être { undo: numéro du commit }.
  async function saveFiles(changes, message, next) {
    if (S.fileBusy) return;
    S.fileBusy = true;
    // Un seul message à la fois : l'ancien « Annuler » ne vaut plus après un nouvel envoi.
    toastRoot.innerHTML = '';
    toast('Envoi sur GitHub…', 'info');
    try {
      const res = await api('/api/files', { method: 'POST', body: changes.undo ? changes : { changes, message } });
      toastRoot.innerHTML = '';
      toast(res.message, 'success', changes.undo ? null : res.commit);
      S.file = null;
      S.picked.clear();
      S.changes = null;
      S.repo = await api('/api/files');
      // Dossier vidé : on remonte au premier dossier qui existe encore.
      if (next == null && S.path !== CHANGES) {
        next = S.path;
        while (next && !S.repo.files.some(f => f.path === next || f.path.startsWith(`${next}/`))) next = parentOf(next);
      }
      if (next != null && fileHash(next) !== location.hash) go(fileHash(next));
      else await loadFiles();
    } catch (e) {
      toastRoot.innerHTML = '';
      throw e;
    } finally {
      S.fileBusy = false;
    }
  }

  async function saveOpenFile() {
    if (!fileDirty() || S.fileBusy) return;
    await saveFiles([{ op: 'write', path: S.file.path, sha: S.file.sha, text: S.file.draft }], document.getElementById('file-message')?.value || '');
  }

  async function sendFiles(list) {
    const files = [...list];
    if (!files.length) return;
    if (files.reduce((n, f) => n + f.size, 0) > 6 * 1024 * 1024) throw new Error('6 Mo maximum à la fois.');
    const base = S.path ? `${S.path}/` : '';
    const changes = await Promise.all(files.map(f => new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok({ op: 'write', path: base + f.name, base64: r.result.slice(r.result.indexOf(',') + 1), replace: true });
      r.onerror = () => no(new Error(`${f.name} est illisible.`));
      r.readAsDataURL(f);
    })));
    const old = changes.filter(c => S.repo.files.some(f => f.path === c.path)).map(c => nameOf(c.path));
    if (!old.length) return saveFiles(changes, '');
    S.confirm = { kind: 'file-replace', changes, title: 'Remplacer les fichiers ?', text: `Déjà sur GitHub : ${old.slice(0, 6).join(', ')}${old.length > 6 ? ` et ${old.length - 6} autres` : ''}.`, label: 'Remplacer' };
    renderModal();
  }

  function fileNameModalHtml() {
    const rename = S.modal !== 'file-new', from = S.modalPath;
    const title = { 'file-new': 'Nouveau fichier', 'file-rename': `Renommer ${nameOf(from)}`, 'file-copy': `Copier ${nameOf(from)}`, 'file-move': `Déplacer ${S.picked.size} élément${S.picked.size > 1 ? 's' : ''}` }[S.modal];
    const ok = { 'file-new': 'Créer', 'file-rename': 'Renommer', 'file-copy': 'Copier', 'file-move': 'Déplacer' }[S.modal];
    const start = S.modal === 'file-move' || !rename ? (S.path && !S.repo.files.some(f => f.path === S.path) ? `${S.path}/` : '') : S.modal === 'file-copy' ? from.replace(/(\.[^./]+)?$/, '-copie$1') : from;
    const folders = [...new Set(S.repo.files.flatMap(f => f.path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))].filter(d => !isLocked(d)).sort();
    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal narrow" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal-head"><div><h3 style="margin:0;font-size:18px;overflow-wrap:anywhere">${esc(title)}</h3></div><button class="icon-btn" type="button" data-action="close-modal" aria-label="Fermer">${ICONS.close}</button></div>
          <form data-form="${S.modal}">
            <label class="field"><span>${S.modal === 'file-move' ? 'Dossier d’arrivée (vide : tout en haut)' : 'Nom, avec le dossier'}</span><input name="path" maxlength="300" ${S.modal === 'file-move' ? 'list="file-folders"' : 'required'} autocomplete="off" spellcheck="false" value="${esc(start)}"></label>
            <datalist id="file-folders">${folders.map(d => `<option value="${esc(d)}"></option>`).join('')}</datalist>
            <p class="hint">Un « / » dans le nom crée un dossier.</p>
            <div class="form-actions"><button class="btn ghost small" type="button" data-action="close-modal">Annuler</button><button class="btn small primary" type="submit">${ok}</button></div>
          </form>
        </div>
      </div>`;
  }

  // ---------------------------------- routes (#/bots, #/bot/12/reglages/…) ----------------------------------

  const scopeOf = p => (p ? `${p.id}/${p.tab}/${p.gid || ''}` : '');
  const fileDirty = () => Boolean(S.file && S.file.draft != null && S.file.draft !== S.file.text);
  const isDirty = () => Object.keys(S.draft).length > 0 || fileDirty() || Boolean(S.dbgFile && S.dbgFile.draft !== S.dbgFile.text);
  let lastHash = '';

  function parseHash() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return ''; } });
    if (parts[0] === 'bot' && /^\d+$/.test(parts[1] || '')) return { page: { id: Number(parts[1]), tab: parts[2] || 'apercu', gid: /^\d+$/.test(parts[3] || '') ? parts[3] : null, section: parts[4] || null } };
    if (parts[0] === 'manager' && S.me && S.me.isOwner) return { page: { id: 'manager', tab: 'config', gid: null, section: parts[1] || null } };
    if (parts[0] === 'files') return { view: 'files', path: parts.slice(1).join('/') };
    return { view: parts[0] || 'overview' };
  }

  function go(hash) {
    if (location.hash === hash) applyRoute();
    else location.hash = hash;
  }

  async function applyRoute() {
    if (!S.me) return;
    const r = parseHash();
    if (isDirty() && (scopeOf(r.page) !== scopeOf(S.page) || (fileDirty() && location.hash !== lastHash))) {
      const target = location.hash;
      history.replaceState(null, '', lastHash || '#/overview');
      S.confirm = { kind: 'leave', target, title: 'Quitter sans enregistrer ?', text: 'Tes derniers changements ne sont pas enregistrés.', label: 'Quitter sans enregistrer', danger: true };
      renderModal();
      return;
    }
    lastHash = location.hash;
    if (!r.page) { S.page = null; S.detail = null; S.cfg = null; S.path = r.path || ''; S.file = null; S.changes = null; S.lastPick = -1; S.picked.clear(); goView(r.view); if (S.view === 'files') loadFiles(); return; }
    const old = S.page;
    const p = S.page = r.page;
    S.view = p.id === 'manager' ? 'manager' : 'bot';
    if (old && scopeOf(old) === scopeOf(p) && S.cfg) { renderBotBody(); toTop(); return; }
    S.cfg = null; S.cfgError = ''; S.base = {}; S.draft = {}; S.stats = null; S.perf = null; S.debug = null; S.dbgFile = null; S.search = '';
    if (S.view === 'manager') { S.detail = null; render(); toTop(); if (!S.overview) loadAll(); await loadTab(p); return; }
    const fresh = !S.detail || Number(S.detail.id) !== p.id;
    if (fresh) S.detail = null;
    render();
    if (fresh) {
      try { const d = await api(`/api/bots/${p.id}`); if (S.page !== p) return; S.detail = d; } catch (e) { if (S.page === p) { toast(e.message, 'error'); go('#/bots'); } return; }
    }
    const d = S.detail;
    if (!tabsOf(d).some(([id]) => id === p.tab)) p.tab = 'apercu';
    if (['reglages', 'stats'].includes(p.tab) && !(d.servers || []).some(s => s.id === p.gid)) p.gid = d.servers && d.servers[0] ? d.servers[0].id : null;
    render();
    await loadTab(p);
  }

  async function loadTab(p) {
    try {
      if (p.tab === 'config' || (p.tab === 'reglages' && p.gid)) {
        const cfg = await api(p.id === 'manager' ? '/api/manager' : p.tab === 'config' ? `/api/bots/${p.id}/settings` : `/api/bots/${p.id}/guilds/${p.gid}/settings`);
        if (S.page !== p && scopeOf(S.page) !== scopeOf(p)) return;
        S.cfg = cfg;
        renderBotBody();
      } else if (p.tab === 'stats' && p.gid) await openStats(p.gid, 7);
      else if (p.tab === 'perf') await loadBotPerf();
      else if (p.tab === 'debug') await loadDebug();
    } catch (e) {
      if (scopeOf(S.page) !== scopeOf(p)) return;
      S.cfgError = e.message;
      renderBotBody();
    }
  }

  function renderBotBody() {
    const el = document.getElementById('content');
    if (!el || (S.view !== 'bot' && S.view !== 'manager')) return;
    el.innerHTML = S.view === 'manager' ? managerHtml() : botPageHtml();
    if (APP) APP.drawn();
    collect(true);
    collect();
    showTab();
  }

  // Sur téléphone les onglets défilent : garde l'onglet actif visible.
  function showTab() {
    const tab = document.querySelector('.tab[aria-current]');
    if (tab) tab.parentNode.scrollLeft = tab.offsetLeft - tab.parentNode.offsetLeft - 40;
  }

  window.addEventListener('hashchange', applyRoute);
  window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

  // ---------------------------------- mesures en direct ----------------------------------

  const charts = new Map(); // id -> { points: [[t, v]], unit }
  const hhmm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  // Courbe d'une seule mesure sur 15 minutes. Un trou dans les mesures coupe la ligne.
  function lineChart(id, title, points, unit, minTop) {
    const pts = points.filter(p => p[1] != null);
    if (pts.length < 2) return `<div class="card"><h3 class="card-title">${esc(title)}</h3><div class="muted small">Les premières mesures arrivent dans quelques secondes.</div></div>`;
    charts.set(id, { points: pts, unit });
    const W = 560, H = 170, L = 44, R = 10, T = 10, B = 22;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    const max = Math.max(minTop || 1, ...pts.map(p => p[1]));
    const mag = 10 ** Math.floor(Math.log10(max / 4 || 1));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k * 4 >= max);
    const top = step * 4;
    const x = t => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - R);
    const y = v => T + (1 - v / top) * (H - T - B);
    let line = '';
    pts.forEach((p, i) => { line += `${i && p[0] - pts[i - 1][0] < 20000 ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`; });
    const grid = [0, 1, 2, 3, 4].map(i => `<line class="st-grid" x1="${L}" x2="${W - R}" y1="${y(step * i)}" y2="${y(step * i)}"/><text class="st-axis" x="${L - 6}" y="${y(step * i) + 4}" text-anchor="end">${esc((step * i).toLocaleString('fr-FR', { maximumFractionDigits: 2 }))}</text>`).join('');
    const last = pts[pts.length - 1];
    return `<div class="card"><h3 class="card-title">${esc(title)}</h3><div class="lc-wrap" data-chart="${esc(id)}" data-geo="${[t0, t1, top].join(',')}">
      <svg class="st-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${title}, dernière mesure ${last[1].toLocaleString('fr-FR')} ${unit}`)}">${grid}
        <text class="st-axis" x="${L}" y="${H - 5}">${hhmm(t0)}</text><text class="st-axis" x="${W - R}" y="${H - 5}" text-anchor="end">${hhmm(t1)}</text>
        <path class="lc-line" d="${line}"/><g class="lc-cur" hidden><line class="st-base" y1="${T}" y2="${H - B}"/><circle class="lc-dot" r="4"/></g></svg>
      <div class="st-tip" hidden></div></div></div>`;
  }

  document.addEventListener('pointermove', (e) => {
    const wrap = e.target.closest && e.target.closest('.lc-wrap');
    document.querySelectorAll('.lc-wrap').forEach(w => { if (w !== wrap) { w.querySelector('.st-tip').hidden = true; w.querySelector('.lc-cur').setAttribute('hidden', ''); } });
    const c = wrap && charts.get(wrap.dataset.chart);
    if (!c) return;
    const [t0, t1, top] = wrap.dataset.geo.split(',').map(Number);
    const box = wrap.getBoundingClientRect();
    const k = 560 / box.width;
    const t = t0 + ((e.clientX - box.left) * k - 44) / 506 * (t1 - t0);
    const p = c.points.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a));
    const px = 44 + (p[0] - t0) / Math.max(1, t1 - t0) * 506;
    const py = 10 + (1 - p[1] / top) * 138;
    const cur = wrap.querySelector('.lc-cur');
    cur.removeAttribute('hidden');
    cur.firstElementChild.setAttribute('x1', px); cur.firstElementChild.setAttribute('x2', px);
    cur.lastElementChild.setAttribute('cx', px); cur.lastElementChild.setAttribute('cy', py);
    const tip = wrap.querySelector('.st-tip');
    tip.textContent = `${new Date(p[0]).toLocaleTimeString('fr-FR')} : ${p[1].toLocaleString('fr-FR')} ${c.unit}`;
    tip.hidden = false;
    tip.style.left = `${Math.min(box.width - 70, Math.max(70, px / k))}px`;
    tip.style.top = `${py / k}px`;
  }, { passive: true });

  function meterCard(label, value, sub, ratio) {
    const cls = ratio == null ? '' : ratio > 0.9 ? 'danger' : ratio > 0.75 ? 'warn' : '';
    return `<div class="stat-card ${cls}"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div>${ratio == null ? '' : `<div class="meter" aria-hidden="true"><i style="width:${Math.min(100, Math.max(1, ratio * 100)).toFixed(1)}%"></i></div>`}<div class="stat-sub">${esc(sub)}</div></div>`;
  }

  const mo = n => (n >= 1024 ? `${(n / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go` : `${fmtNum(n)} Mo`);

  function monitorHtml() {
    const m = S.monitor;
    if (!m) return '<div class="card muted">Chargement…</div>';
    const p = m.process;
    const stats = p ? `
      <div class="stats-grid">
        ${meterCard('RAM', mo(p.ram), `sur ${mo(p.ramLimit)} disponibles`, p.ram / p.ramLimit)}
        ${meterCard('CPU', `${p.cpu.toLocaleString('fr-FR')} %`, `100 % = un cœur, la machine en a ${p.cores}`, p.cpu / (p.cores * 100))}
        ${meterCard('Retard interne', `${p.lag.toLocaleString('fr-FR')} ms`, p.lag > 100 ? 'Les bots répondent lentement' : 'Les bots répondent vite')}
        ${meterCard('En marche depuis', duration(p.uptime), `Node ${p.node}`)}
      </div>
      <div class="cols">
        ${lineChart('ram', 'RAM (Mo)', p.history.map(h => [h.at, h.ram]), 'Mo')}
        ${lineChart('cpu', 'CPU (%)', p.history.map(h => [h.at, h.cpu]), '%', 4)}
      </div>
      <p class="hint">Mesuré toutes les 5 secondes. Le manager et tous les bots tournent dans le même programme : la RAM et le CPU sont communs, on ne peut pas les séparer par bot.</p>` : '';
    const rows = m.bots.map(b => `<tr><td>${badgeById(b.id, b.product, b.avatar)}<a href="#/bot/${esc(b.id)}/perf">${esc(b.name)}</a> <span class="muted small">n°${esc(b.id)}</span></td><td><span class="pill ${b.up ? 'ok' : 'muted'}"><span class="dot"></span>${b.up ? 'En ligne' : 'Arrêté'}</span></td><td>${b.ping != null ? `${b.ping} ms` : '—'}</td><td>${b.up ? fmtNum(b.events) : '—'}</td><td>${b.up ? fmtNum(b.guilds) : '—'}</td><td>${b.up ? fmtNum(b.members) : '—'}</td><td>${b.up ? duration(b.uptime) : '—'}</td></tr>`).join('');
    const table = m.bots.length ? `<div class="card"><h3 class="card-title">Bots</h3><div class="table-scroll st-table"><table><thead><tr><th>Bot</th><th>État</th><th>Latence</th><th>Événements/min</th><th>Serveurs</th><th>Membres</th><th>En ligne depuis</th></tr></thead><tbody>${rows}</tbody></table></div></div>` : '<div class="empty"><b>Aucun bot</b>Tes bots apparaîtront ici.</div>';
    const term = m.lines ? `<div class="card"><h3 class="card-title">Console</h3><pre class="console">${m.lines.map((l) => `<span class="${l.level}">${new Date(l.at).toLocaleTimeString('fr-FR')} ${esc(l.text)}</span>`).join('\n') || 'Aucun message.'}</pre></div>` : '';
    return `${stats}${table}${term}`;
  }

  function botPerfHtml() {
    const p = S.perf;
    if (!p) return '<div class="card muted">Chargement…</div>';
    return `
      <div class="stats-grid">
        ${meterCard('Latence', p.ping != null ? `${p.ping} ms` : '—', p.up ? 'entre le bot et Discord' : 'Le bot est arrêté')}
        ${meterCard('Événements', p.up ? fmtNum(p.events) : '—', 'reçus de Discord en une minute')}
        ${meterCard('Membres', p.up ? fmtNum(p.members) : '—', `dans ${fmtNum(p.guilds)} serveur${p.guilds > 1 ? 's' : ''}`)}
        ${meterCard('En ligne depuis', p.up ? duration(p.uptime) : '—', 'depuis la dernière connexion')}
      </div>
      <div class="cols">
        ${lineChart('ping', 'Latence (ms)', p.points.map(x => [x.at, x.ping]), 'ms', 50)}
        ${lineChart('events', 'Événements reçus (toutes les 5 s)', p.points.map(x => [x.at, x.events]), 'événements', 4)}
      </div>`;
  }

  async function loadBotPerf() {
    const p = S.page;
    const perf = await api(`/api/bots/${p.id}/perf`);
    if (S.page !== p) return;
    S.perf = perf;
    const el = document.getElementById('bot-body');
    if (el && p.tab === 'perf') el.innerHTML = botPerfHtml();
  }

  async function loadMonitor() {
    if (!S.me || document.hidden || S.search.trim() || document.querySelector('.lc-wrap:hover')) return;
    try {
      if (S.view === 'bot' && S.page && S.page.tab === 'perf' && S.detail) return await loadBotPerf();
      if (S.view === 'bot' && S.page && S.page.tab === 'debug' && S.detail) return await loadDebug();
      if (S.view === 'live') return await loadLive();
      if (S.view === 'sales') return await loadSales();
      if (APP && S.view === 'overview') return await APP.tick();
      if (S.view !== 'monitor') return;
      S.monitor = await api('/api/monitor');
      const el = document.getElementById('content');
      if (!el || S.view !== 'monitor') return;
      const old = el.querySelector('.console');
      const pos = old && old.scrollTop + old.clientHeight < old.scrollHeight - 20 ? old.scrollTop : null;
      el.innerHTML = monitorHtml();
      const pre = el.querySelector('.console');
      if (pre) pre.scrollTop = pos ?? pre.scrollHeight;
    } catch {
      // Page encore vide : on le dit, au lieu de laisser « Chargement… ». Le prochain essai la remplit.
      const first = document.querySelector('#content > .card.muted:only-child, #bot-body > .card.muted:only-child');
      if (first && first.textContent === 'Chargement…') first.textContent = 'Cette page n’a pas pu se charger. Nouvel essai dans quelques secondes.';
    }
  }
  setInterval(loadMonitor, 5000);

  // ---------------------------------- en direct (owners) ----------------------------------

  function liveHtml() {
    const d = S.live;
    if (!d) return '<div class="card muted">Chargement…</div>';
    const face = p => `<img class="avatar" src="${esc(p.avatar)}" alt="">`;
    const who = p => `<div class="list-name">${esc(p.name)}${p.owner ? ' <span class="pill warn">Owner</span>' : ''}</div>`;
    const bots = p => (p.bots ? `${fmtNum(p.bots)} bot${p.bots > 1 ? 's' : ''}` : 'aucun bot');
    const rows = d.online.map(p => `<div class="list-row live-row">${face(p)}<div class="list-main">${who(p)}<div class="list-sub">@${esc(p.username || p.id)}, ${bots(p)}</div></div>
      <div class="live-places">${p.places.map(x => `<span class="live-place"><b>${x.app ? 'Appli' : 'Site'}</b>${esc(x.page)}</span>`).join('')}</div>
      <div class="list-side"><b>${esc(duration(d.at - p.since))}</b>connecté</div></div>`).join('');
    const gone = d.gone.map(p => `<div class="list-row">${face(p)}<div class="list-main">${who(p)}<div class="list-sub">@${esc(p.username || p.id)}, ${bots(p)}</div></div><div class="list-side">parti ${esc(fmtAgo(p.last))}</div></div>`).join('');
    const apps = d.online.filter(p => p.places.some(x => x.app)).length;
    return `
      <div class="stats-grid">
        ${statCard(fmtNum(d.online.length), 'Connectés maintenant', d.online.length ? 'ok' : 'muted')}
        ${statCard(fmtNum(apps), 'Sur l’appli', 'muted')}
        ${statCard(fmtNum(d.visitors), 'Visiteurs sans compte', 'muted')}
      </div>
      <div class="card"><h3 class="card-title">En ligne</h3>${rows ? `<div class="list">${rows}</div>` : '<p class="hint">Personne en ce moment.</p>'}</div>
      ${gone ? `<div class="card"><h3 class="card-title">Partis dans les dernières 24 heures</h3><div class="list">${gone}</div></div>` : ''}
      <p class="hint">La liste se met à jour toutes les 5 secondes et repart de zéro quand le manager redémarre.</p>`;
  }

  async function loadLive() {
    if (lastView !== S.view) { lastPing = 0; await ping(); }
    S.live = await api('/api/live');
    const el = document.getElementById('content');
    if (el && S.view === 'live') el.innerHTML = liveHtml();
  }

  // Signe de vie : dit au serveur quelle page est ouverte (jamais ce qui est écrit dedans).
  const pageId = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  let lastPing = 0, lastView = '';
  function ping(bye) {
    if (!bye && (document.hidden || Date.now() - lastPing < 1000)) return;
    lastPing = Date.now();
    lastView = S.view;
    const body = JSON.stringify({ id: pageId, view: S.view, bot: S.page ? S.page.id : null, tab: S.page ? S.page.tab : null, bye: Boolean(bye) });
    return fetch('/api/ping', { method: 'POST', credentials: 'same-origin', keepalive: Boolean(bye), headers: { ...(APP ? APP.headers() : {}), 'Content-Type': 'application/json' }, body }).catch(() => {});
  }
  setInterval(ping, 15000);
  window.addEventListener('hashchange', () => setTimeout(ping, 1100));
  window.addEventListener('pagehide', () => ping(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ping(); });


  // ---------------------------------- ventes (owners) ----------------------------------

  const dayMonth = iso => { const [, m, d] = iso.split('-'); return d ? `${Number(d)}/${Number(m)}` : new Date(`${iso}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''); };
  const plural = (n, word) => `${fmtNum(n)} ${word}${n > 1 ? 's' : ''}`;

  // Barres d'une seule mesure : l'argent reçu par jour ou par mois.
  function salesChart(list, label) {
    const small = innerWidth < 600, W = small ? 360 : 640, H = small ? 230 : 210, L = small ? 34 : 46, R = 6, T = 10, B = 26;
    const max = Math.max(1, ...list.map(x => x.total));
    const mag = 10 ** Math.floor(Math.log10(max / 4));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k * 4 >= max);
    const top = step * 4, ph = H - T - B, gw = (W - L - R) / list.length, bw = Math.min(22, gw * 0.62);
    const y = v => T + ph - v / top * ph;
    const every = Math.ceil(list.length / 8);
    const grid = [0, 1, 2, 3, 4].map(i => `<line class="st-grid" x1="${L}" x2="${W - R}" y1="${y(step * i)}" y2="${y(step * i)}"/><text class="st-axis" x="${L - 6}" y="${y(step * i) + 4}" text-anchor="end">${esc((step * i).toLocaleString('fr-FR', { maximumFractionDigits: 2 }))}</text>`).join('');
    const bars = list.map((d, i) => {
      const x = L + i * gw + (gw - bw) / 2, h = Math.max(3, ph - (y(d.total) - T)), yy = T + ph - h, r = Math.min(4, h);
      const bar = d.total ? `<path class="st-b1" d="M${x},${T + ph}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bw - r}Q${x + bw},${yy} ${x + bw},${yy + r}V${T + ph}Z"/>` : '';
      const text = (list.length - 1 - i) % every === 0 ? `<text class="st-axis" x="${L + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle">${esc(dayMonth(d.date))}</text>` : '';
      return `<g class="st-day" tabindex="0" data-tip="${esc(`${dayMonth(d.date)} : ${euros(d.total)}, ${plural(d.orders, 'vente')}`)}"><rect class="st-hit" x="${L + i * gw}" y="${T}" width="${gw}" height="${ph}"/>${bar}${text}</g>`;
    }).join('');
    return `<div class="st-wrap"><svg class="st-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}<line class="st-base" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>${bars}</svg><div class="st-tip" hidden></div></div>`;
  }

  function salesHtml() {
    const d = S.sales;
    if (!d) return '<div class="card muted">Chargement…</div>';
    const byMonth = S.salesBy === 'month';
    const list = byMonth ? d.months : d.days;
    const gap = d.month.total - d.lastMonth.total;
    const STATE = { awaiting_payment: 'Pas encore payée', awaiting_proof: 'Attend la capture', proof_sent: 'À accepter sur Discord' };
    const line = o => `<div class="list-row">${o.user.avatar ? `<img class="avatar" src="${esc(o.user.avatar)}" alt="">` : ''}<div class="list-main"><div class="list-name">${esc(o.user.name)}</div><div class="list-sub">${esc(o.items.map(i => `${i.product} (${i.label}${i.qty > 1 ? `, x${i.qty}` : ''})`).join(', '))}${o.renew ? ', renouvellement' : ''}${o.coupon ? `, code ${esc(o.coupon)}` : ''}</div></div>
      <div class="list-side sale-side"><b>${esc(euros(o.total))}</b><span>${o.status === 'accepted' ? esc([o.method, fmtAgo(o.at)].filter(Boolean).join(', ')) : esc(STATE[o.status] || '')}</span>${o.status === 'accepted' && S.me && (S.me.isOwner || can('sales')) ? `<button class="btn ghost small" data-refund="${esc(o.id)}"${o.renew ? ' data-renew' : ''}>Rembourser</button>` : ''}</div></div>`;
    const best = Math.max(1, ...d.products.map(p => p.total));
    return `
      <div class="stats-grid">
        ${meterCard('Aujourd’hui', euros(d.today.total), plural(d.today.orders, 'vente'))}
        ${meterCard('Ce mois-ci', euros(d.month.total), d.lastMonth.total || d.month.total ? `${gap >= 0 ? '+' : '−'}${euros(Math.abs(Math.round(gap * 100) / 100))} par rapport au mois dernier` : plural(d.month.orders, 'vente'))}
        ${meterCard('En tout', euros(d.total), `${plural(d.orders, 'vente')}, ${plural(d.clients, 'client')}`)}
        ${meterCard('En attente', euros(d.waiting.total), plural(d.waiting.count, 'commande'))}
      </div>
      <div class="card"><div class="toolbar"><h3 class="card-title">Argent reçu, en euros</h3><div class="seg" role="group" aria-label="Période">
        <button type="button" class="${byMonth ? '' : 'on'}" aria-pressed="${!byMonth}" data-action="sales-by" data-by="day">30 jours</button><button type="button" class="${byMonth ? 'on' : ''}" aria-pressed="${byMonth}" data-action="sales-by" data-by="month">12 mois</button></div></div>
        ${list.some(x => x.orders) ? salesChart(list, byMonth ? 'Argent reçu par mois' : 'Argent reçu par jour') : '<p class="hint">Aucune vente sur cette période.</p>'}
        <details class="st-table"><summary>Voir le tableau</summary><div class="table-scroll"><table><thead><tr><th>${byMonth ? 'Mois' : 'Jour'}</th><th>Ventes</th><th>Total</th></tr></thead><tbody>${list.slice().reverse().map(x => `<tr><td>${esc(x.date.split('-').reverse().join('/'))}</td><td>${fmtNum(x.orders)}</td><td>${esc(euros(x.total))}</td></tr>`).join('')}</tbody></table></div></details></div>
      <div class="cols">
        <div class="card"><h3 class="card-title">Bots les plus vendus</h3>${d.products.length ? `<div class="sale-list">${d.products.slice(0, 10).map(p => `<div class="sale-row"><span>${productBadge(p.product, (S.shop && S.shop.avatars && S.shop.avatars[p.product]) || '')}<b>${esc(p.product)}</b><small>${plural(p.sold, 'vendu')}${p.renewed ? `, ${plural(p.renewed, 'renouvelé')}` : ''}</small><strong>${esc(euros(p.total))}</strong></span><div class="meter" aria-hidden="true"><i style="width:${Math.max(1, p.total / best * 100).toFixed(1)}%"></i></div></div>`).join('')}</div>` : '<p class="hint">Rien vendu pour l’instant.</p>'}</div>
        <div class="card"><h3 class="card-title">Dernières ventes</h3>${d.recent.length ? `<div class="list">${d.recent.slice(0, 10).map(line).join('')}</div>` : '<p class="hint">Rien vendu pour l’instant.</p>'}</div>
      </div>
      ${d.waiting.list.length ? `<div class="card"><h3 class="card-title">Commandes en attente</h3><div class="list">${d.waiting.list.map(line).join('')}</div></div>` : ''}
      <p class="hint">Seules les commandes acceptées comptent. Un bot offert avec <code>/add bot</code>, <code>/drop</code> ou <code>/calendrier</code> n’est pas une vente.</p>`;
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-refund]');
    if (!b) return;
    const reason = window.prompt(`Rembourser cette commande ? ${b.hasAttribute('data-renew') ? 'Les mois ajoutés seront retirés' : 'Ses bots seront arrêtés'} et le client prévenu.\nRaison (facultatif) :`, '');
    if (reason === null) return;
    try {
      const res = await api('/api/refund', { method: 'POST', body: { id: b.dataset.refund, reason } });
      toast(res.message || 'Commande remboursée.', 'success');
      S.salesAt = 0; await loadSales();
    } catch (err) { toast(err.message, 'error'); }
  });

  async function loadSales() {
    if (S.sales && Date.now() - S.salesAt < 30000) { const el = document.getElementById('content'); if (el && !el.childElementCount) el.innerHTML = salesHtml(); return; }
    if (document.querySelector('.st-day:hover, #content details[open]')) return;
    S.sales = await api('/api/sales');
    S.salesAt = Date.now();
    const el = document.getElementById('content');
    if (el && S.view === 'sales') el.innerHTML = salesHtml();
  }

  // ---------------------------------- le manager (owners) ----------------------------------

  function managerHtml() {
    const a = S.cfg && S.cfg.about;
    const head = a ? `
      <div class="hero-card bot-hero"><div class="bot-head">${productBadge('Manager', a.avatar, 'online')}
        <div class="bot-title"><h2>${esc(a.tag || S.brand)}</h2><div class="sub">En marche depuis ${esc(duration(a.uptime))}${a.sha ? `, version ${esc(a.sha)}` : ''}, Node ${esc(a.node)}</div></div></div>
        <div class="hero-actions"><button class="btn" type="button" data-action="manager-restart" ${a.canRestart ? '' : 'disabled title="Redémarre le serveur depuis l’hébergeur"'}>Redémarrer le manager</button><a class="btn ghost" href="#/monitor">Voir la console</a></div></div>` : '';
    // `ia` manque sur un manager plus ancien : la carte ne s'affiche pas.
    const ia = a && a.ia !== undefined ? `<div class="card"><div class="toolbar"><h3 class="card-title">IA</h3><div class="toolbar-right"><button class="btn small ghost" type="button" data-action="ia-set">Régler</button><button class="btn small" type="button" data-action="ia-test" ${a.ia ? '' : 'disabled'}>Vérifier l’IA</button></div></div>
      <p class="hint">${a.ia ? 'Elle aide +setupall à reconnaître les salons d’un serveur.' : 'Pas encore réglée. Clique sur « Régler », mets ta clé, puis enregistre.'}</p></div>` : '';
    return `${head}${ia}${backupsHtml()}<div id="bot-body">${settingsHtml()}</div>
      <p class="hint">Le code du manager et des bots se met à jour avec <code>/sync</code>. Son token se change seulement dans <code>config.js</code>, sur l’hébergeur.</p>`;
  }

  // Sauvegardes : la liste, les réglages, et remettre tout ou un seul bot.
  function backupsHtml() {
    const b = S.backups;
    if (!b) { loadBackups(); return '<div class="card muted" id="backups-card">Chargement des sauvegardes…</div>'; }
    const last = b.list.find(x => !x.before);
    const when = at => new Date(at).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const open = S.backupOpen;
    const row = x => `<div class="list-row"><div class="list-main"><div class="list-name">${esc(when(x.at))}</div><div class="list-sub">${fileSize(x.size)}${x.before ? ', faite juste avant une restauration' : ''}</div>
        ${open && open.name === x.name ? `<form class="backup-form" data-form="backup-restore"><div class="field"><label for="bk-bot">Que veux-tu remettre ?</label><select id="bk-bot" name="bot"><option value="">Tout : manager et bots</option>${open.bots.map(s => `<option value="${esc(s.id)}">Seulement ${esc(s.name)} (n°${esc(s.id)})</option>`).join('')}</select></div><div class="form-actions"><button class="btn small ghost" type="button" data-action="backup-close">Annuler</button><button class="btn small primary" type="submit">Remettre</button></div></form>` : ''}</div>
        ${open && open.name === x.name ? '' : `<div class="backup-acts"><button class="btn small" type="button" data-action="backup-open" data-name="${esc(x.name)}" ${b.canRestore ? '' : 'disabled title="Redémarre le serveur depuis l’hébergeur"'}>Restaurer</button><button class="btn small ghost" type="button" data-action="backup-send" data-name="${esc(x.name)}">Envoyer en MP</button><button class="btn small ghost danger" type="button" data-action="backup-delete" data-name="${esc(x.name)}">Supprimer</button></div>`}</div>`;
    return `<div class="card" id="backups-card"><div class="toolbar"><h3 class="card-title">Sauvegardes</h3><button class="btn small primary" type="button" data-action="backup-make">Sauvegarder maintenant</button></div>
      <p class="hint">${last ? `Dernière : ${esc(fmtAgo(last.at))}.` : 'Aucune sauvegarde pour l’instant.'} Elles contiennent les ventes, les réglages et les données des bots, sauf Raid, Dmall, Everyone et Boost.${b.left ? ` ${plural(b.left, 'fichier')} laissé${b.left > 1 ? 's' : ''} de côté : trop gros ou illisible${b.left > 1 ? 's' : ''}.` : ''}</p>
      <form data-form="backup-settings"><div class="stack">
        <label class="field switch-row"><span class="f-label">Sauvegarder tous les jours</span><input type="checkbox" class="switch" name="on" ${b.on ? 'checked' : ''}></label>
        <label class="field switch-row"><span class="f-label">M’en envoyer une copie en MP chaque semaine<small class="muted"> (à tous les owners, avec les tokens dedans)</small></span><input type="checkbox" class="switch" name="copy" ${b.copy ? 'checked' : ''}></label>
        <div class="field"><label for="bk-keep">Nombre de sauvegardes gardées</label><input id="bk-keep" name="keep" type="number" min="3" max="60" value="${esc(b.keep)}" required></div></div>
        <div class="form-actions"><button class="btn small" type="submit">Enregistrer</button></div></form>
      ${b.list.length ? `<details class="st-table" ${open || S.backupList ? 'open' : ''} data-backup-list><summary>Voir les ${plural(b.list.length, 'sauvegarde')}</summary><div class="list">${b.list.map(row).join('')}</div></details>` : ''}
      <p class="hint">Elles sont gardées sur l’hébergeur. S’il disparaît, elles disparaissent avec : garde une copie ailleurs de temps en temps.</p></div>`;
  }
  function drawBackups() { const el = document.getElementById('backups-card'); if (el) el.outerHTML = backupsHtml(); }
  async function loadBackups() { try { S.backups = await api('/api/manager/backups'); drawBackups(); } catch (e) { const el = document.getElementById('backups-card'); if (el) el.textContent = e.message; } }
  async function backupAct(body) {
    const d = document.querySelector('[data-backup-list]');
    S.backupList = Boolean(d && d.open);
    const res = await api('/api/manager/backups', { method: 'POST', body });
    S.backups = res.backups;
    S.backupOpen = null;
    drawBackups();
    toast(res.message, 'success');
  }

  // Après un redémarrage : attend que le manager réponde, puis recharge la page.
  async function comeBack() {
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, i ? 2000 : 5000));
      try { const st = await api('/api/state'); if (st.configured) { toast('Le manager est revenu.', 'success'); S.overview = null; await boot(); return; } } catch {}
    }
    toast('Le manager ne répond toujours pas. Regarde sur l’hébergeur.', 'error');
  }

  // ---------------------------------- débogage d'un bot (owners) ----------------------------------

  const logHtml = (list, empty) => list.map(l => `<span class="${esc(l.level)}">${new Date(l.at).toLocaleTimeString('fr-FR')} ${esc(l.text)}</span>`).join('\n') || empty;
  const dayInput = ms => (ms ? new Date(ms).toLocaleDateString('en-CA') : '');

  function debugFacts(d) {
    return d.facts.map(([k, v]) => `<div class="mini"><span>${esc(k)}</span><b>${k === 'En ligne depuis' ? (v ? esc(duration(Date.now() - v)) : '—') : esc(typeof v === 'number' ? fmtNum(v) : v)}</b></div>`).join('');
  }

  function debugHtml() {
    const d = S.debug;
    if (S.cfgError) return `<div class="empty"><b>Débogage indisponible</b>${esc(S.cfgError)}</div>`;
    if (!d) return '<div class="card muted">Chargement…</div>';
    const f = S.dbgFile;
    const off = d.up ? '' : 'disabled';
    const act = (id, label, hint, dis) => `<div class="sec-action"><button class="btn small" type="button" data-action="debug" data-do="${id}" ${dis}>${label}</button><span class="muted small">${hint}</span></div>`;
    return `
      <div class="kv" id="dbg-facts">${debugFacts(d)}</div>
      <div class="cols">
        <div class="card"><h3 class="card-title">Actions</h3>
          ${act('reconnect', 'Reconnecter', 'Coupe et relance le bot, comme un redémarrage', '')}
          ${act('commands', 'Renvoyer les commandes /', 'Si une commande manque ou reste affichée par erreur sur Discord', off)}
          ${act('memory', 'Vider la mémoire', 'Oublie les messages et les utilisateurs gardés, sans toucher aux données', off)}</div>
        <div class="card"><h3 class="card-title">Fiche du bot</h3>
          <form data-form="debug-sheet"><div class="field"><label for="dbg-own">Propriétaire (identifiant Discord)</label><input id="dbg-own" name="ownerId" inputmode="numeric" maxlength="22" value="${esc(d.sheet.ownerId)}" required></div>
            <div class="field"><label for="dbg-end">Dernier jour de l’abonnement</label><input id="dbg-end" name="until" type="date" value="${esc(dayInput(d.sheet.expiresAt))}" required></div>
            <div class="form-actions"><button class="btn primary small" type="submit">Enregistrer la fiche</button></div></form></div>
      </div>
      <div class="card"><h3 class="card-title">Console du bot</h3><pre class="console" id="dbg-lines">${logHtml(d.lines, 'Rien d’écrit depuis le démarrage du manager.')}</pre></div>
      <div class="card"><div class="toolbar"><h3 class="card-title">Journal Discord</h3><span id="dbg-watch">${debugWatch(d)}</span></div>
        <p class="hint">Tout ce que Discord envoie au bot et ce qu’il refuse. Jamais le contenu des messages. Il se coupe seul après 15 minutes.</p>
        <pre class="console" id="dbg-notes" ${d.watch ? '' : 'hidden'}>${logHtml(d.watch ? d.watch.notes : [], 'Rien pour l’instant.')}</pre></div>
      <div class="card"><h3 class="card-title">Permissions par serveur</h3>${d.guilds.length ? `<div class="list">${d.guilds.map(g => `<div class="list-row"><div class="list-main"><div class="list-name">${esc(g.name)}</div><div class="list-sub">${g.role ? `Rôle le plus haut : ${esc(g.role)}` : 'Aucun rôle'}${g.above ? `, ${plural(g.above, 'rôle')} au-dessus de lui` : ''}</div>${g.missing.length ? `<div class="list-sub">Il manque : ${esc(g.missing.join(', '))}</div>` : ''}</div><span class="pill ${g.missing.length ? 'warn' : 'ok'}">${g.admin ? 'Administrateur' : g.missing.length ? plural(g.missing.length, 'manquante') : 'Tout est bon'}</span></div>`).join('')}</div>` : '<p class="hint">Le bot doit être en ligne.</p>'}</div>
      <div class="card"><h3 class="card-title">Dernières erreurs</h3>${d.errors.length ? d.errors.map(e => `<details class="dbg-err"><summary><b>${esc(e.message)}</b><small>${esc(e.source || 'erreur')}, ${esc(fmtAgo(e.at))}</small></summary><pre class="console">${esc(e.stack || 'Pas de détail.')}</pre></details>`).join('') : '<p class="hint">Aucune erreur.</p>'}</div>
      <div class="card"><h3 class="card-title">Données du bot</h3><p class="hint">Les fichiers où le bot garde ses réglages et ses listes. Enregistrer arrête le bot, change le fichier, puis le relance.</p>
        ${f ? `<form data-form="debug-file"><div class="toolbar"><b>${esc(f.name)}</b></div><textarea class="dbg-edit" name="text" spellcheck="false" aria-label="Contenu de ${esc(f.name)}" data-dbg-text>${esc(f.draft)}</textarea><div class="form-actions"><button class="btn small ghost" type="button" data-action="debug-close">Fermer</button><button class="btn small primary" type="submit">Enregistrer et relancer</button></div></form>`
          : d.files.length ? `<div class="list">${d.files.map(x => `<div class="list-row"><div class="list-main"><div class="list-name">${esc(x.name)}</div><div class="list-sub">${x.locked ? esc(x.locked) : fileSize(x.size)}</div></div>${x.locked ? '' : `<button class="btn small" type="button" data-action="debug-open" data-name="${esc(x.name)}">Ouvrir</button>`}</div>`).join('')}</div>` : '<p class="hint">Ce bot n’a pas encore de données.</p>'}</div>
      <div class="card"><details class="st-table"><summary>Configuration technique</summary><p class="hint">Intents : ${esc(d.intents.join(', ') || '—')}. Partials : ${esc(d.partials.join(', ') || 'aucun')}.</p><pre class="console">${esc(d.config)}</pre></details></div>`;
  }

  const debugWatch = d => (d.watch
    ? `<span class="muted small">encore ${Math.max(1, Math.ceil((d.watch.until - Date.now()) / 60000))} min</span> <button class="btn small" type="button" data-action="debug" data-do="unwatch">Couper</button>`
    : `<button class="btn small" type="button" data-action="debug" data-do="watch" ${d.up ? '' : 'disabled'}>Allumer</button>`);

  // Seules les parties qui bougent se redessinent : un champ ou un fichier ouvert reste comme il est.
  async function loadDebug(full) {
    const p = S.page;
    const d = await api(`/api/bots/${p.id}/debug`);
    if (S.page !== p) return;
    const first = !S.debug || full;
    S.debug = d;
    if (first) return renderBotBody();
    const put = (id, html) => {
      const el = document.getElementById(id);
      if (!el || String(getSelection())) return;
      const end = el.scrollTop + el.clientHeight >= el.scrollHeight - 20;
      el.innerHTML = html;
      if (end) el.scrollTop = el.scrollHeight;
    };
    put('dbg-facts', debugFacts(d));
    put('dbg-lines', logHtml(d.lines, 'Rien d’écrit depuis le démarrage du manager.'));
    put('dbg-watch', debugWatch(d));
    put('dbg-notes', logHtml(d.watch ? d.watch.notes : [], 'Rien pour l’instant.'));
    const notes = document.getElementById('dbg-notes');
    if (notes) notes.hidden = !d.watch;
  }

  async function debugAct(body) {
    const p = S.page;
    if (S.dbgBusy) return;
    S.dbgBusy = true;
    toast('C’est parti…', 'info');
    try {
      const res = await api(`/api/bots/${p.id}/debug`, { method: 'POST', body });
      toast(res.message, 'success');
      if (body.action === 'file') S.dbgFile = null;
      if (S.page !== p) return;
      if (['reconnect', 'file', 'sheet'].includes(body.action)) S.detail = await api(`/api/bots/${p.id}`);
      if (S.page === p) await loadDebug(!(S.dbgFile && S.dbgFile.draft !== S.dbgFile.text));
    } finally { S.dbgBusy = false; }
  }

  // ---------- Statistiques d'un serveur ----------
  async function openStats(gid, days) {
    if (!S.detail) return;
    try {
      const p = S.page;
      const stats = await api(`/api/bots/${S.detail.id}/guilds/${gid}/stats?days=${days === 30 ? 30 : 7}`);
      if (S.page !== p) return;
      S.stats = stats;
      renderBotBody();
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

  function statsPageHtml() {
    const c = S.stats;
    const d = S.detail;
    if (!(d.servers || []).length) return noServer(d);
    if (!c) return '<div class="empty">Chargement des statistiques…</div>';
    const t = c.totals;
    const sanctions = t.bans + t.kicks + t.timeouts;
    const net = t.joins - t.leaves;
    const off = new Set(c.unavailable || []);
    const na = (...keys) => keys.every(k => off.has(k));
    const NA = 'Non suivi par ce bot';
    const tile = (label, value, sub) => `<div class="st-tile"><div class="st-label">${esc(label)}</div><div class="st-value">${esc(value)}</div>${sub ? `<div class="st-sub">${esc(sub)}</div>` : ''}</div>`;
    const empty = !c.since;
    const rows = c.days.slice().reverse().map(r => `<tr><td>${esc(r.date.split('-').reverse().join('/'))}</td><td>${off.has('joins') ? '—' : r.joins}</td><td>${off.has('leaves') ? '—' : r.leaves}</td><td>${off.has('messages') ? '—' : fmtCount(r.messages)}</td><td>${off.has('bans') ? '—' : r.bans}</td><td>${off.has('kicks') ? '—' : r.kicks}</td><td>${off.has('timeouts') ? '—' : r.timeouts}</td></tr>`).join('');
    return `<div class="card"><div class="toolbar">${serverPicker(d, S.page.gid)}
          <div class="seg" role="tablist" aria-label="Période">
            <button type="button" role="tab" aria-selected="${c.period === 7}" class="${c.period === 7 ? 'on' : ''}" data-action="stats-period" data-days="7" data-gid="${esc(c.guild.id)}">7 jours</button>
            <button type="button" role="tab" aria-selected="${c.period === 30}" class="${c.period === 30 ? 'on' : ''}" data-action="stats-period" data-days="30" data-gid="${esc(c.guild.id)}">30 jours</button>
          </div></div>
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
      </div>${(() => {
        // Le graphique des commandes (bot Gestion), comme +graphique sur Discord.
        const cm = c.commands; if (!cm) return '';
        const total = cm.days.reduce((a, x) => a + x.total, 0);
        if (!total) return '<div class="card" style="margin-top:14px"><h3 class="card-title">Commandes</h3><div class="muted small">Aucune commande utilisée sur cette période.</div></div>';
        const max = Math.max(1, ...cm.days.map(x => x.total));
        const bars = cm.days.map(x => `<div title="${esc(x.day.split('-').reverse().join('/'))} : ${x.total}" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px"><div style="width:70%;min-height:2px;height:${Math.round(120 * x.total / max)}px;background:var(--accent,#5865F2);border-radius:4px 4px 0 0"></div><span class="muted small">${esc(x.day.slice(8))}</span></div>`).join('');
        const top = cm.top.map(x => `<div class="list-row"><div class="list-main"><div class="list-name">+${esc(x.name)}</div></div><b>${fmtNum(x.count)}</b></div>`).join('');
        return `<div class="card" style="margin-top:14px"><h3 class="card-title">Commandes</h3><div style="display:flex;gap:2px;height:150px;align-items:stretch;margin:8px 0 12px">${bars}</div><div class="list">${top}</div><p class="muted small" style="margin:10px 0 0">${plural(total, 'commande')} sur la période.</p></div>`;
      })()}`;
  }

  // Thème du site : « Aurore » (sombre violet) par défaut, « Clair » au choix, retenu sur cet appareil.
  function themeSwitchHtml() {
    const t = document.documentElement.dataset.theme === 'clair' ? 'clair' : 'aurore';
    return `<div class="theme-switch" role="group" aria-label="Thème du site">
      <button type="button" data-action="theme" data-theme="aurore" aria-pressed="${t === 'aurore'}">Aurore</button>
      <button type="button" data-action="theme" data-theme="clair" aria-pressed="${t === 'clair'}">Clair</button>
    </div>`;
  }

  const lang = () => { try { return localStorage.getItem('gp_lang') === 'en' ? 'en' : 'fr'; } catch { return 'fr'; } };
  function langSwitchHtml() {
    const l = lang();
    return `<div class="theme-switch" role="group" aria-label="Langue">
      <button type="button" data-action="lang" data-lang="fr" aria-pressed="${l === 'fr'}">Français</button>
      <button type="button" data-action="lang" data-lang="en" aria-pressed="${l === 'en'}">English</button>
    </div>`;
  }

  function motionSwitchHtml() {
    return `<div class="theme-switch" role="group" aria-label="Animations du site">
      <button type="button" data-action="motion" data-motion="on" aria-pressed="${!calm()}">Animations</button>
      <button type="button" data-action="motion" data-motion="off" aria-pressed="${calm()}">Sans</button>
    </div>`;
  }

  // Beaucoup de PC coupent les animations sans que la personne le sache : on propose de les remettre, une fois.
  function motionBarHtml() {
    if (!calm() || localStorage.getItem('gp_motion')) return '';
    return `<div class="motion-bar"><span>Ton appareil coupe les animations, donc le site ne bouge pas.</span><div><button class="btn small primary" type="button" data-action="motion" data-motion="on">Activer les animations</button><button class="btn small ghost" type="button" data-action="motion" data-motion="off">Laisser comme ça</button></div></div>`;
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
    if (S.modal && S.modal.startsWith('file-')) {
      modalRoot.innerHTML = fileNameModalHtml();
      const input = modalRoot.querySelector('[name=path]');
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    modalRoot.innerHTML = S.modal === 'token' && S.detail ? tokenModalHtml() : '';
  }

  function closeModal() {
    S.modal = null;
    S.confirm = null;
    renderModal();
  }

  // Ouvre la page du bot, ou relit ses données si elle est déjà ouverte.
  async function openDetail(id) {
    const p = S.page;
    if (!p || Number(p.id) !== Number(id)) { go(`#/bot/${id}/apercu`); return; }
    try {
      const d = await api(`/api/bots/${id}`);
      if (S.page !== p) return;
      S.detail = d;
      if (['reglages', 'config'].includes(p.tab) && !S.cfg) { S.cfgError = ''; if (!p.gid && d.servers && d.servers[0]) p.gid = d.servers[0].id; renderBotBody(); await loadTab(p); } else renderBotBody();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---------------------------------- actions ----------------------------------

  function goView(id) {
    if (!S.me || !id) return;
    const views = ['overview', 'bots', 'servers', 'errors', 'audit', 'account', 'monitor', 'createur'];
    if (S.me.isOwner) views.push('blacklist', 'live', 'sales', 'tickets');
    for (const r of ['blacklist', 'sales', 'tickets']) if (can(r)) views.push(r);
    if (APP) views.push('app');
    if (S.me.files) views.push('files');
    if (!views.includes(id)) id = 'overview';
    S.view = id;
    S.search = '';
    S.modal = null;
    S.filter = 'all';
    const filtered = Boolean(S.errorBot); // les erreurs en mémoire sont celles d'un seul bot
    S.errorBot = '';
    render();
    const c = document.getElementById('content');
    if (c) { c.classList.add('enter'); setTimeout(() => c.classList.remove('enter'), 900); }
    if (!S.overview || filtered) loadAll();
    if (id === 'tickets') loadTickets();
    if (id === 'createur') loadMk();
    if (id === 'account' && S.me.isOwner) loadTeam();
    loadMonitor();
  }

  async function loadAll() {
    if (!S.me) return;
    try {
      const errUrl = S.errorBot ? `/api/errors?bot=${encodeURIComponent(S.errorBot)}` : '/api/errors';
      const reqs = [api('/api/overview'), api('/api/bots'), api('/api/servers'), api(errUrl), api('/api/audit')];
      if (S.me.isOwner || can('blacklist')) reqs.push(api('/api/blacklist'));
      const [overview, botsData, serversData, errorsData, auditData, blData] = await Promise.all(reqs);
      S.overview = overview;
      S.bots = botsData.bots || [];
      S.servers = serversData;
      S.errors = errorsData;
      S.audit = auditData;
      if (S.me.isOwner || can('blacklist')) S.blacklist = blData || { items: [] };
      if (S.view !== 'bot' && S.view !== 'files' && S.view !== 'app' && S.view !== 'manager' && S.view !== 'sales') renderContent();
      else if (APP) APP.drawn();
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
      if (act === 'start' || act === 'unsuspend') party();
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
        S.draft = {};
        go('#/bots');
        await loadAll();
      } else if (c.kind === 'guild-action') {
        await guildAction(c.id);
      } else if (c.kind === 'leave') {
        S.draft = {};
        S.file = null;
        S.dbgFile = null;
        go(c.target);
      } else if (c.kind === 'logout-all') {
        await api('/api/logout-all', { method: 'POST', body: {} });
        location.href = '/auth/logout';
        return;
      } else if (c.kind === 'manager-restart') {
        const res = await api('/api/manager/restart', { method: 'POST', body: { confirm: true } });
        toast(res.message, 'success');
        await comeBack();
      } else if (c.kind === 'backup') {
        await backupAct(c.body);
        if (c.body.action === 'restore') { S.backups = null; await comeBack(); }
      } else if (c.kind === 'debug') {
        await debugAct(c.body);
      } else if (c.kind === 'file-delete') {
        await saveFiles(c.paths.map(path => ({ op: 'delete', path })), '', c.paths.includes(S.path) ? parentOf(S.path) : null);
      } else if (c.kind === 'file-undo') {
        await saveFiles({ undo: c.sha });
      } else if (c.kind === 'file-replace') {
        await saveFiles(c.changes, '');
      } else if (c.kind === 'clear-errors') {
        const res = await api('/api/errors/clear', { method: 'POST', body: {} });
        toast(res.message || 'Journal vidé.', 'success');
        await loadAll();
      } else if (c.kind === 'ticket-close') {
        const res = await api('/api/tickets/close', { method: 'POST', body: { id: c.id } });
        toast(res.message || 'Ticket fermé.', 'success');
        S.ticket = null;
        await loadTickets();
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
      if (kind === 'debug-sheet') return await debugAct({ action: 'sheet', ownerId: form.ownerId.value.trim(), until: form.until.value });
      if (kind === 'backup-settings') return await backupAct({ action: 'settings', on: form.on.checked, copy: form.copy.checked, keep: Number(form.keep.value) });
      if (kind === 'backup-restore') {
        if (isDirty()) return toast('Enregistre ou annule d’abord tes changements.', 'error');
        const bot = form.bot.value;
        S.confirm = { kind: 'backup', body: { action: 'restore', name: S.backupOpen.name, bot: bot ? Number(bot) : null, confirm: true }, title: bot ? 'Remettre les données de ce bot ?' : 'Tout remettre comme avant ?', text: `${bot ? 'Ses réglages et ses listes reviennent à cette date.' : 'Les ventes, clients, tokens et réglages ajoutés depuis cette date seront perdus.'} L’état actuel est sauvegardé juste avant. Tous les bots s’arrêtent pendant une minute environ.`, label: 'Remettre', danger: !bot };
        renderModal();
        return;
      }
      if (kind === 'debug-file') {
        try { JSON.parse(S.dbgFile.draft); } catch (e) { return toast(`Le JSON a une erreur : ${e.message}`, 'error'); }
        S.confirm = { kind: 'debug', body: { action: 'file', name: S.dbgFile.name, text: S.dbgFile.draft }, title: 'Enregistrer ce fichier ?', text: 'Le bot s’arrête, le fichier change, puis le bot revient. Une donnée mal écrite peut bloquer une commande : l’ancienne version est gardée à côté.', label: 'Enregistrer et relancer' };
        renderModal();
        return;
      }
      if (kind.startsWith('file-')) {
        const path = form.querySelector('[name=path]').value.trim().replace(/^\/+|\/+$/g, '');
        const from = S.modalPath;
        if (kind === 'file-move') await saveFiles([...S.picked].filter(p => parentOf(p) !== path).map(p => ({ op: 'move', path: p, to: `${path ? `${path}/` : ''}${nameOf(p)}` })), '');
        // Un .json vide n'est pas valide : on part de « {} ».
        else if (kind === 'file-new') await saveFiles([{ op: 'write', path, text: path.endsWith('.json') ? '{}\n' : '' }], '', path);
        // Renommé depuis sa propre page : on suit le fichier. Depuis une liste : on y reste.
        else await saveFiles([{ op: kind === 'file-copy' ? 'copy' : 'move', path: from, to: path }], '', from === S.path ? path : null);
        closeModal();
        return;
      }
      if (kind === 'maintenance') {
        const message = String(form.querySelector('[name=message]')?.value || '').trim();
        const res = await api('/api/maintenance', { method: 'POST', body: { enabled: true, message } });
        toast(res.message || 'Maintenance activée.', 'success');
        await loadAll();
        return;
      }
      if (kind === 'team') {
        const userId = String(form.querySelector('[name=userId]')?.value || '').trim();
        const rights = [...form.querySelectorAll('[name=r]:checked')].map(x => x.value);
        if (!rights.length) return toast('Coche au moins un droit.', 'error');
        const folders = [...form.querySelectorAll('[name=f]:checked')].map(x => x.value);
        if (rights.includes('files') && !folders.length) return toast('Coche au moins un dossier de bot pour le droit Fichiers.', 'error');
        const res = await api('/api/team', { method: 'POST', body: { userId, rights, folders } });
        toast(res.message || 'Équipe mise à jour.', 'success'); S.teamEdit = null; await loadTeam();
        return;
      }
      if (kind === 'ticket-reply') {
        const text = String(form.querySelector('[name=text]')?.value || '').trim();
        if (!text) return toast('Écris un message.', 'error');
        const res = await api('/api/tickets/reply', { method: 'POST', body: { id: S.ticket?.ticket?.channelId, text } });
        toast(res.message || 'Réponse envoyée.', 'success');
        await loadTickets();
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
      if (kind === 'settings') { await saveSettings(); return; }
      if (!Number.isFinite(id) && kind !== 'mk-send') return;
      if (kind === 'token') {
        const token = String(form.querySelector('[name=token]')?.value || '').trim();
        if (!token) return toast('Colle le token du bot.', 'error');
        const res = await api(`/api/bots/${id}/token`, { method: 'POST', body: { token } });
        toast(res.message || 'Token enregistré.', 'success');
        S.modal = null;
        renderModal();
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
      } else if (kind === 'mk-send') {
        const m = S.mk || {};
        if (!m.bot || !m.guild || !m.channel) return toast('Choisis le bot, le serveur et le salon.', 'error');
        const at = m.at ? new Date(m.at).getTime() : 0;
        const res = await api(`/api/bots/${m.bot}/send`, { method: 'POST', body: { guild: m.guild, channel: m.channel, ...mkFields(), at } });
        toast(res.message || 'Message envoyé.', 'success');
        if (at) { m.at = ''; await loadMk(); }
      } else if (kind === 'share') {
        const userId = String(form.querySelector('[name=userId]')?.value || '').trim();
        const res = await api(`/api/bots/${id}/share`, { method: 'POST', body: { userId } });
        toast(res.message || 'Accès partagé.', 'success');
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

  const onClick = async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    S.shift = e.shiftKey;

    const viewBtn = target.closest('[data-view]');
    if (target.closest('[data-action="menu"]')) { setMenu(!document.documentElement.classList.contains('menu-open')); return; }
    if (target.closest('[data-action="menu-close"]')) { setMenu(false); return; }
    if (viewBtn && !viewBtn.classList.contains('layout')) {
      setMenu(false);
      go(`#/${viewBtn.dataset.view}`);
      return;
    }

    const favBtn = target.closest('[data-fav]');
    if (favBtn) { toggleFav(favBtn.dataset.fav); render(); return; }

    const actBtn = target.closest('[data-act]');
    if (actBtn) {
      await handleBotAction(actBtn.dataset.act, Number(actBtn.dataset.id));
      return;
    }

    const actionBtn = target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      if (action === 'close-modal') {
        // Un clic dans la fenêtre remonte jusqu'au fond : seul le fond lui-même, ou un bouton et son icône, ferme.
        if (actionBtn.classList.contains('modal-backdrop') && target !== actionBtn) return;
        closeModal();
      } else if (action === 'reload') {
        location.reload();
      } else if (action === 'back-detail') {
        S.modal = null;
        renderModal();
      } else if (action === 'stats-period') {
        await openStats(actionBtn.dataset.gid, Number(actionBtn.dataset.days) || 7);
      } else if (action === 'copy-code') {
        const code = actionBtn.parentElement.querySelector('ink-code').dataset.code;
        // Sans https, le navigateur refuse le presse-papiers : on passe par un champ caché.
        const byField = () => {
          const t = Object.assign(document.createElement('textarea'), { value: code });
          document.body.append(t);
          t.select();
          const ok = document.execCommand('copy');
          t.remove();
          return ok;
        };
        const ok = navigator.clipboard ? await navigator.clipboard.writeText(code).then(() => true, byField) : byField();
        toast(ok ? 'Code copié.' : 'Copie impossible, affiche le code et recopie-le.', ok ? 'success' : 'error');
      } else if (action === 'token-open') {
        S.modal = 'token';
        renderModal();
      } else if (action === 'logout-all') {
        S.confirm = { kind: 'logout-all', title: 'Déconnecter tous tes appareils ?', text: 'Le site et l’appli se ferment partout où tu es connecté, ici compris. À faire si tu penses que quelqu’un d’autre a accès à ton compte.', label: 'Tout déconnecter' };
        renderModal();
      } else if (action === 'sales-by') {
        S.salesBy = actionBtn.dataset.by;
        renderContent();
      } else if (action === 'manager-restart') {
        if (isDirty()) return toast('Enregistre ou annule d’abord tes changements.', 'error');
        S.confirm = { kind: 'manager-restart', title: 'Redémarrer le manager ?', text: 'Tous les bots s’arrêtent puis reviennent tout seuls, en une minute environ.', label: 'Redémarrer' };
        renderModal();
      } else if (action === 'ia-set') {
        location.hash = '#/manager/ia';
        setTimeout(() => document.querySelector('form[data-form="settings"]')?.scrollIntoView(), 60); // une fois la page redessinée
      } else if (action === 'ia-test') {
        if (isDirty()) return toast('Enregistre ou annule d’abord tes changements.', 'error');
        actionBtn.disabled = true;
        try { toast((await api('/api/manager/ia', { method: 'POST', body: {} })).message, 'success'); } catch (err) { toast(err.message, 'error'); } finally { actionBtn.disabled = false; }
      } else if (action === 'alert-test') {
        try { toast((await api('/api/alerts', { method: 'POST', body: { test: true } })).message, 'success'); } catch (err) { toast(err.message, 'error'); }
      } else if (action === 'backup-make' || action === 'backup-send') {
        actionBtn.disabled = true;
        try { await backupAct({ action: action.slice(7), name: actionBtn.dataset.name }); } catch (err) { toast(err.message, 'error'); } finally { actionBtn.disabled = false; }
      } else if (action === 'backup-open') {
        const name = actionBtn.dataset.name;
        try { S.backupOpen = { name, bots: (await api(`/api/manager/backups?name=${encodeURIComponent(name)}`)).bots }; drawBackups(); } catch (err) { toast(err.message, 'error'); }
      } else if (action === 'backup-close') {
        S.backupOpen = null; S.backupList = true;
        drawBackups();
      } else if (action === 'backup-delete') {
        S.confirm = { kind: 'backup', body: { action: 'delete', name: actionBtn.dataset.name, confirm: true }, title: 'Supprimer cette sauvegarde ?', text: 'Elle ne pourra pas être récupérée.', label: 'Supprimer', danger: true };
        renderModal();
      } else if (action === 'debug') {
        const act = actionBtn.dataset.do;
        if (act === 'reconnect' || act === 'commands') {
          S.confirm = { kind: 'debug', body: { action: act }, title: act === 'reconnect' ? 'Reconnecter le bot ?' : 'Renvoyer les commandes ?', text: act === 'reconnect' ? 'Le bot sera hors ligne quelques secondes.' : 'Discord remplace toutes les commandes / de ce bot par celles de son code.', label: 'Continuer' };
          renderModal();
        } else await debugAct({ action: act });
      } else if (action === 'debug-open') {
        const f = await api(`/api/bots/${S.page.id}/debug?file=${encodeURIComponent(actionBtn.dataset.name)}`);
        S.dbgFile = { ...f, draft: f.text };
        renderBotBody();
        const box = document.querySelector('.dbg-edit');
        if (box) box.scrollIntoView({ block: 'center' });
      } else if (action === 'debug-close') {
        S.dbgFile = null;
        renderBotBody();
      } else if (action === 'draft-reset') {
        S.draft = {};
        renderBotBody();
      } else if (action === 'guild-action' && actionBtn.dataset.confirm) {
        S.confirm = { kind: 'guild-action', id: actionBtn.dataset.gaction, title: `${actionBtn.dataset.label} ?`, text: actionBtn.dataset.confirm, label: actionBtn.dataset.label, danger: true };
        renderModal();
      } else if (action === 'guild-action') {
        actionBtn.disabled = true;
        await guildAction(actionBtn.dataset.gaction);
        if (actionBtn.isConnected) actionBtn.disabled = false;
      } else if (action === 'chip-del') {
        const chip = actionBtn.closest('.chip');
        const opt = chip.closest('.picks').querySelector(`option[value="${CSS.escape(chip.dataset.id)}"]`);
        if (opt) opt.hidden = false;
        chip.remove();
        collect();
      } else if (action === 'li-add') {
        const wrap = actionBtn.closest('[data-field]');
        const f = currentSection().fields.find(x => x.key === wrap.dataset.field);
        const items = wrap.querySelector('.li-items');
        if (f.maxItems && items.children.length >= f.maxItems) return toast(`${f.maxItems} maximum.`, 'error');
        items.insertAdjacentHTML('beforeend', listItemHtml(f, null, S.cfg));
        const first = items.lastElementChild.querySelector('input, select');
        if (first) first.focus();
        collect();
      } else if (action === 'li-del') {
        actionBtn.closest('.li').remove();
        collect();
      } else if (action === 'view-client' || action === 'view-owner') {
        const mode = action === 'view-client' ? 'client' : 'owner';
        const r = await api('/api/view', { method: 'POST', body: { mode } });
        if (r && r.ok) {
          S.asClient = r.mode === 'client';
          await boot();
          toast(r.message, 'success');
        }
      } else if (action === 'file-save') {
        await saveOpenFile().catch(e2 => toast(e2.message, 'error'));
      } else if (['file-new', 'file-rename', 'file-copy', 'file-move'].includes(action)) {
        if (fileDirty()) return toast('Enregistre d’abord tes changements.', 'error');
        S.modalPath = actionBtn.dataset.path || S.path;
        S.modal = action;
        renderModal();
      } else if (action === 'file-upload') {
        document.getElementById('file-input').click();
      } else if (action === 'file-unpick') {
        S.picked.clear();
        refreshPicks();
      } else if (action === 'file-delete' || action === 'file-delete-picked') {
        const paths = action === 'file-delete' ? [actionBtn.dataset.path || S.path] : [...S.picked];
        const n = S.repo.files.filter(f => paths.some(p => f.path === p || f.path.startsWith(`${p}/`))).length;
        const names = paths.slice(0, 6).map(nameOf).join(', ') + (paths.length > 6 ? ` et ${paths.length - 6} autres` : '');
        S.confirm = { kind: 'file-delete', paths, title: paths.length > 1 ? `Supprimer ${paths.length} éléments ?` : `Supprimer ${nameOf(paths[0])} ?`, text: `${paths.length > 1 ? `${names}. ` : ''}${n > paths.length ? `Ça fait ${n} fichiers en tout. ` : ''}Tu pourras annuler dans « Derniers changements ».`, label: 'Supprimer', danger: true };
        renderModal();
      } else if (action === 'file-download') {
        const path = actionBtn.dataset.path || S.path;
        try {
          const f = await api(`/api/files?path=${encodeURIComponent(path)}`);
          if (f.kind === 'other') throw new Error('Ce fichier se télécharge seulement sur GitHub.');
          const url = URL.createObjectURL(f.kind === 'text' ? new Blob([f.text]) : new Blob([Uint8Array.from(atob(f.image.split(',')[1]), ch => ch.charCodeAt(0))]));
          Object.assign(document.createElement('a'), { href: url, download: nameOf(path) }).click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        } catch (e2) { toast(e2.message, 'error'); }
      } else if (action === 'file-undo') {
        if (fileDirty()) return toast('Enregistre d’abord tes changements.', 'error');
        actionBtn.closest('.toast').remove();
        await saveFiles({ undo: actionBtn.dataset.sha }).catch(e2 => toast(e2.message, 'error'));
      } else if (action === 'file-undo-ask') {
        const c = S.changes.find(x => x.sha === actionBtn.dataset.sha);
        S.confirm = { kind: 'file-undo', sha: c.sha, title: 'Annuler ce changement ?', text: `« ${c.title} ». Les fichiers touchés reviennent comme avant.`, label: 'Annuler le changement', danger: true };
        renderModal();
      } else if (action === 'motion') {
        const m = actionBtn.dataset.motion === 'on' ? 'on' : 'off';
        try { localStorage.setItem('gp_motion', m); } catch {}
        document.documentElement.dataset.motion = m;
        document.querySelectorAll('.motion-bar').forEach(el => el.remove());
        document.querySelectorAll('button[data-motion]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.motion === m)));
        document.querySelectorAll('ink-code').forEach(el => el.run());
        if (m === 'on') party();
      } else if (action === 'lang') {
        try { localStorage.setItem('gp_lang', actionBtn.dataset.lang === 'en' ? 'en' : 'fr'); } catch {}
        window.glowLang?.(lang());
        render();
      } else if (action === 'theme') {
        const t = actionBtn.dataset.theme === 'clair' ? 'clair' : 'aurore';
        try { localStorage.setItem('gp_theme', t); } catch {}
        document.documentElement.dataset.theme = t;
        render();
      } else if (action === 'mk-tpl-save' || action === 'mk-tpl-del' || action === 'mk-tpl-use' || action === 'mk-cancel') {
        try {
          if (action === 'mk-tpl-use') {
            const tp = ((S.mkData && S.mkData.templates) || []).find(x => x.name === actionBtn.dataset.name);
            if (tp) { const mm = tp.msg; Object.assign(S.mk, { title: mm.title || '', text: mm.text || '', color: '#' + (mm.color || '5865F2'), image: mm.image || '', label: mm.label || '', link: mm.link || '', plain: !!mm.plain }); renderContent(); toast('Modèle chargé.', 'success'); }
          } else if (action === 'mk-tpl-save') {
            const name = (document.getElementById('mk-tpl-name') || {}).value || '';
            const r = await api('/api/messages', { method: 'POST', body: { action: 'save', name, msg: mkFields() } });
            toast(r.message || 'Modèle enregistré.', 'success'); await loadMk();
          } else if (action === 'mk-tpl-del') {
            const r = await api('/api/messages', { method: 'POST', body: { action: 'delete', name: actionBtn.dataset.name } });
            toast(r.message || 'Modèle supprimé.', 'success'); await loadMk();
          } else {
            const r = await api('/api/messages', { method: 'POST', body: { action: 'cancel', id: actionBtn.dataset.id } });
            toast(r.message || 'Envoi annulé.', 'success'); await loadMk();
          }
        } catch (err) { toast(err.message || 'Erreur.', 'error'); }
      } else if (action === 'logout') {
        if (APP) APP.logout(); else window.location.href = '/auth/logout';
      } else if (action === 'refresh') {
        if (S.view === 'files') {
          if (fileDirty()) return toast('Enregistre d’abord tes changements.', 'error');
          await loadFiles(true);
        }
        await loadAll();
        if (S.view === 'tickets') await loadTickets();
        if (S.page && S.page.id !== 'manager') await openDetail(S.page.id);
        else if (S.page && !isDirty()) { S.cfgError = ''; S.base = {}; S.backups = null; await loadTab(S.page); }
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
      } else if (action === 'share-remove') {
        const res = await api(`/api/bots/${actionBtn.dataset.id}/share`, { method: 'POST', body: { userId: actionBtn.dataset.user, remove: true } });
        toast(res.message || 'Accès retiré.', 'success');
        await openDetail(actionBtn.dataset.id);
      } else if (action === 'team-edit') {
        S.teamEdit = actionBtn.dataset.id; renderContent();
      } else if (action === 'team-remove') {
        const res = await api('/api/team', { method: 'POST', body: { userId: actionBtn.dataset.id, rights: [] } });
        toast(res.message || 'Retiré.', 'success'); S.teamEdit = null; await loadTeam();
      } else if (action === 'ticket-open') {
        await loadTickets(actionBtn.dataset.id);
      } else if (action === 'ticket-close') {
        S.confirm = { kind: 'ticket-close', id: S.ticket?.ticket?.channelId, title: 'Fermer le ticket', text: 'Le salon du ticket sera supprimé sur Discord. Ça ne peut pas être annulé.', label: 'Fermer', danger: true };
        renderModal();
      } else if (action === 'unbl') {
        const userId = actionBtn.dataset.id;
        S.confirm = { kind: 'unbl', id: userId, title: 'Retirer de la blacklist', text: `L'utilisateur ${userId} sera retiré de la blacklist et débanni de tous les serveurs.`, label: 'Retirer', danger: false };
        renderModal();
      } else if (action === 'confirm-ok') {
        await runConfirm();
      }
    }
  };
  // Une action refusée par le serveur se voit toujours.
  document.addEventListener('click', e => { onClick(e).catch(err => toast(err.message, 'error')); });

  document.addEventListener('submit', async (e) => {
    const form = e.target instanceof Element ? e.target.closest('form[data-form]') : null;
    if (!form) return;
    e.preventDefault();
    await handleSubmit(form);
  });

  document.addEventListener('input', (e) => {
    const target = e.target;
    if (target && target.id === 'file-text' && S.file) {
      // Le navigateur convertit les fins de ligne : on garde celles du fichier.
      S.file.draft = S.file.text.includes('\r\n') ? target.value.replace(/\n/g, '\r\n') : target.value;
      const nums = target.previousElementSibling, count = target.value.split('\n').length;
      if (Number(nums.dataset.count) !== count) { nums.dataset.count = count; nums.textContent = lineNumbers(target.value); nums.scrollTop = target.scrollTop; }
      document.querySelector('[data-action="file-save"]').disabled = !fileDirty();
    }
    if (target && target.dataset && target.dataset.mk && S.mk) {
      S.mk[target.dataset.mk] = target.value;
      const p = document.getElementById('mk-preview'); if (p) p.innerHTML = mkPreview();
    }
    if (target && target.id === 'search') {
      S.picked.clear();
      S.search = target.value;
      renderContent();
    }
    if (target && target.closest && target.closest('#sec-fields')) {
      if (target.dataset.colorText !== undefined && /^#[0-9a-f]{6}$/i.test(target.value)) target.parentNode.querySelector('[data-color-pick]').value = target.value;
      if (target.dataset.colorPick !== undefined) target.parentNode.querySelector('[data-color-text]').value = target.value;
      if (target.dataset.pick === undefined) collect();
    }
  });

  document.addEventListener('change', async (e) => {
    const target = e.target;
    if (!target || !target.dataset) return;
    const ds = target.dataset;
    if (ds.mkCheck && S.mk) { S.mk[ds.mkCheck] = target.checked; const p = document.getElementById('mk-preview'); if (p) p.innerHTML = mkPreview(); return; }
    if (ds.mkPick && S.mk) {
      const m = S.mk, v = target.value;
      try {
        if (ds.mkPick === 'bot') { Object.assign(m, { bot: v, guild: '', channel: '', guilds: [], channels: [] }); if (v) m.guilds = (await api(`/api/bots/${v}`)).servers || []; }
        else if (ds.mkPick === 'guild') { Object.assign(m, { guild: v, channel: '', channels: [] }); if (v) m.channels = (await api(`/api/bots/${m.bot}/channels?guild=${encodeURIComponent(v)}`)).channels || []; }
        else m.channel = v;
      } catch (err) { toast(err.message || 'Erreur.', 'error'); }
      renderContent();
      return;
    }
    if (ds.alert) {
      const next = { ...S.alerts, [ds.alert]: target.checked };
      try { S.alerts = (await api('/api/alerts', { method: 'POST', body: next })).prefs; toast('Alertes enregistrées.', 'success'); }
      catch (err) { target.checked = !target.checked; toast(err.message, 'error'); }
      return;
    }
    if (ds.filePick !== undefined || ds.fileAll !== undefined) {
      const boxes = [...document.querySelectorAll('[data-file-pick]')];
      const i = boxes.indexOf(target);
      // Maj + clic coche tout ce qui est entre les deux lignes.
      const range = ds.fileAll !== undefined ? boxes : S.shift && S.lastPick >= 0 && S.lastPick < boxes.length ? boxes.slice(Math.min(i, S.lastPick), Math.max(i, S.lastPick) + 1) : [target];
      range.forEach(b => (target.checked ? S.picked.add(b.dataset.filePick) : S.picked.delete(b.dataset.filePick)));
      S.lastPick = i;
      refreshPicks();
      return;
    }
    if (target.id === 'file-input') {
      await sendFiles(target.files).catch(e2 => toast(e2.message, 'error'));
      target.value = '';
      return;
    }
    if (ds.image !== undefined) {
      if (!target.files[0]) return;
      try {
        const url = await readImage(target.files[0], ds.image);
        target.closest('.img-pick').querySelector('.img-prev').innerHTML = `<img src="${url}" alt="">`;
        collect();
      } catch (e2) { toast(e2.message, 'error'); }
      target.value = '';
    } else if (ds.pick !== undefined) {
      const opt = target.selectedOptions[0];
      if (!opt || !opt.value) return;
      target.parentNode.querySelector('.chips').insertAdjacentHTML('beforeend', chipHtml(opt.value, opt.textContent));
      opt.hidden = true;
      target.value = '';
      collect();
    } else if (ds.serverPick !== undefined) {
      const gid = target.value;
      target.value = S.page.gid;
      go(hashOf({ ...S.page, gid }));
    } else if (ds.secPick !== undefined) {
      go(hashOf({ ...S.page, section: target.value }));
    } else if (ds.errorbot !== undefined) {
      S.errorBot = target.value;
      loadAll();
    } else if (ds.viewSelect !== undefined) {
      go(`#/${target.value}`);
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
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (document.documentElement.classList.contains('menu-open')) setMenu(false); else closeModal(); }
    if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey) && S.view === 'files' && S.file) {
      e.preventDefault();
      saveOpenFile().catch(e2 => toast(e2.message, 'error'));
    }
    // Tab indente ; Échap puis Tab sort de l'éditeur au clavier.
    const area = e.target.id === 'file-text' && !e.target.readOnly ? e.target : null;
    if (area && e.key === 'Tab' && !e.shiftKey && !area.dataset.leave) {
      e.preventDefault();
      area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (area) { if (e.key === 'Escape') area.dataset.leave = '1'; else if (e.key !== 'Tab') delete area.dataset.leave; }
  });

  document.addEventListener('scroll', (e) => {
    if (e.target.id === 'file-text') e.target.previousElementSibling.scrollTop = e.target.scrollTop;
  }, true);

  // Glisser des fichiers sur la liste les envoie dans le dossier ouvert.
  document.addEventListener('dragover', (e) => {
    const zone = S.view === 'files' && document.querySelector('[data-drop]');
    if (!zone || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    zone.classList.add('over');
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.querySelectorAll('.over').forEach(z => z.classList.remove('over')); });
  document.addEventListener('drop', (e) => {
    const zone = S.view === 'files' && document.querySelector('[data-drop]');
    if (!zone || !e.dataTransfer.files.length) return;
    e.preventDefault();
    zone.classList.remove('over');
    sendFiles(e.dataTransfer.files).catch(e2 => toast(e2.message, 'error'));
  });

  // ---------------------------------- démarrage ----------------------------------

  // Avec une bannière, la barre du haut s'efface en haut de page et redevient pleine dès qu'on descend.
  const scrolled = () => document.documentElement.classList.toggle('scrolled', scrollY > 24);
  addEventListener('scroll', scrolled, { passive: true });
  scrolled();

  async function boot() {
    try {
      const st = await api('/api/state');
      S.brand = st.brand || 'Glow Bots';
      S.configured = Boolean(st.configured);
      S.app = Number(st.app) || 0;
      S.shop = st.shop;
      S.brandAvatar = st.brandAvatar || null;
      S.me = st.user || null;
      if (st.banner && /^https:\/\/cdn\.discordapp\.com\/[\w\-./?=&]+$/.test(st.banner)) {
        document.documentElement.style.setProperty('--banner', `url("${st.banner}")`);
        document.documentElement.classList.add('has-banner');
      }
      if (!S.me) {
        render();
        return;
      }
      S.view = 'overview';
      S.errorBot = '';
      S.confirm = null;
      S.detail = null;
      S.page = null;
      S.cfg = null;
      S.draft = {};
      S.modal = null;
      await Promise.all([applyRoute(), loadAll()]);
    } catch (e) {
      if (APP) { app.innerHTML = APP.lost(e.message); return; }
      app.innerHTML = `<div class="boot"><p>Impossible de charger le panneau : ${esc(e.message)}</p><button class="btn" type="button" data-action="reload">Réessayer</button></div>`;
    }
  }

  // Le panneau garde la session active et se rafraîchit tout seul,
  // sauf si l'utilisateur remplit un champ ou a un bloc ouvert.
  function panelBusy() {
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.id !== 'search') return true;
    // Un champ rempli puis quitté (clavier fermé sur téléphone) ne doit pas se vider.
    if ([...document.querySelectorAll('#content input, #content textarea')].some(x => (x.type === 'checkbox' ? x.checked !== x.defaultChecked : x.value.toLowerCase() !== x.defaultValue.toLowerCase()))) return true;
    return Boolean(document.querySelector('#content details[open]'));
  }

  setInterval(() => {
    if (S.me && !document.hidden && S.view !== 'bot' && S.view !== 'monitor' && S.view !== 'live' && S.view !== 'app' && S.view !== 'files' && S.view !== 'manager' && S.view !== 'sales' && !S.confirm && !panelBusy()) loadAll();
  }, 20000);

  if (APP) {
    APP.start({
      S, esc, api, go, boot, render, toast, productBadge, statePill, colorOf, helloText, filteredBots, viewTitle, handleBotAction, askBulk, loadAll, renderContent,
      fmtNum, fmtCount, fmtRemaining, fmtDate, fmtAgo, duration, mo, lineChart, viewSwitchBtn, themeSwitchHtml, ICONS, STATE_META, foldMaintenance, isDirty,
    });
  } else boot();
  window.glowLang?.(lang());
  setTimeout(ping, 1500);
  // Halo qui suit la souris sur les cartes
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest && e.target.closest('.bot-card, .stat-card, .card, .hero-card, .login-card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--x', `${e.clientX - r.left}px`);
    card.style.setProperty('--y', `${e.clientY - r.top}px`);
  }, { passive: true });
})();
