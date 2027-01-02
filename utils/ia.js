'use strict';

// L'IA du manager : une seule adresse et une seule clé (page « Manager » du site, partie « IA »), pour tous les bots.
// Marche avec FreeLLMAPI, Groq, OpenRouter ou tout service qui parle comme OpenAI (/v1/chat/completions).
// Les bots passent par globalThis.__glowAI (ready, ask, chat) : ils ne voient jamais la clé.
const KNOWN = [[/^gsk_/, 'https://api.groq.com/openai/v1'], [/^sk-or-/, 'https://openrouter.ai/api/v1']]; // clé reconnue : adresse trouvée toute seule
const PREFER = [/^auto$/, /gpt-oss-120b/, /llama-?[34].*(70b|maverick)/, /qwen.*(3[0-9]b|2[0-9]b|coder|max|plus)/, /gemini.*flash(?!.*lite)/, /mistral-(large|medium|small)/, /deepseek/, /gpt-oss/, /llama|qwen|gemini|gemma|mistral|glm|kimi/];
const NOT_CHAT = /whisper|guard|safeguard|embed|rerank|tts|orpheus|speech|audio|image|vision-only|moderation|flux|diffusion/i;
const TIMEOUT = 30_000, MAX_WAITING = 10, HOUR = 3600_000;

const fail = (message, extra) => Object.assign(new Error(message), { ia: true, ...extra });

function settings() {
  const c = require('../config').ai || {}, key = String(c.key || '').trim();
  let url = String(c.url || '').trim() || KNOWN.find(([re]) => re.test(key))?.[1] || '';
  url = url.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
  try { if (url && new URL(url).pathname === '/') url += '/v1'; } catch { url = ''; } // « http://ip:3001 » suffit
  return { url, key, model: String(c.model || '').trim() };
}
const ready = () => { const s = settings(); return !!(s.url && s.key) && require('../config').ai.on !== false; };

async function call(s, route, body, timeout) {
  let r;
  try {
    r = await fetch(s.url + route, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(timeout),
      headers: { Authorization: `Bearer ${s.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  } catch (e) { throw fail(e?.name === 'TimeoutError' ? 'L’IA met trop de temps à répondre.' : 'Je n’arrive pas à joindre l’IA : vérifie son adresse, et qu’elle est allumée.'); }
  if (r.ok) return r.json().catch(() => { throw fail('Cette adresse ne répond pas comme une IA. Elle doit finir par /v1.'); });
  const wait = Number(r.headers.get('retry-after'));
  await r.text().catch(() => {});
  const { status } = r;
  throw fail(status === 401 || status === 403 ? 'L’IA refuse la clé.' : status === 404 ? 'Adresse ou modèle introuvable.' : status === 413 ? 'Le serveur est trop grand pour cette IA.' : status === 429 ? 'L’IA a atteint sa limite gratuite pour l’instant.' : status >= 500 ? 'L’IA est en panne pour l’instant.' : 'L’IA a refusé la demande.', { status, wait });
}

let picked = null; // modèle choisi tout seul, gardé une heure
async function modelOf(s) {
  if (s.model) return s.model;
  if (/^freellmapi-/.test(s.key)) return 'auto'; // FreeLLMAPI choisit lui-même
  const id = `${s.url} ${s.key}`;
  if (picked?.id === id && Date.now() - picked.at < HOUR) return picked.model;
  const list = (await call(s, '/models', null, 10_000))?.data, names = (Array.isArray(list) ? list : []).map(m => String(m?.id || '')).filter(n => n && !NOT_CHAT.test(n));
  // OpenRouter mélange gratuit et payant : sans modèle choisi, on ne prend que du gratuit.
  const pool = /openrouter\.ai/.test(s.url) ? names.filter(n => n.endsWith(':free')) : names;
  const model = PREFER.map(re => pool.find(n => re.test(n))).find(Boolean) || pool[0];
  if (!model) throw fail('Je ne trouve aucun modèle : écris son nom dans les réglages de l’IA.');
  picked = { id, model, at: Date.now() };
  return model;
}

// Certains modèles réfléchissent à voix haute ou entourent leur réponse de texte.
function json(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  try { const v = JSON.parse(t.slice(a, b + 1)); if (v && typeof v === 'object') return v; } catch {}
  throw fail('L’IA a répondu n’importe quoi.');
}

// Ce qu'un modèle ne comprend pas (mode JSON, effort de réflexion) n'est pas redemandé pendant une heure.
const simple = new Map(); // adresse et modèle -> jusqu'à quand

async function once({ system, user, maxTokens = 2500, timeout = TIMEOUT }) {
  const s = settings();
  if (!s.url || !s.key) throw fail('Aucune IA n’est réglée.');
  const model = await modelOf(s), body = { model, temperature: 0, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  const send = b => call(s, '/chat/completions', b, timeout), id = `${s.url} ${model}`;
  // Limite gratuite atteinte pour quelques secondes : on attend une fois.
  const post = b => send(b).catch(async e => { if (e.status !== 429 || !(e.wait > 0 && e.wait <= 10)) throw e; await new Promise(ok => setTimeout(ok, e.wait * 1000)); return send(b); });
  // gpt-oss réfléchit longtemps par défaut : trier des noms de salons n'en a pas besoin.
  const full = simple.get(id) > Date.now() ? body : { ...body, response_format: { type: 'json_object' }, ...(/gpt-oss/.test(model) ? { reasoning_effort: 'low' } : {}) };
  let r;
  try { r = await post(full); } catch (e) {
    if (full === body || (e.status !== 400 && e.status !== 422)) throw e;
    r = await post(body); simple.set(id, Date.now() + HOUR);
  }
  return { data: json(r?.choices?.[0]?.message?.content), model };
}

// Une vraie conversation : du texte en retour. Ne passe pas par la file de +setupall, sinon chacun attendrait son tour.
const MAX_CHATS = 4;
let chats = 0;
async function chat({ system, messages, maxTokens = 1200, timeout = 25_000 }) {
  const s = settings();
  if (!s.url || !s.key) throw fail('Aucune IA n’est réglée.');
  if (chats >= MAX_CHATS) throw fail('L’IA a trop de demandes en ce moment.');
  chats++;
  try {
    const model = await modelOf(s), body = { model, temperature: 0.6, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, ...messages] };
    const id = `${s.url} ${model} texte`, plus = /gpt-oss/.test(model) && !(simple.get(id) > Date.now());
    let r;
    try { r = await call(s, '/chat/completions', plus ? { ...body, reasoning_effort: 'low' } : body, timeout); } catch (e) {
      if (!plus || (e.status !== 400 && e.status !== 422)) throw e;
      r = await call(s, '/chat/completions', body, timeout); simple.set(id, Date.now() + HOUR);
    }
    return String(r?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
  } finally { chats--; }
}

// Une demande à la fois : les limites gratuites sont par minute, pour tous les bots ensemble.
let line = Promise.resolve(), waiting = 0;
function run(o) {
  if (waiting >= MAX_WAITING) return Promise.reject(fail('L’IA a trop de demandes en ce moment.'));
  waiting++;
  const p = line.then(() => once(o)).finally(() => { waiting--; });
  line = p.catch(() => {});
  return p;
}
const ask = async o => (await run(o)).data;

// Pour /ia : dit si tout marche, sans jamais montrer la clé.
async function test() {
  const t0 = Date.now(), { model } = await run({ system: 'Tu réponds seulement en JSON.', user: 'Réponds exactement {"ok":true}', maxTokens: 500, timeout: 20_000 });
  return { model, ms: Date.now() - t0, host: new URL(settings().url).host };
}

// Choisir le modèle d'avance, pendant que la personne remplit le formulaire. Rien du serveur ne part ici.
const warm = () => { if (ready()) modelOf(settings()).catch(() => {}); };

globalThis.__glowAI = { ready, ask, chat, warm };
module.exports = { ready, ask, chat, test, warm, settings };
