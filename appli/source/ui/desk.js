// L'interface de l'appli Windows. Les données viennent de l'API du manager, à travers le programme (src/app/bridge.rs) :
// la page ne connaît ni l'adresse du manager ni la session. Les pages de réglages, de fichiers et de statistiques
// sont celles de app.js, le même fichier que le site.
(() => {
  'use strict';

  const root = document.documentElement;
  const native = window.chrome && chrome.webview;
  const tell = m => native && native.postMessage(m);
  let K = null;             // les outils de app.js
  let N = null;             // l'état de l'appli : réglages, version, connexion
  let gate = '';            // '', 'wait' (Discord ouvert dans le navigateur)
  let gateError = '';
  let auto = true;          // au premier lancement, la connexion Discord s'ouvre toute seule
  let ping = null;          // temps de réponse du manager
  let shown = '';
  let live = null;
  let fresh = '';           // version prête à installer

  const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
  root.dataset.theme = store('gp_theme') === 'clair' ? 'clair' : 'aurore';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = () => { root.dataset.motion = (N && N.set.animations) || !reduced.matches ? 'on' : 'off'; };
  motion();
  // Le verre : 0 = clair, 100 = teinté.
  const glass = n => root.style.setProperty('--v', String(Math.min(100, Math.max(0, Number(n) || 0)) / 100));
  // La barre de titre de Windows suit le thème.
  const sayTheme = () => tell({ theme: root.dataset.theme });
  new MutationObserver(sayTheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  // La barre du haut devient unie quand le contenu passe dessous.
  document.addEventListener('scroll', e => { if (e.target.id === 'd-main') e.target.classList.toggle('under', e.target.scrollTop > 6); }, true);

  const icon = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const I = {
    overview: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z', bots: 'M5 9h14v10H5zM12 9V5M9 14h.01M15 14h.01M2.5 13v3M21.5 13v3', servers: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
    live: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.6-7 12.4-7 13 0M16 4.5a3.5 3.5 0 010 6M18 14c2.2.8 3.3 3 3.5 6', monitor: 'M3 12h4l3-8 4 16 3-8h4', errors: 'M12 3l10 18H2zM12 10v5M12 18h.01',
    audit: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l4 2', blacklist: 'M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12', files: 'M3 6h7l2 3h9v10H3z',
    sales: 'M4 20V10M10 20V4M16 20v-7M21 20H3', manager: 'M12 3l7 4v10l-7 4-7-4V7zM12 12l7-4M12 12v9M12 12L5 8', news: 'M12 3l2.4 5.6L20 9.3l-4.4 3.9 1.3 5.9L12 16l-4.9 3.1 1.3-5.9L4 9.3l5.6-.7z',
    app: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', account: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-8 15-8 16 0', start: 'M8 5l11 7-11 7z', stop: 'M7 7h10v10H7z', restart: 'M20 11a8 8 0 10-2 6M20 5v6h-6',
  };
  const ONLINE = b => b.state === 'online' || b.state === 'starting';
  const BLOCKED = b => ['suspended', 'expired', 'no_token'].includes(b.state);

  // ---------------------------------------------------------------- cadre

  function groups() {
    const { S } = K, me = S.me;
    return [
      ['Gérer', [['overview', 'Accueil'], ['bots', me.isOwner ? 'Tous les bots' : 'Mes bots'], ['servers', 'Serveurs']]],
      ['Surveiller', [...(me.isOwner ? [['live', 'En direct']] : []), ['monitor', 'Performances'], ['errors', 'Erreurs'], ['audit', 'Historique']]],
      ...(me.isOwner ? [['Owner', [['sales', 'Ventes'], ['manager', 'Manager'], ['blacklist', 'Blacklist'], ...(me.files ? [['files', 'Fichiers']] : [])]]] : []),
    ];
  }
  const pages = () => [...groups().flatMap(g => g[1]), ['account', 'Mon compte'], ['app', 'Réglages de l’appli']];

  function shell() {
    const { S, esc, productBadge, ICONS } = K, me = S.me;
    const inBots = S.view === 'bots' || S.view === 'bot';
    const item = ([id, label]) => `<button type="button" class="d-nav" data-view="${id}" title="${label}" ${S.view === id || (S.view === 'bot' && id === 'bots') ? 'aria-current="page"' : ''}>${icon(I[id])}<span>${label}</span></button>`;
    const searchable = ['servers', 'errors', 'blacklist', 'audit', 'files'].includes(S.view);
    return `
      <div class="d-shell${inBots ? ' with-list' : ''}${S.view === 'bot' ? ' on-bot' : ''}">
        <aside class="d-side">
          <div class="d-brand">${productBadge('Manager', S.brandAvatar)}<span>${esc(S.brand)}</span></div>
          <button type="button" class="d-find" data-desk="palette"><span>${ICONS.search}</span><span class="d-find-text">Aller à…</span><kbd>Ctrl K</kbd></button>
          <nav aria-label="Pages">${groups().map(([name, list]) => `<div class="d-group"><div class="d-group-name">${name}</div>${list.map(item).join('')}</div>`).join('')}</nav>
          <div class="d-foot">
            ${item(['app', 'Réglages de l’appli'])}
            <button type="button" class="d-me" data-view="account" title="Mon compte" ${S.view === 'account' ? 'aria-current="page"' : ''}><img src="${esc(me.avatar)}" alt=""><span><b>${esc(me.globalName || me.username)}</b><small>${me.isOwner ? 'Owner' : me.clientMode ? 'Mode client' : 'Client'}</small></span></button>
          </div>
        </aside>
        ${inBots ? `<section class="d-list" aria-label="Bots">
          <div class="d-list-head"><input id="d-search" type="search" placeholder="Chercher un bot" aria-label="Chercher un bot" value="${esc(S.search)}" autocomplete="off">
            <div class="d-filters" role="group" aria-label="Filtrer">${[['all', 'Tous'], ['online', 'En ligne'], ['stopped', 'Arrêtés'], ['expired', 'Expirés']].map(([id, l]) => `<button type="button" data-desk="filter" data-id="${id}" aria-pressed="${S.filter === id}">${l}</button>`).join('')}</div></div>
          <div class="d-rows" id="d-rows"></div>
        </section>` : ''}
        <main class="d-main" id="d-main">
          ${me.clientMode ? '<div class="d-strip"><span><b>Mode client</b> : tu vois seulement tes bots, avec les droits d’un client.</span><button class="btn small" data-action="view-owner">Revenir en mode owner</button></div>' : ''}
          ${root.dataset.motion === 'off' && !store('desk_calm') ? '<div class="d-strip"><span>Windows coupe les animations, donc l’appli ne bouge pas.</span><div><button class="btn small primary" type="button" data-desk="move">Activer les animations</button><button class="btn small ghost" type="button" data-desk="calm">Laisser comme ça</button></div></div>' : ''}
          ${fresh ? `<div class="d-strip" id="d-fresh"><span><b>La version ${esc(fresh)} est prête.</b> ${N.set.maj ? 'Elle s’installe toute seule quand tu n’utilises plus l’appli.' : ''}</span><button class="btn small primary" type="button" data-desk="install">Redémarrer maintenant</button></div>` : ''}
          ${S.view === 'bot' ? '' : `<header class="d-head"><h1>${esc(K.viewTitle())}</h1>${searchable ? `<label class="search"><span>${ICONS.search}</span><input id="search" type="search" placeholder="Rechercher" aria-label="Rechercher" value="${esc(S.search)}" autocomplete="off"></label>` : ''}</header>`}
          <section id="content" class="content"></section>
        </main>
        <footer class="d-status" id="d-status"></footer>
      </div>`;
  }

  // app.js vient de dessiner : on remplit ce qui est à nous.
  function drawn() {
    const { S } = K;
    const c = document.getElementById('content');
    if (!c || !S.me) return;
    if (!c.childElementCount) K.renderContent();
    rows();
    status();
    const key = `${S.view}/${S.page ? `${S.page.id}/${S.page.tab}` : ''}`;
    if (key !== shown) {
      shown = key;
      c.classList.add('enter');
      setTimeout(() => c.classList.remove('enter'), 700);
    }
  }

  function rows() {
    const el = document.getElementById('d-rows');
    if (!el) return;
    const { S, esc, productBadge, STATE_META } = K;
    const list = K.filteredBots();
    const html = list.map(b => {
      const on = S.page && Number(S.page.id) === Number(b.id);
      const tag = on ? S.page.tab : 'apercu';
      const left = b.expired ? 'expiré' : b.remainingMs != null ? K.fmtRemaining(b.remainingMs) : '';
      return `<a class="d-row" href="#/bot/${esc(b.id)}/${esc(tag)}" data-bot="${esc(b.id)}" ${on ? 'aria-current="true"' : ''}>${productBadge(b.product, b.avatar, b.state)}<span class="d-row-main"><b>${esc(b.name || b.product)}</b><small>${esc(b.product)}${left ? `, ${esc(left)}` : ''}</small></span><i class="d-dot ${(STATE_META[b.state] || ['', 'muted'])[1]}" title="${esc((STATE_META[b.state] || ['?'])[0])}"></i></a>`;
    }).join('') || `<p class="hint">${S.overview ? 'Aucun bot ici.' : 'Chargement…'}</p>`;
    if (el.dataset.html === html) return;
    el.innerHTML = html;
    el.dataset.html = html;
    const cur = el.querySelector('[aria-current]');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  function status() {
    const el = document.getElementById('d-status');
    if (!el) return;
    const { S, esc } = K, b = (S.overview && S.overview.bots) || {};
    const lost = ping === false;
    el.innerHTML = `<span class="d-link ${lost ? 'danger' : 'ok'}"><i class="d-dot ${lost ? 'danger' : 'ok'}"></i>${lost ? 'Manager injoignable' : 'Relié au manager'}</span>${ping ? `<span>${ping} ms</span>` : ''}
      <span>${b.total != null ? `${K.fmtNum(Number(b.online) || 0)} sur ${K.fmtNum(b.total)} bots en ligne` : ''}</span>
      <span class="d-grow"></span><button type="button" data-action="refresh">Actualiser</button><span>Version ${esc(N.version)}</span>`;
  }

  // ---------------------------------------------------------------- accueil

  function ring(on, total) {
    const r = 52, len = 2 * Math.PI * r, part = total ? on / total : 0;
    return `<svg class="d-ring" viewBox="0 0 128 128" role="img" aria-label="${on} bots en ligne sur ${total}"><circle cx="64" cy="64" r="${r}"/><circle class="on" cx="64" cy="64" r="${r}" stroke-dasharray="${(len * part).toFixed(1)} ${len.toFixed(1)}" ${part ? '' : 'hidden'}/><text x="64" y="66">${K.fmtNum(on)}</text><text class="of" x="64" y="85">sur ${K.fmtNum(total)}</text></svg>`;
  }

  function spark(points) {
    if (points.length < 2) return '<div class="d-spark"></div>';
    const max = Math.max(...points) * 1.15 || 1;
    const p = points.map((v, i) => `${(i / (points.length - 1) * 200).toFixed(1)},${(44 - v / max * 42).toFixed(1)}`);
    return `<svg class="d-spark" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="M0,46L${p.join('L')}L200,46Z"/><path d="M${p.join('L')}"/></svg>`;
  }

  function home() {
    const { S, esc, fmtNum } = K, o = S.overview, me = S.me;
    if (!o) return '<div class="d-gate small"><div class="spinner"></div></div>';
    const b = o.bots || {}, owner = o.scope === 'owner', p = S.monitor && S.monitor.process;
    const on = (Number(b.online) || 0) + (Number(b.starting) || 0), total = Number(b.total) || 0;
    const tile = (view, label, value, sub, extra) => `<button type="button" class="d-tile" data-view="${view}"><span class="d-tile-label">${label}</span><b>${value}</b><small>${sub}</small>${extra || ''}</button>`;
    const tiles = [
      p ? tile('monitor', 'RAM', K.mo(p.ram), `sur ${K.mo(p.ramLimit)}`, spark(p.history.slice(-60).map(h => h.ram))) : '',
      p ? tile('monitor', 'CPU', `${p.cpu.toLocaleString('fr-FR')} %`, `${p.cores} cœur${p.cores > 1 ? 's' : ''}`, spark(p.history.slice(-60).map(h => h.cpu))) : '',
      live ? tile('live', 'En direct', fmtNum(live.online.length), live.online.length > 1 ? 'personnes connectées' : 'personne connectée', `<span class="d-faces">${live.online.slice(0, 6).map(x => `<img src="${esc(x.avatar)}" alt="" title="${esc(x.name)}">`).join('')}</span>`) : '',
      owner ? tile('servers', 'Serveurs', fmtNum(o.servers ? o.servers.count : 0), `${fmtNum(o.clients)} client${o.clients > 1 ? 's' : ''}`) : tile('servers', 'Serveurs', fmtNum(((S.servers && S.servers.servers) || []).length), 'avec tes bots'),
      owner ? '' : tile('bots', 'Expirent bientôt', fmtNum(Number(o.expiringTotal) || 0), 'dans les prochains jours'),
      owner ? '' : tile('errors', 'Erreurs', fmtNum((S.errors && S.errors.total) || 0), 'dans le journal'),
    ].join('');

    const bots = S.bots || [];
    const watch = [
      ...bots.filter(x => ['offline', 'no_token', 'suspended', 'expired'].includes(x.state)).map(x => [x, (K.STATE_META[x.state] || ['?'])[0], 'danger']),
      ...(o.expiring || []).filter(x => x.state !== 'expired').map(x => [x, `expire dans ${K.fmtRemaining(x.remainingMs)}`, 'warn']),
    ].slice(0, 7);
    const line = (x, text, cls) => `<a class="d-line" href="#/bot/${esc(x.id)}/apercu">${K.productBadge(x.product, x.avatar, x.state)}<b>${esc(x.name || x.product)}</b><span class="pill ${cls}">${esc(text)}</span></a>`;
    const last = ((S.audit && S.audit.entries) || []).slice(0, 7).map(e => `<div class="d-line"><b>${esc(e.detail || e.action)}</b><small>${esc(e.actor || '')}, ${esc(K.fmtAgo(e.at))}</small></div>`).join('');
    return `
      <div class="d-hello">
        ${ring(on, total)}
        <div class="d-hello-text"><h2>Salut ${esc(me.globalName || me.username)} !</h2><p>${esc(K.helloText(b))}</p>
          <div class="hero-actions"><button class="btn primary" type="button" data-view="bots">Gérer ${owner ? 'les bots' : 'mes bots'}</button><button class="btn" type="button" data-desk="bulk" data-id="start">Tout démarrer</button><button class="btn" type="button" data-desk="bulk" data-id="restart">Tout redémarrer</button></div></div>
        <div class="d-crew" aria-hidden="true">${bots.filter(ONLINE).slice(0, 9).map((x, i) => `<a href="#/bot/${esc(x.id)}/apercu" tabindex="-1" style="--i:${i}">${K.productBadge(x.product, x.avatar, x.state)}</a>`).join('')}</div>
      </div>
      <div class="d-tiles">${tiles}</div>
      <div class="d-two">
        <section class="card"><h3 class="card-title">À surveiller</h3>${watch.map(w => line(...w)).join('') || '<p class="hint">Tout va bien : aucun bot arrêté par erreur, aucun abonnement qui se termine.</p>'}</section>
        <section class="card"><h3 class="card-title">Dernières actions</h3>${last || '<p class="hint">Rien pour l’instant.</p>'}</section>
      </div>
      ${owner ? K.foldMaintenance(o) : ''}`;
  }

  // Toutes les 5 secondes sur l'accueil.
  async function tick() {
    const { S } = K;
    if (document.querySelector('#content details[open] :focus, #content input:focus')) return;
    const [m, l] = await Promise.all([K.api('/api/monitor'), S.me.isOwner ? K.api('/api/live') : null]);
    S.monitor = m;
    live = l;
    if (S.view === 'overview' && !document.querySelector('#content details[open]')) K.renderContent();
  }

  function pickBot() {
    const { S } = K;
    return `<div class="d-pick"><h2>${S.bots.length ? 'Choisis un bot dans la liste' : S.overview ? 'Pas encore de bot' : 'Chargement…'}</h2>
      <p class="hint">${S.bots.length ? 'Clic droit sur un bot pour le démarrer, l’arrêter ou le redémarrer.' : 'Tes bots apparaîtront ici dès que tu en auras un.'}</p>
      ${S.bots.length ? '<div class="hero-actions"><button class="btn" type="button" data-desk="bulk" data-id="start">Tout démarrer</button><button class="btn" type="button" data-desk="bulk" data-id="restart">Tout redémarrer</button><button class="btn danger" type="button" data-desk="bulk" data-id="stop">Tout arrêter</button></div>' : ''}</div>`;
  }

  // ---------------------------------------------------------------- réglages de l'appli

  function settings() {
    const { esc } = K, s = N.set;
    const flip = (key, title, sub) => `<label class="d-opt"><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" class="switch" data-set="${key}" ${s[key] ? 'checked' : ''}></label>`;
    const pick = (key, title, list) => `<label class="d-opt"><span><b>${title}</b></span><select class="filter-select" data-set="${key}">${list.map(([v, l]) => `<option value="${v}" ${String(s[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    const sizes = [...new Set([80, 90, 100, 110, 125, 150, s.taille])].sort((a, b) => a - b).map(n => [n, `${n} %`]);
    return `<div class="d-settings">
      <section class="card"><h3 class="card-title">Fenêtre</h3>
        ${flip('windows', 'Ouvrir avec Windows', 'L’appli se lance quand tu allumes le PC')}${flip('ranger', 'Garder près de l’heure', 'Fermer la fenêtre la range au lieu de quitter. Clic droit sur l’icône : tes bots')}${flip('dessus', 'Toujours au-dessus', 'La fenêtre reste devant les autres')}
        ${pick('ouvrir', 'Page d’ouverture', [['overview', 'Accueil'], ['bots', 'Bots'], ['servers', 'Serveurs'], ['monitor', 'Performances'], ['last', 'La dernière ouverte']])}</section>
      <section class="card"><h3 class="card-title">Apparence</h3>
        <div class="d-opt"><span><b>Thème</b></span>${K.themeSwitchHtml()}</div><div class="d-opt"><span><b>Verre</b><small>Clair pour voir à travers, teinté pour mieux lire</small></span><label class="d-glass"><span>Clair</span><input type="range" min="0" max="100" step="5" data-set="verre" value="${esc(s.verre)}" aria-label="Verre, de clair à teinté"><span>Teinté</span></label></div>${pick('taille', 'Taille', sizes)}
        ${flip('animations', 'Toujours montrer les animations', 'Même si Windows les coupe')}</section>
      <section class="card"><h3 class="card-title">L’île</h3>
        ${flip('ile', 'Montrer l’île', 'L’heure, tes bots, la musique et un minuteur en haut de l’écran')}<div class="d-more" id="d-ile" ${s.ile ? '' : 'hidden'}>${pick('ile_taille', 'Taille de l’île', [['petite', 'Petite'], ['normale', 'Normale'], ['grande', 'Grande']])}${flip('ile_notifs', 'Les notifs des autres applis', 'Elles restent sur ton PC')}${flip('ile_texte', 'Montrer leur texte', 'Sinon, seulement « Nouvelle notif »')}</div></section>
      <section class="card"><h3 class="card-title">Alertes</h3>
        ${flip('alertes', 'Alertes Windows', 'Quand un bot tombe ou revient, et 3 jours avant la fin d’un abonnement')}</section>
      <section class="card"><h3 class="card-title">Statut Discord</h3>
        ${flip('statut', 'Montrer que je suis sur le panel')}<div class="d-more" id="d-statut" ${s.statut ? '' : 'hidden'}>${flip('statut_page', 'Ce que je fais', 'Par exemple « Règle un bot », jamais son nom')}${flip('statut_temps', 'Depuis combien de temps')}${flip('statut_bouton', 'Bouton « Rejoindre Glow Bots »')}</div></section>
      <section class="card"><h3 class="card-title">Connexion</h3>
        <div class="d-opt"><span><b>Compte Discord</b><small>Oublie la connexion sur ce PC</small></span><button class="btn small" type="button" data-action="logout">Se déconnecter</button></div>
        ${K.viewSwitchBtn(true) ? `<div class="d-opt"><span><b>Vue client</b><small>Voir le panel comme un client</small></span>${K.viewSwitchBtn(true)}</div>` : ''}
        <form class="d-address" data-desk-form="address"><label for="d-addr">Adresse du manager</label><div class="inline-form"><input id="d-addr" name="address" value="${esc(N.panel.replace(/^http:\/\//, ''))}" autocomplete="off" spellcheck="false"><button class="btn small" type="submit">Changer</button></div><p class="hint" id="d-addr-say">Si elle change, <code>/site</code> sur Discord donne la nouvelle.</p></form></section>
      <section class="card"><h3 class="card-title">Mises à jour</h3>
        ${flip('maj', 'Mises à jour automatiques', 'L’appli télécharge la nouvelle version et redémarre quand tu ne l’utilises pas')}
        <div class="d-opt"><span><b>Version ${esc(N.version)}</b><small id="d-look-say" role="status">${fresh ? `La version ${esc(fresh)} est prête` : ''}</small></span><button class="btn small" type="button" data-desk="${fresh ? 'install' : 'look'}">${fresh ? 'Redémarrer' : 'Chercher'}</button></div>
        <div class="d-opt"><span><b>Quoi de neuf</b><small>Ce qui a changé dans les dernières versions</small></span><button class="btn small" type="button" data-desk="news">Voir</button></div></section></div>`;
  }

  // ---------------------------------------------------------------- quoi de neuf

  // La plus récente en premier. À compléter à chaque version.
  const NEWS = [
    ['2.2', [
      ['app', 'Tout en verre', 'L’appli prend le style d’iOS 27 : volets en verre, boutons en capsule, icônes en couleur. Règle la transparence dans Réglages de l’appli.'],
      ['monitor', 'Nouvelle île', 'Elle est en verre aussi. Passe la souris dessus : la date, tes bots, un minuteur et la musique, avec les commandes.'],
      ['errors', 'L’île ne s’inquiète plus pour rien', 'Elle passe au rouge seulement si un bot qui tournait est vraiment tombé.'],
    ]],
    ['2.1', [
      ['bots', 'Alertes Windows', 'Un bot tombe, il revient, ou son abonnement finit dans 3 jours : une alerte s’affiche. Clique dessus pour ouvrir sa page.'],
      ['restart', 'Tes bots près de l’heure', 'Clic droit sur l’icône Glow Bots : redémarrer un bot ou tous, sans ouvrir la fenêtre.'],
      ['monitor', 'Les bots dans l’île', 'L’île montre combien de bots sont en ligne, en vert, ou en rouge si l’un d’eux est tombé.'],
      ['sales', 'Page Ventes', 'Pour les owners : l’argent reçu par jour et par mois, et les bots les plus vendus.'],
      ['manager', 'Page Manager', 'Pour les owners : prix, codes promo, salons, rôles, émojis et réglages du manager, au même endroit.'],
      ['errors', 'Débogage des bots', 'Pour les owners : la console d’un bot, le journal Discord, ses permissions et ses données.'],
      ['start', 'Mises à jour toutes seules', 'Les prochaines versions s’installent sans rien faire, quand tu n’utilises pas l’appli.'],
    ]],
  ];

  function news() {
    closeNews();
    const box = document.createElement('div');
    box.className = 'd-news-wrap';
    box.dataset.desk = 'news-close';
    box.innerHTML = `<div class="d-news" role="dialog" aria-modal="true" aria-labelledby="d-news-t"><h2 id="d-news-t">Quoi de neuf dans Glow Bots ${K.esc(NEWS[0][0])}</h2>
      ${NEWS.map(([v, list], i) => `${i ? `<h3>Version ${K.esc(v)}</h3>` : ''}<ul>${list.map(([ic, t, d]) => `<li><span class="d-news-ico">${icon(I[ic])}</span><span><b>${K.esc(t)}</b><small>${K.esc(d)}</small></span></li>`).join('')}</ul>`).join('')}
      <button class="btn primary" type="button" data-desk="news-close">C’est parti</button></div>`;
    document.body.append(box);
    box.querySelector('.btn').focus();
  }
  function closeNews() { const b = document.querySelector('.d-news-wrap'); if (b) b.remove(); }

  // ---------------------------------------------------------------- connexion

  const robot = '<svg class="d-robot" viewBox="0 0 120 112" aria-hidden="true"><path class="ant" d="M60 26V12"/><circle class="bulb" cx="60" cy="9" r="7"/><rect class="ear" x="4" y="52" width="14" height="28" rx="7"/><rect class="ear" x="102" y="52" width="14" height="28" rx="7"/><rect class="head" x="14" y="24" width="92" height="80" rx="28"/><rect class="face" x="26" y="38" width="68" height="50" rx="20"/><g class="eyes"><circle cx="47" cy="58" r="7"/><circle cx="73" cy="58" r="7"/></g><path class="smile" d="M49 74q11 9 22 0"/></svg>';

  function login() {
    const { S, esc } = K;
    if (S.app === 0) return `<div class="d-gate">${robot}<h1>Le manager doit être mis à jour</h1><p>Lance <code>/sync</code> sur Discord, redémarre le manager, puis réessaie.</p><button class="btn primary" type="button" data-desk="retry">Réessayer</button></div>`;
    if (!S.configured) return `<div class="d-gate">${robot}<h1>Le manager démarre</h1><p>Il n’est pas encore relié à Discord.</p><button class="btn primary" type="button" data-desk="retry">Réessayer</button></div>`;
    if (auto && !N.known && !gate) { auto = false; gate = 'wait'; setTimeout(() => tell({ login: true })); }
    auto = false;
    return `<div class="d-gate">${robot}<h1>${gate ? 'Continue dans ton navigateur' : 'Glow Bots'}</h1>
      <p>${gate ? 'Clique sur « Autoriser » dans la page Discord qui vient de s’ouvrir. L’appli s’ouvrira toute seule.' : 'Connecte-toi avec Discord pour gérer tes bots.'}</p>
      ${gateError ? `<p class="d-bad" role="alert">${esc(gateError)}</p>` : ''}
      <button class="btn-discord" type="button" data-desk="login">${gate ? 'Rouvrir la page Discord' : 'Se connecter avec Discord'}</button></div>`;
  }

  function lost(message) {
    ping = false;
    setTimeout(() => { if (ping === false && document.querySelector('.d-lost')) K.boot(); }, 8000);
    return `<div class="d-gate d-lost">${robot}<h1>Le manager ne répond pas</h1><p>${K.esc(message.replace('Le manager ne répond pas. ', ''))}</p><button class="btn primary" type="button" data-desk="retry">Réessayer</button>
      <form class="d-address" data-desk-form="address"><label for="d-addr">Adresse du manager</label><div class="inline-form"><input id="d-addr" name="address" value="${K.esc(N.panel.replace(/^http:\/\//, ''))}" autocomplete="off" spellcheck="false"><button class="btn small" type="submit">Changer</button></div><p class="hint" id="d-addr-say"></p></form></div>`;
  }

  // ---------------------------------------------------------------- Ctrl K, clic droit

  const palRoot = document.getElementById('palette-root');
  let found = [], at = 0;

  function choices(q) {
    const { S } = K;
    const list = pages().map(([id, label]) => ({ label, sub: 'Page', icon: icon(I[id]), run: () => K.go(`#/${id}`) }));
    for (const b of S.bots || []) {
      const name = b.name || b.product, badge = K.productBadge(b.product, b.avatar, b.state);
      list.push({ label: name, sub: `${b.product}, n°${b.id}`, icon: badge, run: () => K.go(`#/bot/${b.id}/apercu`) });
      if (!q) continue;
      list.push({ label: `Régler ${name}`, sub: `n°${b.id}`, icon: badge, run: () => K.go(`#/bot/${b.id}/reglages`) });
      if (ONLINE(b)) list.push({ label: `Arrêter ${name}`, sub: `n°${b.id}`, icon: badge, run: () => K.handleBotAction('stop', b.id) });
      if (!BLOCKED(b)) list.push({ label: `${ONLINE(b) ? 'Redémarrer' : 'Démarrer'} ${name}`, sub: `n°${b.id}`, icon: badge, run: () => K.handleBotAction(ONLINE(b) ? 'restart' : 'start', b.id) });
    }
    const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = plain(q).split(/\s+/).filter(Boolean);
    return list.filter(x => { const t = plain(`${x.label} ${x.sub}`); return words.every(w => t.includes(w)); })
      .sort((a, b) => plain(b.label).startsWith(words[0] || '\n') - plain(a.label).startsWith(words[0] || '\n')).slice(0, 9);
  }

  function palette() {
    if (!K.S.me || palRoot.childElementCount) return closePalette();
    palRoot.innerHTML = '<div class="d-pal-back" data-desk="pal-close"><div class="d-pal" role="dialog" aria-modal="true" aria-label="Aller à"><input id="d-pal" type="text" placeholder="Une page, un bot, « démarrer… »" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="d-found"><div id="d-found" role="listbox"></div></div></div>';
    const input = palRoot.querySelector('input');
    const draw = () => {
      palRoot.querySelector('#d-found').innerHTML = found.map((x, i) => `<div class="d-pal-row" role="option" id="d-f${i}" data-desk="pal-go" data-i="${i}" aria-selected="${i === at}">${x.icon}<b>${K.esc(x.label)}</b><small>${K.esc(x.sub)}</small></div>`).join('') || '<p class="hint">Rien trouvé.</p>';
      input.setAttribute('aria-activedescendant', `d-f${at}`);
    };
    const look = () => { found = choices(input.value); at = 0; draw(); };
    input.oninput = look;
    input.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % (found.length || 1); draw(); }
      if (e.key === 'Enter' && found[at]) { e.preventDefault(); runFound(at); }
    };
    look();
    input.focus();
  }
  function closePalette() { palRoot.innerHTML = ''; }
  function runFound(i) { const x = found[i]; closePalette(); if (x) x.run(); }

  let menu = null;
  function closeMenu() { if (menu) menu.remove(); menu = null; }
  function openMenu(id, x, y) {
    closeMenu();
    const b = K.S.bots.find(o => Number(o.id) === Number(id));
    if (!b) return;
    const on = ONLINE(b), no = BLOCKED(b) ? 'disabled' : '';
    const go = (tab, label) => `<button type="button" role="menuitem" data-desk="menu-tab" data-id="${b.id}" data-tab="${tab}">${label}</button>`;
    const act = (a, label, dis) => `<button type="button" role="menuitem" data-desk="menu-act" data-id="${b.id}" data-do="${a}" ${dis || ''}>${icon(I[a])}${label}</button>`;
    menu = document.createElement('div');
    menu.className = 'd-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `${on ? act('restart', 'Redémarrer', no) + act('stop', 'Arrêter') : act('start', 'Démarrer', no)}<hr>${go('reglages', 'Réglages')}${go('config', 'Configuration')}${go('perf', 'Performances')}${go('erreurs', 'Erreurs')}${K.S.me.isOwner && !['Raid', 'Dmall', 'Everyone', 'Boost'].includes(b.product) ? go('debug', 'Débogage') : ''}`;
    document.body.append(menu);
    menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
    menu.querySelector('button:not(:disabled)').focus();
  }

  // ---------------------------------------------------------------- événements

  document.addEventListener('contextmenu', e => {
    const row = e.target.closest('[data-bot]');
    if (row) { e.preventDefault(); openMenu(row.dataset.bot, e.clientX, e.clientY); return; }
    // Le menu du navigateur ne sert que pour copier et coller.
    if (!e.target.closest('input, textarea, pre, ink-code') && !String(getSelection())) e.preventDefault();
  });

  document.addEventListener('click', e => {
    if (menu && !menu.contains(e.target)) closeMenu();
    const t = e.target.closest('[data-desk]');
    if (!t || !K) return;
    const what = t.dataset.desk;
    if (what === 'palette') palette();
    else if (what === 'pal-close') { if (e.target === t) closePalette(); }
    else if (what === 'pal-go') runFound(Number(t.dataset.i));
    else if (what === 'filter') { K.S.filter = t.dataset.id; document.querySelectorAll('[data-desk=filter]').forEach(b => b.setAttribute('aria-pressed', String(b === t))); rows(); }
    else if (what === 'bulk') K.askBulk(t.dataset.id);
    else if (what === 'menu-act') { closeMenu(); K.handleBotAction(t.dataset.do, Number(t.dataset.id)); }
    else if (what === 'menu-tab') { closeMenu(); K.go(`#/bot/${t.dataset.id}/${t.dataset.tab}`); }
    else if (what === 'login') { gate = 'wait'; gateError = ''; tell({ login: true }); K.render(); }
    else if (what === 'retry') K.boot();
    else if (what === 'look') { document.getElementById('d-look-say').textContent = 'Je cherche…'; tell({ look: true }); }
    else if (what === 'install') install(true);
    else if (what === 'news') news();
    else if (what === 'news-close') { if (e.target === t || t.tagName === 'BUTTON') closeNews(); }
    else if (what === 'move') { N.set.animations = true; motion(); tell({ set: { animations: true } }); t.closest('.d-strip').remove(); }
    else if (what === 'calm') { store('desk_calm', '1'); t.closest('.d-strip').remove(); }
  });

  document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.set === 'verre') glass(e.target.value); if (e.target.id === 'd-search') { K.S.search = e.target.value; rows(); } });

  document.addEventListener('change', e => {
    const key = e.target.dataset && e.target.dataset.set;
    if (!key) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : key === 'taille' || key === 'verre' ? Number(e.target.value) : e.target.value;
    N.set[key] = v;
    tell({ set: { [key]: v } });
    if (key === 'animations') motion();
    if (key === 'statut') document.getElementById('d-statut').hidden = !v;
    if (key === 'ile') document.getElementById('d-ile').hidden = !v;
  });

  document.addEventListener('submit', e => {
    if (!e.target.dataset.deskForm) return;
    e.preventDefault();
    document.getElementById('d-addr-say').textContent = 'Je vérifie…';
    tell({ panel: e.target.address.value });
  });

  document.addEventListener('keydown', e => {
    if (!K) return;
    if (e.key === 'Escape') { closePalette(); closeMenu(); closeNews(); }
    if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const all = [...menu.querySelectorAll('button:not(:disabled)')];
      all[(all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
    }
    if (!e.ctrlKey || e.altKey || !K.S.me) return;
    if (e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
    const n = Number(e.key);
    if (n >= 1 && pages()[n - 1]) { e.preventDefault(); K.go(`#/${pages()[n - 1][0]}`); }
  });

  if (native) native.addEventListener('message', e => {
    const m = e.data || {};
    if (m.state) {
      const first = !N;
      N = m.state;
      motion();
      glass(N.set.verre);
      sayTheme();
      if (first) { if (!location.hash && N.start) history.replaceState(null, '', N.start); K.boot(); }
    }
    if (m.state && m.state.failed) setTimeout(() => K.toast('La mise à jour n’a pas pu s’installer. Réessaie depuis Réglages de l’appli, ou lance l’installateur à la main.', 'error'), 1200);
    if (m.state && m.state.fresh) setTimeout(() => { if (K.S.me) news(); else K.toast(`Glow Bots est à jour : version ${m.state.version}`); }, 1200);
    if (m.update) { fresh = m.update.version; if (m.update.now) install(false); else if (K.S.me && !K.isDirty()) K.render(); }
    if (m.installNow) install(false);
    if (m.noUpdate) {
      const wait = document.querySelector('.d-updating');
      if (wait) { wait.remove(); K.toast(m.noUpdate, 'error'); }
      const el = document.getElementById('d-look-say');
      if (el) el.textContent = m.noUpdate;
    }
    if (m.logged) { gate = ''; gateError = ''; N.known = true; K.boot(); }
    if (m.loggedOut) { K.S.asClient = false; K.boot(); }
    if (m.loginError) { gate = ''; gateError = m.loginError; K.render(); }
    if (m.panel) { N.panel = m.panel; K.boot(); }
    if (m.panelError) { const el = document.getElementById('d-addr-say'); if (el) el.textContent = m.panelError; }
  });

  // Jamais pendant une connexion ou avec des changements pas enregistrés, sauf si on clique soi-même.
  function install(asked) {
    if (!asked && (gate === 'wait' || (K && K.isDirty()) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.value && !document.hidden)) return;
    if (asked && K.isDirty()) return K.toast('Enregistre ou annule d’abord tes changements.', 'error');
    document.body.insertAdjacentHTML('beforeend', `<div class="d-updating" role="alert">${robot}<h1>Mise à jour</h1><p>L’appli se rouvre dans quelques secondes.</p></div>`);
    setTimeout(() => tell({ install: true }), 900);
  }

  // Temps de réponse et état du lien, à partir des vraies demandes.
  const real = window.fetch;
  window.fetch = async (path, o) => {
    const t = performance.now();
    const res = await real(path, o);
    if (String(path).startsWith('/api/')) {
      const before = ping;
      ping = res.status === 502 ? false : Math.max(1, Math.round(performance.now() - t));
      if ((before === false) !== (ping === false)) status();
    }
    return res;
  };

  window.GLOW_APP = {
    views: { overview: home, bots: pickBot, app: settings },
    headers: () => (K && K.S.asClient ? { 'X-Glow-View': 'client' } : {}),
    login, shell, drawn, lost, tick,
    toTop: () => { const m = document.getElementById('d-main'); if (m) m.scrollTop = 0; },
    logout: () => { gate = ''; auto = false; shown = ''; tell({ logout: true }); },
    start: kit => { K = kit; tell({ ready: true }); },
  };
})();
