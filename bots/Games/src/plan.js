// Ce que /setupall installe pour les jeux (le moteur est dans src/setupall.js).
const { PermissionFlagsBits } = require('discord.js');
const kit = require('./kit');
const auto = require('./auto');
const partie = require('./partie');
const points = require('./points');

const ECRIRE = PermissionFlagsBits.SendMessages;
const ICI = [/\bmini ?jeux?\b/, /\b(jeux?|games?|quiz)\b/];
const PALIERS = [['Joueur', 25], ['Joueur confirmé', 100], ['Joueur légendaire', 300]];
const salon = x => x.g.salons.map(x.here).find(Boolean) || null;
const libre = r => partie.giveable(r) && !BigInt(r.permissions?.bitfield ?? 0); // un rôle sans aucun pouvoir, que le bot peut donner
const choisi = x => Number(x.c.choix.rythme) || 30;
const mot = x => String(x.guild.vanityURLCode || '').toLowerCase();

module.exports = {
  cat: 'Jeux', icon: '🎮',
  intro: 'Je prépare le salon des jeux, le rythme des parties et les récompenses.',
  roles: [{ key: 'equipe', field: 'equipe', label: 'Équipe', ask: 'Choisis les rôles qui peuvent lancer une partie', none: 'aucun rôle, seuls les gérants lancent une partie', find: x => x.staff(/\b(anim\w*|staff|modos?|moderat\w*|equipe)\b/) }],
  parts: [
    {
      key: 'parties', label: 'Parties automatiques', desc: 'Un salon, et une partie qui se lance toute seule',
      look(x) {
        const now = salon(x), old = now || x.room(ICI, false, [ECRIRE]);
        if (now && x.g.on) return { ok: true, text: `déjà dans <#${now.id}>, ${auto.rythme(x.g)}` };
        return { text: `${old ? `dans ton salon <#${old.id}>` : 'salon « jeux » à créer'}, ${auto.nom(choisi(x))}` };
      },
      async run(x) {
        const ch = salon(x) || x.room(ICI, false, [ECRIRE]) || await x.make('jeux', { parent: x.near(), over: x.pub(false), topic: 'Le premier qui trouve la bonne réponse gagne des points' });
        if (!salon(x)) x.set('salons', [ch.id]);
        auto.regler(x.guild, choisi(x), x.set);
        partie.prevoir(x.guild);
        return `dans <#${ch.id}>, ${auto.rythme(x.g)}`;
      },
    },
    {
      key: 'podium', label: 'Podium de la semaine', desc: 'Les trois premiers annoncés chaque lundi',
      look: x => (x.g.annonce ? { ok: true, text: 'déjà annoncé chaque lundi' } : { text: 'annoncé chaque lundi dans le salon des jeux' }),
      run(x) { x.set('annonce', true); return 'annoncé chaque lundi dans le salon des jeux'; },
    },
    {
      key: 'premier', label: 'Rôle du premier', desc: 'Donné chaque semaine au meilleur joueur',
      look(x) {
        const now = x.role(x.g.topRole), old = x.byName(/\b(champion|roi|reine|meilleur)\b.*\b(semaine|jeux?|games?)\b/).find(libre);
        return now ? { ok: true, text: `déjà réglé : <@&${now.id}>` } : { text: old ? `ton rôle <@&${old.id}>` : 'rôle « Champion de la semaine » à créer' };
      },
      async run(x) {
        const r = x.byName(/\b(champion|roi|reine|meilleur)\b.*\b(semaine|jeux?|games?)\b/).find(libre) || await x.makeRole('Champion de la semaine');
        x.set('topRole', r.id);
        return `<@&${r.id}>`;
      },
    },
    {
      key: 'paliers', label: 'Rôles à gagner', desc: PALIERS.map(([n, p]) => `${n} : ${p} points`).join(', '),
      look(x) {
        const n = points.get(x.guild.id).paliers.filter(t => x.role(t.role)).length;
        return n ? { ok: true, text: `déjà ${kit.plural(n, 'rôle')}` } : { text: `trois rôles sans permission, à ${PALIERS.map(([, p]) => p).join(', ').replace(/, (?=\d+$)/, ' et ')} points` };
      },
      async run(x) {
        const list = [];
        for (const [nom, pts] of PALIERS) {
          const r = x.byName(new RegExp(`^${nom.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')}$`)).find(libre) || await x.makeRole(nom);
          list.push({ role: r.id, pts });
        }
        points.get(x.guild.id).paliers = list; points.save();
        x.c.undo.paliers = list.map(t => t.role);
        return list.map(t => `<@&${t.role}> à ${kit.nf(t.pts)} points`).join(', ');
      },
    },
    {
      key: 'mot', label: 'Bonus de statut', desc: 'Un point de plus avec le lien du serveur dans son statut',
      show: x => Boolean(x.g.mot || (mot(x) && partie.hasPresence(x.client))),
      look: x => (x.g.mot ? { ok: true, text: `déjà réglé : **/${kit.clean(partie.word(x.g), 30)}**` } : { text: `+${kit.plural(x.g.bonus, 'point')} avec **/${kit.clean(mot(x), 30)}** dans son statut` }),
      run(x) { x.set('mot', mot(x)); return `+${kit.plural(x.g.bonus, 'point')} avec **/${kit.clean(mot(x), 30)}** dans son statut`; },
    },
  ],
  plus: (x, by) => [!(salon(x) && x.g.on) && !x.c.off.includes('parties') ? kit.menu(`tout:plus:${by}:rythme`, 'Une partie toutes les…', auto.RYTHMES.map(n => [n, `Une partie ${auto.nom(n)}`]), choisi(x)) : null],
  fin: (x, by) => (salon(x) ? kit.btn(`auto:jouer:${by}`, 'Lancer une partie maintenant') : null),
  // Les rôles de palier créés s'en vont avec l'installation.
  undo(guild, u) {
    if (!u.paliers) return;
    const d = points.get(guild.id);
    d.paliers = d.paliers.filter(t => !u.paliers.includes(t.role)); points.save();
  },
};
