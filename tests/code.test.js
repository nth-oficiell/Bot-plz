// Tout le code se charge, les commandes sont acceptées par Discord, et rien de secret n'est dans le dépôt.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { ROOT, HORS, bots, copieBot, fichiers } = require('./outils');

test('aucun fichier JavaScript n’a d’erreur de syntaxe', () => {
  for (const f of fichiers(ROOT)) {
    if ([...HORS].some(b => f.includes(`${path.sep}bots${path.sep}${b}${path.sep}`))) continue;
    assert.doesNotThrow(() => new vm.Script(`(function(){${fs.readFileSync(f, 'utf8').replace(/^#!.*/, '')}\n})`, { filename: f }), path.relative(ROOT, f));
  }
});

for (const bot of bots()) {
  test(`${bot} : modules et commandes`, () => {
    const dir = copieBot(bot);
    for (const f of ['src', 'utils'].map(d => path.join(dir, d)).filter(fs.existsSync).flatMap(fichiers)) {
      if (/worker\.js$/.test(f)) continue; // lancé dans son propre fil
      assert.doesNotThrow(() => require(f), path.relative(dir, f));
    }
    for (const f of fichiers(path.join(dir, 'events'))) {
      const e = require(f);
      assert.ok(e.name && typeof e.execute === 'function', path.relative(dir, f));
    }
    const names = new Set();
    for (const f of fichiers(path.join(dir, 'commands'))) {
      for (const c of [].concat(require(f))) {
        const json = c.data?.toJSON ? c.data.toJSON() : c.data;
        if (!json) continue;
        assert.ok(!names.has(json.name), `${json.name} existe deux fois`);
        names.add(json.name);
        assert.match(json.name, /^[\p{Ll}\p{N}_-]{1,32}$/u);
        if ((json.type || 1) !== 1) continue; // menu clic droit : pas de description
        assert.ok(json.description?.length >= 1 && json.description.length <= 100, `${json.name} : description`);
        // Une option obligatoire après une facultative : Discord refuse toutes les commandes du bot.
        const check = opts => {
          let facultative = false;
          for (const o of opts || []) {
            if (o.type <= 2) { check(o.options); continue; }
            assert.ok(!(o.required && facultative), `${json.name} : ${o.name} obligatoire après une facultative`);
            if (!o.required) facultative = true;
            assert.ok((o.choices || []).length <= 25, `${json.name} : ${o.name}`);
          }
        };
        check(json.options);
      }
    }
  });
}

test('les fichiers communs de Gestion et Gestion publique sont identiques', () => {
  const a = path.join(ROOT, 'bots/Gestion/src'), b = path.join(ROOT, 'bots/Gestion publique/src');
  // Ces fichiers sont différents exprès (préfixe par serveur, tickets, owners).
  const exprès = new Set(['aliases.js', 'buyercommand.js', 'container.js', 'ghostping.js', 'icons.js', 'joinsettings.js', 'owner.js', 'ownercommand.js', 'permissions.js', 'prefix.js', 'slash-core.js', 'soutien.js', 'ticketdata.js', 'ticketrun.js', 'tickets.js', 'utility.js', 'variables.js', path.join('slash', 'catalog-info.js')]);
  for (const f of fichiers(a)) {
    const rel = path.relative(a, f), other = path.join(b, rel);
    if (exprès.has(rel) || !fs.existsSync(other)) continue;
    assert.ok(fs.readFileSync(f).equals(fs.readFileSync(other)), `${rel} : à recopier dans Gestion publique`);
  }
});

test('aucun token ni clé privée dans le dépôt', () => {
  const secret = /[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}|gh[pousr]_[A-Za-z\d]{36}|github_pat_\w{60,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
  for (const f of execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 1 << 26 }).toString().split('\0').filter(x => x && !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|exe|dll|zip|gz|mp3|ogg|wav)$/i.test(x))) {
    // Le nom du fichier seulement : la valeur ne doit pas finir dans le journal.
    assert.ok(!secret.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), `secret trouvé dans ${f}`);
  }
});

// Un ancien fichier renvoyé sur GitHub peut enlever la lecture d'un réglage : le site l'enregistre, le bot ne fait rien.
test('chaque réglage du site est bien lu par son bot', () => {
  const src = fs.readFileSync(path.join(ROOT, 'utils/botpanel.js'), 'utf8');
  const parties = src.split(/^  '?([A-Z][\w ]*?)'?: \{$/m);
  const cles = Object.fromEntries(parties.map((p, i) => (i % 2 ? [p, [...new Set([...parties[i + 1].matchAll(/'cf\.(\w+)\.(\w+)'/g)].map(m => `${m[1]}.${m[2]}`))]] : null)).filter(Boolean));
  assert.ok(cles.Giveaway?.length > 4 && cles['Voice Master']?.length > 9, 'le découpage du fichier ne marche plus');
  const oublis = [];
  for (const [bot, liste] of Object.entries(cles)) {
    const dir = path.join(ROOT, 'bots', bot);
    if (!liste.length || !fs.existsSync(dir)) continue;
    const code = fichiers(dir).map(f => fs.readFileSync(f, 'utf8')).join('\n');
    for (const c of liste) {
      const [groupe, cle] = c.split('.');
      if (!new RegExp(`panelConf[^\\n]*\\b${groupe}\\b`).test(code) || !new RegExp(`(\\.|[{,]\\s*)${cle}\\b`).test(code)) oublis.push(`${bot} : ${c}`);
    }
  }
  assert.deepEqual(oublis, []);
});

test('le socle de Tribunal et de Games est identique', () => {
  for (const f of ['acces', 'aide', 'botconfig', 'kit', 'noms', 'photos', 'reglages', 'run', 'setupall', 'store', 'toile']) {
    const [a, b] = ['Tribunal', 'Games'].map(bot => fs.readFileSync(path.join(ROOT, 'bots', bot, 'src', `${f}.js`)));
    assert.ok(a.equals(b), `src/${f}.js : à recopier entre Tribunal et Games`);
  }
});

test('les briques des fiches sont les mêmes partout', () => {
  const lit = f => fs.readFileSync(path.join(ROOT, 'bots', f)), modele = lit('Games/src/kit.js');
  for (const f of ['Shield/src/utils/kit.js', 'Gestion/src/kit.js', 'Gestion publique/src/kit.js', 'Gestion V4/src/kit.js']) assert.ok(modele.equals(lit(f)), `${f} : à recopier depuis Games`);
  for (const f of ['ajout', 'publicdefault']) assert.ok(lit(`Gestion/src/${f}.js`).equals(lit(`Gestion V4/src/${f}.js`)), `${f}.js : à recopier de Gestion vers V4`);
});

test('le moteur des giveaways est le même dans les quatre bots', () => {
  for (const f of ['gwcore.js', 'gwpanel.js']) {
    const ref = fs.readFileSync(path.join(ROOT, 'bots/Giveaway/src', f));
    for (const bot of ['Gestion', 'Gestion publique', 'Gestion V4']) {
      assert.ok(ref.equals(fs.readFileSync(path.join(ROOT, 'bots', bot, 'src', f))), `${bot}/src/${f} : à recopier`);
    }
  }
});

test('chaque message suit le même style : pas de couleur, pas de titre vide, aide sur une ligne', () => {
  const { apply, RAW } = require('../utils/style');
  const t = (content, id) => ({ type: 10, content, ...(id && { id }) }), sep = { type: 14 }, box = (...components) => [{ type: 17, components }], b = (style, label) => ({ type: 2, style, label, custom_id: label });
  const passe = (...l) => apply(box(...l)).components[0].components;
  // « Erreur » au-dessus d'une phrase ne dit rien : la phrase reste, et l'icône dit que c'est un refus.
  assert.deepEqual(apply(box(t("## Erreur"), sep, t("Ce membre n'est pas muet."))), { components: box(t('Ce membre n’est pas muet.')), mal: true });
  assert.deepEqual(passe(t('## Jokers\n<@1> a maintenant **2** jokers.')), [t('<@1> a maintenant **2** jokers.')]);
  // Un titre qui apprend quelque chose, une liste ou un écran avec des boutons gardent le leur.
  for (const l of [[t('## Dé à 6 faces'), t('Résultat : **4**')], [t('## Note'), t('Une phrase.'), { type: 1, components: [b(2, 'Ok')] }], [t('## Tes rappels'), t('- Un.\n- Deux.')]]) assert.deepEqual(passe(...l), l);
  // Boutons gris, liens gardés.
  assert.deepEqual(passe(t('## A'), { type: 1, components: [b(1, 'a'), b(3, 'b'), b(4, 'c'), { type: 2, style: 5, label: 'd', url: 'x' }] })[1].components.map(x => x.style), [2, 2, 2, 5]);
  // « © Glow Bots » seulement sur l'aide, sans trait qui traîne.
  assert.deepEqual(passe(t('## Logs'), sep, t('a\n- b'), sep, t('-# © Glow Bots')), [t('## Logs'), sep, t('a\n- b')]);
  assert.deepEqual(passe(t('## Compteurs'), t('-# Toutes les 7 minutes · © Glow Bots')), [t('## Compteurs'), t('-# Toutes les 7 minutes')]);
  assert.deepEqual(passe(t('## Aide'), t('-# © Glow Bots')), [t('## Aide'), t('-# © Glow Bots')]);
  // L'aide : une commande par ligne.
  assert.deepEqual(passe(t("## __Aide__"), t("· **`+ban <membre>`**\n-# └ **Bannir un membre**\n· **`/help`** — L'aide\n• **Général** (38)\n└ Infos\n· <@&1>")), [t('## Aide'), t('`+ban <membre>` Bannir un membre\n`/help` L’aide\n**Général** (38)\n-# Infos\n- <@&1>')]);
  assert.deepEqual(passe(t('## Aide'), t("**1** absence(s) active(s)\n39/39 salon(s) caché(s) avec `l'option(s)`")), [t('## Aide'), t("**1** absence active\n39/39 salons cachés avec `l'option(s)`")]);
  // Une seule page : ni flèches grisées, ni « Page 1 sur 1 ».
  const fleches = off => ({ type: 1, components: [{ ...b(2, 'Précédent'), disabled: true }, { ...b(2, '1/1'), disabled: true }, { ...b(2, 'Suivant'), disabled: off }] });
  assert.deepEqual(passe(t('## Mutes'), t('- a\n- b'), t('-# Page 1 sur 1'), sep, fleches(true)), [t('## Mutes'), t('- a\n- b')]);
  assert.equal(passe(t('## Mutes'), sep, fleches(false)).length, 3);
  // Le texte d'un client part tel quel.
  const brut = box(t("## Erreur\nC'est écrit par un client.", RAW + 5), sep, t('-# © Glow Bots', RAW + 6));
  assert.deepEqual(apply(brut).components, brut);
});
