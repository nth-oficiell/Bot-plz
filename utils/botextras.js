// Réglages du panel web pour les bots plus simples : Event, Coin, Sanction, Blacklist, Manager,
// et le profil Discord (nom, photo, bannière, bio) commun à tous les bots.
// Comme pour les autres, on lit et on écrit au même endroit que les commandes du bot.
const fs = require('fs');
const path = require('path');

const fail = (status, message) => Object.assign(new Error(message), { status });
const list = x => (Array.isArray(x) ? x : []);
const has = (v, prefix) => Object.keys(v).some(k => k.startsWith(prefix));

function req(dir, rel) {
  const file = path.join(dir, rel);
  if (!fs.existsSync(file)) throw fail(409, 'Cette copie du bot est trop ancienne : un owner doit lancer /sync, puis réessaie.');
  return require(file);
}

// Coin et Blacklist gardent leur base en mémoire sur le client.
function dbOf(client) {
  if (!client?.db) throw fail(409, 'Le bot démarre encore, réessaie dans quelques secondes.');
  return client.db;
}

async function send(guild, channelId, payload) {
  const ch = guild.channels.cache.get(channelId);
  if (!ch) throw fail(400, 'Choisis d’abord le salon, puis enregistre.');
  try { return await ch.send(payload); } catch (e) { throw fail(400, `Envoi impossible dans #${ch.name} : ${e.message}`); }
}

const GESTIONS = [['staff', 'Gestion Staff'], ['abus', 'Gestion Abus'], ['animateur', 'Animateur']];
const PERMS = Array.from({ length: 12 }, (_, i) => i + 1);

// ------------------------------------------------------------------ réglages par serveur

const GUILD = {
  Event: {
    load: dir => ({ E: req(dir, 'src/event.js') }),
    sections({ E }, guild) {
      const g = E.guild(guild.id);
      const quiz = g.quiz || {};
      return [
        {
          id: 'drops', group: 'Points', title: 'Points à attraper',
          desc: 'Le bot envoie des points dans le salon. Le premier qui clique les gagne.',
          actions: [{ id: 'event-drop', label: 'Envoyer des points maintenant', hint: 'Dans le salon choisi au-dessus.' }],
          fields: [
            { key: 'ev.drop', label: 'Envoi automatique activé', type: 'bool', value: Boolean(g.channelId && g.hours) },
            { key: 'ev.channelId', label: 'Salon', type: 'channel', source: 'text', value: g.channelId || null },
            { key: 'ev.hours', label: 'Toutes les combien d’heures', type: 'number', min: 1, max: 168, value: g.hours || g.lastHours || 6 },
          ],
        },
        {
          id: 'quiz', group: 'Points', title: 'Quiz',
          desc: `Une question toutes les ${E.conf(guild.id).quizHours} h, des points pour le premier qui trouve. La première part moins d’une minute après l’activation.`,
          fields: [
            { key: 'ev.quiz', label: 'Quiz automatique activé', type: 'bool', value: Boolean(quiz.enabled) },
            { key: 'ev.quizChannel', label: 'Salon du quiz', type: 'channel', source: 'text', value: quiz.channelId || null },
          ],
        },
        {
          id: 'wheel', group: 'Panneaux', title: 'La roue',
          desc: `Un tour coûte ${E.conf(guild.id).cost} points et fait gagner un bot (${E.conf(guild.id).prizes.join(', ')}).`,
          actions: [{ id: 'event-wheel', label: 'Envoyer la roue', hint: 'Enregistre d’abord, puis envoie le panneau.' }],
          fields: [{ key: 'ev.wheelChannel', label: 'Salon de la roue', type: 'channel', source: 'text', value: g.wheelChannelId || null }],
        },
        {
          id: 'top', group: 'Panneaux', title: 'Classement',
          desc: 'Le top 10 des points, mis à jour toutes les minutes.',
          actions: [{ id: 'event-top', label: 'Envoyer le classement', hint: 'Enregistre d’abord, puis envoie le classement.' }],
          fields: [{ key: 'ev.topChannel', label: 'Salon du classement', type: 'channel', source: 'text', value: g.topChannelId || g.top?.channelId || null }],
        },
      ];
    },
    save({ E }, guild, v) {
      const g = E.guild(guild.id);
      const quiz = { ...(g.quiz || {}) };
      const channelId = 'ev.channelId' in v ? v['ev.channelId'] : g.channelId;
      const on = 'ev.drop' in v ? v['ev.drop'] : Boolean(g.channelId && g.hours);
      const quizChannel = 'ev.quizChannel' in v ? v['ev.quizChannel'] : quiz.channelId;
      const quizOn = 'ev.quiz' in v ? v['ev.quiz'] : Boolean(quiz.enabled);
      if (on && !channelId) throw fail(400, 'Choisis le salon des points avant d’activer l’envoi.');
      if (quizOn && !quizChannel) throw fail(400, 'Choisis le salon du quiz avant de l’activer.');
      if ('ev.drop' in v || 'ev.channelId' in v || 'ev.hours' in v) {
        const hours = v['ev.hours'] ?? g.hours ?? g.lastHours ?? 6;
        if (on && (!g.hours || g.hours !== hours)) g.nextAt = Date.now() + hours * E.HOUR;
        g.channelId = channelId || null;
        g.hours = on ? hours : 0;
        g.lastHours = hours;
      }
      if ('ev.quiz' in v || 'ev.quizChannel' in v) {
        if (quizOn && !quiz.enabled) quiz.nextAt = Date.now();
        if (!quizOn) quiz.current = null;
        g.quiz = { ...quiz, enabled: quizOn, channelId: quizChannel || null };
      }
      if ('ev.wheelChannel' in v) g.wheelChannelId = v['ev.wheelChannel'];
      if ('ev.topChannel' in v) g.topChannelId = v['ev.topChannel'];
      E.save();
    },
    async action({ E }, guild, id) {
      const g = E.guild(guild.id);
      if (id === 'event-drop') {
        if (!guild.channels.cache.has(g.channelId)) throw fail(400, 'Choisis d’abord le salon, puis enregistre.');
        try { await E.sendDrop(guild.client, guild.id); } catch (e) { throw fail(400, `Envoi impossible : ${e.message}`); }
        return 'Points envoyés.';
      }
      if (id === 'event-wheel') {
        await send(guild, g.wheelChannelId, E.wheelView(guild.id));
        return 'Roue envoyée.';
      }
      if (id === 'event-top') {
        const channelId = g.topChannelId || g.top?.channelId;
        const msg = await send(guild, channelId, E.topView(guild.id));
        g.top = { channelId, messageId: msg.id, nextAt: Date.now() + 55000 };
        E.save();
        return 'Classement envoyé.';
      }
      throw fail(404, 'Action inconnue.');
    },
  },

  Coin: {
    load: () => ({}),
    sections(_, guild) {
      const db = dbOf(guild.client);
      const gid = guild.id;
      return [
        {
          id: 'general', group: 'Général', title: 'Préfixe et permissions',
          fields: [
            { key: 'coin.prefix', label: 'Préfixe sur ce serveur', type: 'text', maxLength: 3, noSpace: true, value: db.prefix?.[gid] || '', placeholder: 'Vide = préfixe du bot' },
            { key: 'coin.roles', label: 'Rôles qui gèrent les coins et la boutique', type: 'roles', maxItems: 25, value: list(db.perms?.[gid]).map(String).filter(id => guild.roles.cache.has(id)) },
          ],
        },
        {
          id: 'shop', group: 'Général', title: 'Boutique',
          desc: 'Les articles que les membres achètent avec leurs coins.',
          fields: [{
            key: 'coin.shop', label: 'Articles', type: 'list', maxItems: 25, itemLabel: 'Article', addLabel: 'Ajouter un article', compact: true,
            fields: [
              { key: 'name', label: 'Nom', type: 'text', maxLength: 50, required: true, value: '' },
              { key: 'price', label: 'Prix en coins', type: 'number', min: 1, max: 1e9, value: 100 },
            ],
            value: list(db.shop?.[gid]).map((it, i) => ({ _id: String(i), name: it.name, price: it.price })),
          }],
        },
      ];
    },
    save(_, guild, v) {
      const db = dbOf(guild.client);
      const gid = guild.id;
      if ('coin.shop' in v && new Set(v['coin.shop'].map(x => x.name.toLowerCase())).size !== v['coin.shop'].length) throw fail(400, 'Deux articles ont le même nom.');
      if ('coin.prefix' in v) {
        db.prefix ??= {};
        if (v['coin.prefix']) db.prefix[gid] = v['coin.prefix'];
        else delete db.prefix[gid];
      }
      if ('coin.roles' in v) (db.perms ??= {})[gid] = v['coin.roles'];
      if ('coin.shop' in v) {
        const old = list(db.shop?.[gid]);
        (db.shop ??= {})[gid] = v['coin.shop'].map(({ _id, name, price }) => ({ ...(old[_id] || {}), name, price }));
      }
      guild.client.saveDB?.();
    },
  },

  // Sanction garde ses rôles dans une seule liste pour tous ses serveurs : on ne montre et on ne
  // change que les rôles de ce serveur, ceux des autres serveurs restent.
  Sanction: {
    load: dir => ({ db: req(dir, 'utils/db.js') }),
    sections({ db }, guild) {
      const d = db.getDb();
      const here = ids => list(ids).map(String).filter(id => guild.roles.cache.has(id));
      return [
        {
          id: 'mute', group: 'Général', title: 'Rôle mute',
          fields: [{ key: 'sa.mute', label: 'Rôle donné par /mute et /tempmute', type: 'role', give: true, value: guild.roles.cache.has(d.muteRole) ? d.muteRole : null }],
        },
        {
          id: 'perms', group: 'Permissions', title: 'Niveaux de permission',
          desc: 'Un membre a le niveau le plus haut de ses rôles. La Perm 12 a tous les droits.',
          fields: PERMS.map(n => ({ key: `sa.perm.${n}`, label: `Perm ${n}`, type: 'roles', maxItems: 25, value: here(d.perms[n]) })),
        },
        {
          id: 'gestions', group: 'Permissions', title: 'Gestions',
          fields: [
            { key: 'sa.chef', label: 'Chef gestion', type: 'roles', maxItems: 25, value: here(d.chefGestion) },
            ...GESTIONS.map(([k, label]) => ({ key: `sa.gest.${k}`, label, type: 'roles', maxItems: 25, value: here(d.gestions[k]) })),
          ],
        },
      ];
    },
    save({ db }, guild, v) {
      const d = db.getDb();
      const merge = (old, next) => [...list(old).filter(id => !guild.roles.cache.has(String(id))), ...next];
      if ('sa.mute' in v) d.muteRole = v['sa.mute'];
      for (const n of PERMS) if (`sa.perm.${n}` in v) d.perms[n] = merge(d.perms[n], v[`sa.perm.${n}`]);
      if ('sa.chef' in v) d.chefGestion = merge(d.chefGestion, v['sa.chef']);
      for (const [k] of GESTIONS) if (`sa.gest.${k}` in v) d.gestions[k] = merge(d.gestions[k], v[`sa.gest.${k}`]);
      db.saveDb(d);
    },
  },
};

// ------------------------------------------------------------------ réglages du bot entier

const BOT = {
  Coin: {
    sections: ({ client }) => (client?.db ? [{
      id: 'owners', title: 'Owners du bot', desc: 'Ils ont accès à toutes les commandes du bot, sur tous ses serveurs.',
      fields: [{ key: 'coin.owners', label: 'Identifiants Discord', type: 'lines', format: 'id', maxItems: 25, maxLength: 22, value: list(client.db.owners).map(String) }],
    }] : []),
    save({ client }, v) {
      if (!('coin.owners' in v)) return;
      dbOf(client).owners = v['coin.owners'];
      client.saveDB?.();
    },
  },

  Blacklist: {
    sections({ client }) {
      if (!client?.db) return [];
      const ids = Object.keys(client.db);
      return [{
        id: 'blacklist', title: 'Personnes blacklistées',
        desc: `${ids.length} personne${ids.length > 1 ? 's' : ''} dans la blacklist de ce bot.`,
        fields: [
          { key: 'bl.add', label: 'Ajouter des personnes', type: 'lines', format: 'id', maxItems: 20, maxLength: 22, value: [], hint: 'Un identifiant Discord par ligne. Elles sont bannies de tous les serveurs du bot.' },
          { key: 'bl.reason', label: 'Raison', type: 'text', maxLength: 200, value: '', placeholder: 'Aucune raison fournie' },
          { key: 'bl.remove', label: 'Retirer des personnes', type: 'lines', format: 'id', maxItems: 50, maxLength: 22, value: [], hint: 'Un identifiant par ligne. Les bannissements déjà faits restent en place.' },
          { key: 'bl.list', label: 'Liste actuelle', type: 'textarea', readOnly: true, lockHint: ids.length > 100 ? 'Les 100 dernières personnes ajoutées.' : 'Identifiant et raison.', value: ids.slice(-100).reverse().map(id => `${id} : ${String(client.db[id]?.reason || 'Aucune raison').slice(0, 120)}`).join('\n') },
        ],
      }];
    },
    save({ client, sub }, v) {
      const add = list(v['bl.add']);
      const remove = list(v['bl.remove']);
      if (!add.length && !remove.length) {
        if ('bl.reason' in v) throw fail(400, 'Ajoute au moins un identifiant avec la raison.');
        return;
      }
      const db = dbOf(client);
      const me = [String(sub.ownerId), String(client.user?.id)];
      if (add.some(id => me.includes(id))) throw fail(400, 'Tu ne peux pas blacklister le propriétaire du bot ni le bot.');
      const reason = v['bl.reason'] || 'Aucune raison fournie';
      for (const id of remove) delete db[id];
      for (const id of add) db[id] = { reason, date: Date.now(), authorId: String(sub.ownerId) };
      client.saveDB?.();
      // Les bannissements continuent en arrière-plan, le site n'attend pas.
      (async () => {
        for (const id of add) for (const g of client.guilds.cache.values()) await g.bans.create(id, { reason }).catch(() => {});
      })().catch(e => console.error('[panel] blacklist :', e.message));
    },
  },

  // Bots qu'un revendeur peut donner : décidé par les owners du manager principal.
  Manager: {
    sections({ sub, isOwner, products, blocked }) {
      return [{
        id: 'allowed', title: 'Bots autorisés', desc: 'Les bots que ce manager peut donner.',
        fields: [{
          key: 'mg.allowed', label: 'Bots', type: 'choices', readOnly: !isOwner,
          options: products.filter(p => p !== 'Manager' && !blocked.has(p)).map(p => ({ value: p, label: p })),
          value: list(sub.allowedProducts).filter(p => !blocked.has(p)),
        }],
      }];
    },
    save({ sub, blocked, runner, saveDb }, v) {
      if (!('mg.allowed' in v)) return;
      sub.allowedProducts = [...list(sub.allowedProducts).filter(p => blocked.has(p)), ...v['mg.allowed']];
      saveDb();
      runner.writeConfig(sub);
    },
  },
};

// ------------------------------------------------------------------ profil Discord (tous les bots)

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Discord ne répond pas')), ms).unref?.())]);

async function profileSection(client) {
  const up = Boolean(client?.isReady?.());
  if (up) {
    // La bio et la bannière ne sont pas envoyées à la connexion.
    await timeout(Promise.allSettled([
      client.application?.description == null ? client.application?.fetch?.() : null,
      client.user.banner === undefined ? client.user.fetch?.() : null,
    ]), 3000).catch(() => {});
  }
  const lock = up ? {} : { readOnly: true, lockHint: 'Démarre le bot pour changer son profil.' };
  return {
    id: 'profil', title: 'Profil Discord', desc: 'Ce que tout le monde voit sur Discord.',
    fields: [
      { key: 'pf.avatar', label: 'Photo de profil', type: 'image', shape: 'avatar', value: up ? client.user.displayAvatarURL({ extension: 'png', size: 256 }) : '', ...lock },
      { key: 'pf.banner', label: 'Bannière', type: 'image', shape: 'banner', value: up ? client.user.bannerURL?.({ extension: 'png', size: 1024 }) || '' : '', ...lock },
      { key: 'pf.name', label: 'Nom du bot sur Discord', type: 'text', maxLength: 32, required: true, value: up ? client.user.username : '', hint: 'Discord accepte deux changements par heure.', ...lock },
      { key: 'pf.bio', label: 'Bio', type: 'textarea', maxLength: 400, value: up ? client.application?.description || '' : '', ...lock },
    ],
  };
}

async function saveProfile({ client, sub, saveDb }, v) {
  if (!has(v, 'pf.')) return;
  const steps = [
    ['pf.name', 'Nom', x => client.user.setUsername(x)],
    ['pf.avatar', 'Photo', x => client.user.setAvatar(x)],
    ['pf.banner', 'Bannière', x => client.user.setBanner(x)],
    ['pf.bio', 'Bio', x => client.application.edit({ description: x })],
  ];
  const errors = [];
  for (const [key, label, run] of steps) {
    if (!(key in v)) continue;
    try { await timeout(run(v[key]), 20000); } catch (e) {
      errors.push(`${label} : ${/too fast|rate|many/i.test(e.message) ? 'trop de changements, réessaie plus tard' : String(e.message).slice(0, 150)}`);
    }
  }
  sub.name = client.user.username;
  sub.avatar = client.user.displayAvatarURL({ extension: 'png', size: 128 });
  saveDb();
  if (errors.length) throw fail(400, `Discord a refusé. ${errors.join('. ')}`);
}

module.exports = { GUILD, BOT, profileSection, saveProfile };
