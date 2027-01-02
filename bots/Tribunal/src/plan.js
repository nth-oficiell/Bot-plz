// Ce que /setupall installe pour le tribunal (le moteur est dans src/setupall.js).
const kit = require('./kit');
const run = require('./run');

const STAFF = /\b(staff|support|helpers?|modos?|moderat\w*|agents?|equipe|police|gardiens?)\b/;
const here = id => `<#${id}>`;
const prive = nom => `salon privé « ${nom} » à créer`;

// Un salon réglé par une seule clé : relié s'il existe déjà, sinon créé.
function salon({ key, label, desc, field, power, nom, mots, topic, quiet, qui, suite, dit }) {
  return {
    key, label, desc,
    look(x) {
      const now = x.here(x.g[field]), old = x.room(mots, true);
      if (now && x.g[power]) return { ok: true, text: `déjà dans ${here(now.id)}` };
      return { text: now ? `à rallumer dans ${here(now.id)}` : old ? `dans ton salon ${here(old.id)}` : prive(nom) };
    },
    async run(x) {
      const ch = x.here(x.g[field]) || x.room(mots, true) || await x.make(nom, { parent: await x.cat(), over: x.priv(qui(x), quiet), topic });
      x.set(field, ch.id);
      if (!x.g[power]) x.set(power, true);
      await suite?.(x, ch);
      return dit ? dit(ch) : here(ch.id);
    },
  };
}
const ping = (x, field, ids) => {
  if (!x.g[field].length && ids.length) x.set(field, ids.slice(0, 5));
  x.silent(x.g[field]);
};
const tous = x => [...x.roles.equipe, ...x.roles.juges];

module.exports = {
  cat: 'Tribunal', icon: '⚖️',
  intro: 'Je crée les salons du tribunal, je règle les rôles et je poste les panneaux.',
  roles: [
    { key: 'equipe', field: 'equipe', label: 'Équipe', ask: 'Choisis les rôles de l’équipe', name: 'Agent', find: x => x.staff(STAFF) },
    { key: 'juges', field: 'fic_juges', label: 'Juges', ask: 'Choisis les rôles des juges', name: 'Juge', find: x => x.byName(/\b(juges?|magistrats?|procureurs?)\b/).map(r => r.id).slice(0, 5) },
  ],
  parts: [
    salon({
      key: 'sig', label: 'Signalements', desc: 'Le salon où l’équipe les reçoit et les traite', field: 'sig_salon', power: 'sig_on', nom: 'signalements', mots: [/^signalements?( vocal| vocaux)?$/, /signalement/],
      topic: 'Les signalements des membres, traités par l’équipe', qui: tous, suite: x => ping(x, 'sig_ping', x.roles.equipe), dit: ch => `reçus dans ${here(ch.id)}, avec une mention de l’équipe`,
    }),
    {
      key: 'panneau', label: 'Panneau pour signaler', desc: 'Un salon ouvert à tous, avec le bouton « Signaler quelqu’un »',
      look(x) {
        const now = x.here(x.c.panneaux.signaler), old = x.room([/^(signaler|signalements?|reports?)\b/], false);
        return now ? { ok: true, text: `déjà dans ${here(now.id)}` } : { text: old ? `dans ton salon ${here(old.id)}` : 'salon « signaler » à créer, visible de tous' };
      },
      async run(x) {
        if (!x.here(x.g.sig_salon)) run.refus('il faut d’abord le salon des signalements');
        const ch = x.room([/^(signaler|signalements?|reports?)\b/], false) || await x.make('signaler', { parent: await x.cat(), over: x.pub(true), topic: 'Signaler un membre à l’équipe' });
        await x.post('signaler', ch, require('./signalement').panneau(x.guild));
        return here(ch.id);
      },
    },
    {
      key: 'vocal', label: 'Signaler depuis un vocal', desc: 'Un bouton dans le chat du vocal, retiré quand la personne part',
      show: x => x.g.inv_salons.length > 0 || x.voices().length > 0,
      look: x => (x.g.inv_on && x.g.inv_salons.some(x.here) ? { ok: true, text: `déjà dans ${kit.plural(x.g.inv_salons.filter(x.here).length, 'vocal', 'vocaux')}` } : { text: `dans ${kit.plural(Math.min(25, x.voices().length || x.g.inv_salons.length), 'vocal', 'vocaux')}` }),
      run(x) {
        if (!x.g.inv_salons.some(x.here)) x.set('inv_salons', x.voices().slice(0, 25).map(ch => ch.id));
        x.set('inv_on', true);
        return `dans ${kit.plural(x.g.inv_salons.length, 'vocal', 'vocaux')}`;
      },
    },
    salon({
      key: 'cls', label: 'Classement des agents', desc: 'Une image tenue à jour, pour l’équipe', field: 'cls_salon', power: 'cls_on', nom: 'classement-agents', mots: [/classement.*(agent|staff|modo|equipe)|(agent|staff|modo|equipe).*classement/],
      topic: 'Les agents qui traitent le plus de signalements', quiet: true, qui: tous, dit: ch => `${here(ch.id)}, l’image arrive dans quelques minutes`,
    }),
    salon({
      key: 'dem', label: 'Demandes de ban', desc: 'L’équipe demande, un juge décide', field: 'dem_salon', power: 'dem_on', nom: 'demandes-ban', mots: [/demandes?( de| du)? ban(nissement)?s?\b/, /\bban(nissement)?s? (demandes?|requests?)/],
      topic: 'Les demandes de bannissement de l’équipe', qui: tous,
      async suite(x, ch) {
        ping(x, 'dem_ping', x.roles.juges);
        if (x.here(x.c.panneaux.ban)) return;
        const sent = await x.post('ban', ch, require('./demandes').panneau(x.guild));
        await sent.pin?.().catch(() => {}); // toujours facile à retrouver sous les demandes
      },
      dit: ch => `${here(ch.id)}, avec le panneau de demande`,
    }),
    salon({
      key: 'fic', label: 'Fiches de preuves', desc: 'Après chaque ban, une preuve à fournir et un juge qui valide', field: 'fic_salon', power: 'fic_on', nom: 'fiches-preuves', mots: [/(fiches?|preuves?).*(preuves?|bans?)|^preuves?$|ban ?list/],
      topic: 'Chaque ban avec sa preuve, validé par un juge', qui: tous,
      suite(x) {
        const bot = x.can('ViewAuditLog') && x.can('BanMembers');
        if (!bot) x.notes.add('Pour les fiches de preuves, il me faut « Voir les logs du serveur » et « Bannir des membres ».');
        else if (x.g.fic_deban) x.notes.add(`Un ban sans preuve après ${kit.span(x.g.fic_delai * 60)} est levé tout seul. Ça se change dans « Fiches de preuves ».`);
      },
    }),
  ],
};
