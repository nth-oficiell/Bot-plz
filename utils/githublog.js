// Journal GitHub du manager : publie dans le salon config.channels.github
// les pulls (synchronisation au demarrage et via /sync) et les evenements GitHub
// (push, pull request, branches, tags, issues, releases).
// L'API GitHub est interrogee avec ETag : tant que rien ne change, la reponse 304
// ne consomme pas le quota (60 requetes/heure sans token).
const fs = require('fs');
const path = require('path');
const https = require('https');
const { MessageFlags, ButtonBuilder, ButtonStyle } = require('discord.js');
const { text, sep, row, box } = require('./ui');

const OWNER = 'nth-oficiell';
const REPO = 'Bot-plz';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const FOOTER = '© Glow Bots';
const STATE_FILE = process.env.GITHUB_LOG_STATE_FILE || path.join(__dirname, '..', 'data', 'githublog.json');
const POLL_MS = Math.max(30000, Number(process.env.GITHUB_LOG_POLL_MS) || 60000);
const TIMEOUT_MS = 15000;
const MAX_SENDS = 8;
const UA = 'Bot-plz-auto-sync';

const COLORS = {
  sync: 0x6366F1,
  push: 0x6366F1,
  pr: 0x57F287,
  merged: 0x9B59B6,
  closed: 0xED4245,
  create: 0x57F287,
  delete: 0xED4245,
  issue: 0xFEE75C,
  release: 0xEB459E,
  error: 0xED4245,
  neutral: 0x99AAB5,
};

let clientRef = null;
let pendingSync = null;
let timer = null;
let polling = false;
let state = null;
let warnedChannel = false;
let warnedApiAt = 0;
let pendingPayloads = [];
const commitCache = new Map();

function channelId() {
  // Lecture paresseuse : apres un pull de demarrage, la config sur disque peut avoir gagne channels.github.
  let cfg = {};
  try {
    cfg = require('../config');
  } catch {}
  const raw = process.env.GITHUB_LOG_CHANNEL || cfg?.channels?.github || '';
  const id = String(raw).trim();
  return /^\d{15,25}$/.test(id) ? id : '';
}

function shortSha(sha) {
  return String(sha || '').slice(0, 7);
}

function commitUrl(sha) {
  return `https://github.com/${OWNER}/${REPO}/commit/${encodeURIComponent(String(sha || ''))}`;
}

function ts(value) {
  const ms = value ? new Date(value).getTime() : Date.now();
  return Math.floor((Number.isFinite(ms) ? ms : Date.now()) / 1000);
}

function clean(value, max = 300) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function linkLabel(value, max = 160) {
  return clean(value, max).replace(/[\[\]`]/g, '');
}

function quote(value, max = 500) {
  const body = String(value ?? '').trim().slice(0, max);
  if (!body) return '';
  return body.split('\n').map((line) => `> ${line}`).join('\n');
}

function fileNames(list, max = 8) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return '';
  const shown = arr.slice(0, max).map((f) => `\`${clean(f, 80)}\``).join(', ');
  return arr.length > max ? `${shown} +${arr.length - max}` : shown;
}

function compareId(a, b) {
  try {
    const x = BigInt(String(a));
    const y = BigInt(String(b));
    return x > y ? 1 : x < y ? -1 : 0;
  } catch {
    const x = String(a || '');
    const y = String(b || '');
    return x > y ? 1 : x < y ? -1 : 0;
  }
}

function newestId(events) {
  let max = '';
  for (const ev of Array.isArray(events) ? events : []) {
    if (ev?.id && compareId(ev.id, max) > 0) max = String(ev.id);
  }
  return max;
}

function getState() {
  if (state) return state;
  state = { lastEventId: '', etag: '' };
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      if (typeof raw.lastEventId === 'string') state.lastEventId = raw.lastEventId;
      if (typeof raw.etag === 'string') state.etag = raw.etag;
    }
  } catch {}
  return state;
}

function saveState() {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const tmp = `${STATE_FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(getState(), null, 2)}\n`);
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) {
    console.warn('[githublog] état non sauvegardé :', e?.message || e);
  }
}

function warnApi(message) {
  const now = Date.now();
  if (now - warnedApiAt < 10 * 60 * 1000) return;
  warnedApiAt = now;
  console.warn('[githublog]', message);
}

function request(url, headers = {}, redirects = 3) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const finalHeaders = {
      'User-Agent': UA,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...headers,
    };
    if (process.env.GITHUB_TOKEN) finalHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const req = https.get(parsed, { headers: finalHeaders }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && status !== 304 && res.headers.location && redirects > 0) {
        res.resume();
        const next = new URL(res.headers.location, parsed);
        request(next.toString(), headers, redirects - 1).then(resolve, reject);
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('Délai GitHub dépassé')));
  });
}

async function githubGet(endpoint, options = {}) {
  const headers = {};
  if (options.etag) headers['If-None-Match'] = options.etag;
  const res = await request(`https://api.github.com/repos/${OWNER}/${REPO}${endpoint}`, headers);
  let json = null;
  if (res.body.length) {
    try {
      json = JSON.parse(res.body.toString('utf8'));
    } catch {}
  }
  return { status: res.status, headers: res.headers, json };
}

async function commitInfo(sha) {
  const key = String(sha || '');
  if (!/^[0-9a-f]{7,40}$/i.test(key)) return null;
  if (commitCache.has(key)) return commitCache.get(key);
  try {
    const res = await githubGet(`/commits/${key}`);
    if (res.status !== 200 || !res.json) return null;
    const commit = res.json.commit || {};
    const info = { message: String(commit.message || '').trim() };
    if (commitCache.size >= 200) commitCache.delete(commitCache.keys().next().value);
    commitCache.set(key, info);
    return info;
  } catch {
    return null;
  }
}

// Nouveau code sur la branche suivie : le même travail que /sync, réservé aux owners (utils/sync.js).
const updateRow = () => row(new ButtonBuilder().setCustomId('gh_sync').setLabel('Mettre à jour').setStyle(ButtonStyle.Primary));

function panelParts(title, lines, footer, action) {
  const parts = [text(`## ${title}`), sep()];
  const body = (Array.isArray(lines) ? lines : []).filter(Boolean).join('\n');
  if (body) parts.push(text(body.slice(0, 3900)));
  if (action) parts.push(action);
  if (footer) parts.push(sep(), text(`-# ${footer}`));
  return parts;
}

// La couleur n'est plus affichée : le titre dit déjà le type d'événement.
function payload(parts, _color) {
  return {
    components: [box(parts)],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

// Panneau d'un pull GitHub (synchronisation) : construit sans envoyer (testable hors ligne).
function buildSyncPanel(summary, options = {}) {
  const s = summary || {};
  const updated = Array.isArray(s.updated) ? s.updated : [];
  const removed = Array.isArray(s.removed) ? s.removed : [];
  const failed = Array.isArray(s.failed) ? s.failed : [];
  const extra = Array.isArray(options.lines) ? options.lines.filter(Boolean) : [];
  const source = options.source || 'Synchronisation';
  if (options.onlyIfChanged && !s.error && !failed.length && !updated.length && !removed.length) return null;

  const lines = [`**Dépôt :** \`${OWNER}/${REPO}\` · \`${BRANCH}\``];
  if (s.commitSha) {
    const link = `[\`${shortSha(s.commitSha)}\`](${commitUrl(s.commitSha)})`;
    const message = s.commit?.message ? ` · ${clean(s.commit.message, 120)}` : '';
    lines.push(`**Commit :** ${link}${message}`);
    if (s.commit?.author) lines.push(`**Auteur :** ${clean(s.commit.author, 80)}`);
  }
  if (s.error) {
    lines.push(`**Erreur :** ${clean(s.error, 240)}`);
  } else {
    lines.push(`**Fichiers téléchargés :** ${updated.length}${updated.length ? `\n${fileNames(updated)}` : ''}`);
    lines.push(`**Fichiers supprimés :** ${removed.length}${removed.length ? `\n${fileNames(removed)}` : ''}`);
    if (failed.length) {
      const detail = failed.slice(0, 5).map((f) => `- \`${clean(f.rel, 80)}\` : ${clean(f.error, 120)}`).join('\n');
      lines.push(`**Échecs :** ${failed.length}\n${detail}`);
    }
  }
  if (extra.length) lines.push('', ...extra);
  const who = `${source}${options.userId ? ` · <@${options.userId}>` : ''} · <t:${ts()}:f>`;
  lines.push('', `**Source :** ${who}`);

  const isError = Boolean(s.error || failed.length);
  const color = isError ? COLORS.error : updated.length || removed.length ? COLORS.create : COLORS.sync;
  const title = isError ? 'Pull GitHub · erreur' : 'Pull GitHub';
  return { color, payload: payload(panelParts(title, lines, `${OWNER}/${REPO} · ${FOOTER}`), color) };
}

// Panneau d'un evenement GitHub (push, pull request, branche, issue, release...).
function buildEventPanel(ev, commit = null) {
  if (!ev || !ev.type) return null;
  const at = ts(ev.created_at);
  const actor = ev.actor?.login || '';
  const actorLine = actor
    ? `**Auteur :** [${linkLabel(actor, 60)}](https://github.com/${encodeURIComponent(actor)}) · <t:${at}:R>`
    : `<t:${at}:R>`;
  const foot = `${OWNER}/${REPO} · ${FOOTER}`;
  const out = (title, lines, color, action) => ({ color, payload: payload(panelParts(title, lines, foot, action), color) });

  switch (ev.type) {
    case 'PushEvent': {
      const p = ev.payload || {};
      const branch = String(p.ref || '').replace(/^refs\/heads\//, '') || BRANCH;
      const head = String(p.head || '');
      const lines = [actorLine];
      const commits = Array.isArray(p.commits) ? p.commits : [];
      if (head) lines.push(`**Commit :** [\`${shortSha(head)}\`](${commitUrl(head)})`);
      const message = commit?.message || '';
      if (message) {
        lines.push('', quote(message, 600));
      } else if (commits.length) {
        lines.push('', ...commits.slice(0, 5).map((c) => `- [\`${shortSha(c.sha || '')}\`](${commitUrl(c.sha || head)}) ${clean(c.message, 140)}`));
        if (commits.length > 5) lines.push(`-# +${commits.length - 5} autre(s) commit(s)`);
      }
      const count = Number(p.size || p.distinct_size || commits.length) || 0;
      if (count > 1) lines.splice(1, 0, `**${count} commits** poussés sur \`${branch}\``);
      return out(`Push sur \`${branch}\``, lines, COLORS.push, branch === BRANCH && updateRow());
    }

    case 'PullRequestEvent': {
      const p = ev.payload || {};
      const pr = p.pull_request || {};
      const action = p.action || '';
      const merged = Boolean(pr.merged || pr.merged_at);
      let label = `Pull request (${action || 'mise à jour'})`;
      if (action === 'opened') label = 'Pull request ouverte';
      else if (action === 'closed') label = merged ? 'Pull request fusionnée' : 'Pull request fermée';
      else if (action === 'reopened') label = 'Pull request rouverte';
      else if (action === 'ready_for_review') label = 'Pull request prête pour relecture';
      else if (action === 'converted_to_draft') label = 'Pull request repassée en brouillon';
      else if (action === 'synchronize') label = 'Pull request mise à jour';
      else if (action === 'review_requested') label = 'Relecture demandée';
      const color = merged ? COLORS.merged : action === 'closed' ? COLORS.closed : action === 'opened' || action === 'reopened' ? COLORS.pr : COLORS.neutral;
      const num = p.number ?? pr.number;
      const lines = [];
      if (pr.title) lines.push(`**Titre :** [${linkLabel(pr.title, 160)}](${pr.html_url || `https://github.com/${OWNER}/${REPO}/pull/${num}`})`);
      if (num !== undefined) lines.push(`**Numéro :** #${num}`);
      if (pr.head?.ref && pr.base?.ref) lines.push(`**Branche :** \`${clean(pr.head.ref, 60)}\` → \`${clean(pr.base.ref, 60)}\``);
      if (Number.isFinite(pr.changed_files)) lines.push(`**Fichiers :** ${pr.changed_files} · +${pr.additions || 0} −${pr.deletions || 0}`);
      lines.push(actorLine);
      return out(label, lines, color);
    }

    case 'CreateEvent': {
      const p = ev.payload || {};
      const type = p.ref_type === 'tag' ? 'Tag' : p.ref_type === 'branch' ? 'Branche' : 'Élément';
      const ref = clean(p.ref || '', 100);
      const lines = [];
      if (ref) {
        const url = p.ref_type === 'tag' ? `https://github.com/${OWNER}/${REPO}/releases/tag/${encodeURIComponent(ref)}` : `https://github.com/${OWNER}/${REPO}/tree/${encodeURIComponent(ref)}`;
        lines.push(`**Nom :** [\`${ref}\`](${url})`);
      }
      lines.push(actorLine);
      return out(`${type} créé${type === 'Élément' ? '' : type === 'Branche' ? 'e' : ''}`, lines, COLORS.create);
    }

    case 'DeleteEvent': {
      const p = ev.payload || {};
      const type = p.ref_type === 'tag' ? 'Tag' : 'Branche';
      const ref = clean(p.ref || '', 100);
      const lines = [];
      if (ref) lines.push(`**Nom :** \`${ref}\``);
      lines.push(actorLine);
      return out(`${type} supprimé${type === 'Branche' ? 'e' : ''}`, lines, COLORS.delete);
    }

    case 'IssuesEvent': {
      const p = ev.payload || {};
      const issue = p.issue || {};
      const action = p.action || '';
      let label = `Issue (${action || 'mise à jour'})`;
      if (action === 'opened') label = 'Issue ouverte';
      else if (action === 'closed') label = 'Issue fermée';
      else if (action === 'reopened') label = 'Issue rouverte';
      const num = p.number ?? issue.number;
      const lines = [];
      if (issue.title) lines.push(`**Titre :** [${linkLabel(issue.title, 160)}](${issue.html_url || `https://github.com/${OWNER}/${REPO}/issues/${num}`})`);
      if (num !== undefined) lines.push(`**Numéro :** #${num}`);
      lines.push(actorLine);
      return out(label, lines, COLORS.issue);
    }

    case 'ReleaseEvent': {
      const p = ev.payload || {};
      const rel = p.release || {};
      const action = p.action || '';
      const label = action === 'published' || action === 'created' ? 'Release publiée' : action === 'deleted' ? 'Release supprimée' : `Release (${action || 'mise à jour'})`;
      const name = rel.name || rel.tag_name || '';
      const lines = [];
      if (name || rel.tag_name) {
        lines.push(`**Release :** [${linkLabel(name || rel.tag_name, 120)}](${rel.html_url || `https://github.com/${OWNER}/${REPO}/releases`})${rel.tag_name ? ` · \`${clean(rel.tag_name, 60)}\`` : ''}`);
      }
      if (rel.body) lines.push('', quote(rel.body, 400));
      lines.push(actorLine);
      return out(label, lines, COLORS.release);
    }

    case 'WorkflowRunEvent': {
      const p = ev.payload || {};
      const run = p.workflow_run || {};
      const action = p.action || '';
      const conclusion = String(run.conclusion || '');
      let label = 'Workflow GitHub';
      let color = COLORS.neutral;
      if (action === 'requested' || action === 'in_progress') {
        label = 'Workflow lancé';
        color = COLORS.pr;
      } else if (action === 'completed') {
        if (conclusion === 'success') { label = 'Workflow réussi'; color = COLORS.create; }
        else if (['failure', 'timed_out', 'startup_failure'].includes(conclusion)) { label = 'Workflow échoué'; color = COLORS.error; }
        else if (conclusion === 'cancelled') { label = 'Workflow annulé'; color = COLORS.closed; }
        else { label = 'Workflow terminé'; color = COLORS.neutral; }
      }
      const lines = [];
      if (run.name) {
        lines.push(`**Workflow :** [${linkLabel(run.name, 120)}](${run.html_url || `https://github.com/${OWNER}/${REPO}/actions`})${run.run_number ? ` · run #${run.run_number}` : ''}`);
      }
      if (run.head_branch) lines.push(`**Branche :** \`${clean(run.head_branch, 60)}\``);
      const title = clean(run.display_title || run.head_commit?.message || '', 160);
      if (title) lines.push(`**Titre :** ${title}`);
      lines.push(actorLine);
      return out(label, lines, color);
    }

    case 'PullRequestReviewEvent': {
      const p = ev.payload || {};
      const review = p.review || {};
      const pr = p.pull_request || {};
      const state = String(review.state || '').toLowerCase();
      const action = p.action || '';
      let label = 'Relecture de pull request';
      let color = COLORS.neutral;
      if (state === 'approved') { label = 'Pull request approuvée'; color = COLORS.pr; }
      else if (state === 'changes_requested') { label = 'Modifications demandées'; color = COLORS.closed; }
      else if (state === 'dismissed' || action === 'dismissed') { label = 'Relecture rejetée'; color = COLORS.closed; }
      else if (state === 'commented') { label = 'Relecture commentée'; color = COLORS.neutral; }
      const num = p.number ?? pr.number;
      const lines = [];
      if (pr.title) {
        lines.push(`**Pull request :** [${linkLabel(pr.title, 140)}](${pr.html_url || `https://github.com/${OWNER}/${REPO}/pull/${num}`})${num !== undefined ? ` · #${num}` : ''}`);
      }
      if (review.body) lines.push('', quote(review.body, 300));
      lines.push(actorLine);
      return out(label, lines, color);
    }

    case 'IssueCommentEvent': {
      const p = ev.payload || {};
      const issue = p.issue || {};
      const comment = p.comment || {};
      const isPr = Boolean(issue.pull_request);
      const num = issue.number;
      const kind = isPr ? 'Pull request' : 'Issue';
      const lines = [];
      if (issue.title) {
        const base = isPr ? 'pull' : 'issues';
        lines.push(`**${kind} :** [${linkLabel(issue.title, 140)}](${issue.html_url || `https://github.com/${OWNER}/${REPO}/${base}/${num}`})${num !== undefined ? ` · #${num}` : ''}`);
      }
      if (comment.body) lines.push('', quote(comment.body, 300));
      lines.push(actorLine);
      return out(isPr ? 'Commentaire sur une pull request' : 'Commentaire sur une issue', lines, COLORS.neutral);
    }

    case 'PullRequestReviewCommentEvent': {
      const p = ev.payload || {};
      const pr = p.pull_request || {};
      const comment = p.comment || {};
      const num = p.number ?? pr.number;
      const lines = [];
      if (pr.title) {
        lines.push(`**Pull request :** [${linkLabel(pr.title, 140)}](${pr.html_url || `https://github.com/${OWNER}/${REPO}/pull/${num}`})${num !== undefined ? ` · #${num}` : ''}`);
      }
      if (comment.body) lines.push('', quote(comment.body, 300));
      lines.push(actorLine);
      return out('Commentaire de relecture', lines, COLORS.neutral);
    }

    default:
      return null;
  }
}

async function send(payloadData) {
  if (!clientRef) return false;
  const id = channelId();
  if (!id) return false;
  let channel = clientRef.channels?.cache?.get?.(id);
  if (!channel) channel = await clientRef.channels.fetch(id).catch(() => null);
  if (!channel) {
    if (!warnedChannel) {
      warnedChannel = true;
      console.warn(`[githublog] salon ${id} introuvable (le manager doit être dans le serveur et voir le salon).`);
    }
    return false;
  }
  if (!channel.isTextBased?.()) return false;
  try {
    await channel.send(payloadData);
    warnedChannel = false;
    return true;
  } catch (e) {
    console.warn('[githublog] envoi impossible :', e?.message || e);
    return false;
  }
}

async function logSync(summary, options = {}) {
  if (!channelId()) return false;
  const built = buildSyncPanel(summary, options);
  if (!built) return false;
  return send(built.payload);
}

// Reessaie d'envoyer les panneaux restes en attente (salon momentanement inaccessible).
async function flushPending() {
  while (pendingPayloads.length) {
    const ok = await send(pendingPayloads[0]);
    if (!ok) return false;
    pendingPayloads.shift();
  }
  return true;
}

async function pollEvents() {
  const st = getState();
  // Des panneaux attendent leur envoi (echec Discord) : on reessaie sans interroger GitHub (quota preserve).
  if (pendingPayloads.length && !(await flushPending())) {
    return { posted: 0, pending: pendingPayloads.length, blocked: true };
  }
  const res = await githubGet('/events?per_page=30', { etag: st.etag });
  if (res.status === 304) return { posted: 0, upToDate: true };
  if (res.status !== 200 || !Array.isArray(res.json)) {
    const msg = res.json?.message || `HTTP ${res.status}`;
    warnApi(`événements GitHub indisponibles : ${msg}`);
    return { posted: 0, error: msg };
  }
  const events = res.json;
  // Premier lancement : retenir l'événement le plus récent sans reposter l'historique.
  if (!st.lastEventId) {
    st.lastEventId = newestId(events);
    st.etag = String(res.headers.etag || '');
    saveState();
    return { posted: 0, baseline: true };
  }

  const fresh = events
    .filter((ev) => ev?.id && compareId(ev.id, st.lastEventId) > 0)
    .sort((a, b) => compareId(a.id, b.id));

  let cursor = st.lastEventId;
  const batch = [];
  let capped = false;
  for (const ev of fresh) {
    const commit = ev.type === 'PushEvent' && ev.payload?.head ? await commitInfo(ev.payload.head) : null;
    const built = buildEventPanel(ev, commit);
    if (!built) {
      cursor = String(ev.id);
      continue;
    }
    if (batch.length >= MAX_SENDS) {
      capped = true;
      break;
    }
    batch.push({ id: String(ev.id), built });
  }

  let posted = 0;
  for (let i = 0; i < batch.length; i++) {
    const item = batch[i];
    const ok = await send(item.built.payload);
    if (ok) {
      posted++;
      cursor = item.id;
      continue;
    }
    // Echec Discord : on garde la suite en memoire et on avance le curseur pour ne pas
    // relire l'API GitHub en boucle. Le prochain poll reessaiera d'abord l'envoi.
    pendingPayloads = batch.slice(i).map((x) => x.built.payload);
    cursor = batch[batch.length - 1].id;
    break;
  }
  st.lastEventId = cursor;
  // Tant qu'il reste des evenements non construits (plus de MAX_SENDS), on relit la liste au prochain poll.
  st.etag = capped ? '' : String(res.headers.etag || '');
  saveState();
  return { posted, pending: pendingPayloads.length, capped };
}

async function poll() {
  if (polling) return { skipped: true };
  polling = true;
  try {
    return await pollEvents();
  } catch (e) {
    warnApi(`surveillance impossible : ${e?.message || e}`);
    return { posted: 0, error: e?.message || String(e) };
  } finally {
    polling = false;
  }
}

function setPendingSync(summary) {
  pendingSync = summary || null;
}

async function start(client) {
  clientRef = client;
  if (!channelId()) return false;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  const pending = pendingSync;
  pendingSync = null;
  if (pending) {
    await logSync(pending, { source: 'Démarrage du manager', onlyIfChanged: true }).catch(() => {});
  }
  await poll();
  timer = setInterval(() => {
    poll().catch(() => {});
  }, POLL_MS);
  timer.unref?.();
  return true;
}

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  clientRef = null;
}

module.exports = {
  OWNER,
  REPO,
  STATE_FILE,
  POLL_MS,
  COLORS,
  setPendingSync,
  start,
  stop,
  poll,
  logSync,
  githubGet,
  buildSyncPanel,
  buildEventPanel,
  channelId,
  compareId,
  newestId,
  getState,
  _resetForTests() {
    if (timer) clearInterval(timer);
    timer = null;
    clientRef = null;
    pendingSync = null;
    polling = false;
    state = null;
    warnedChannel = false;
    warnedApiAt = 0;
    pendingPayloads = [];
    commitCache.clear();
  },
};
