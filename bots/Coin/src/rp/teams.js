const { StringSelectMenuBuilder } = require('discord.js');
const { shop, view, send, whisper, button, row, rand, stamp, amountOf, listen, ButtonStyle, nf } = require('./ui');
const { account, save } = require('./store');

const R = shop.team;
const all = (client, gid) => ((client.db.teams ??= {})[gid] ??= {});

// Applique la formation / l'amélioration / les soins terminés
function settle(t) {
  const job = t?.job;
  if (!job || job.until > Date.now()) return t;
  if (job.type === 'form') t.army += job.qty;
  if (job.type === 'heal') t.army += job.qty;
  if (job.type === 'upgrade') t.level++;
  delete t.job;
  return t;
}
const teamOf = (client, gid, userId) => settle(Object.values(all(client, gid)).find(t => t.members.includes(userId)));
const findTeam = (ctx, raw) => ctx.target
  ? teamOf(ctx.client, ctx.gid, ctx.target.id)
  : settle(Object.values(all(ctx.client, ctx.gid)).find(t => t.id === raw || t.name.toLowerCase() === raw?.toLowerCase()));
const atWar = new Set();
const spyAt = new Map(), attackAt = new Map();
const fail = (ctx, body) => send(ctx.message, 'Erreur', body);
const card = t => [
  `ID : \`${t.id}\` | Chef : <@${t.owner}>`,
  `Membres : ${t.members.map(id => `<@${id}>`).join(', ')}`,
  `Coffre : **${nf(t.coins)}** coins | Réputation : **${t.rep}** | Cadenas : **${t.locks}**`,
  `Troupes : **${t.army}** | Blessés : **${t.wounded}** | Camp niveau **${t.level}**`
].join('\n');

function team(ctx) {
  const { client, gid, me, args, target, p } = ctx;
  const [sub, ...rest] = args;
  const mine = teamOf(client, gid, me);
  if (sub === 'create') {
    const name = rest.join(' ').trim();
    const a = account(client, gid, me);
    if (mine) return fail(ctx, 'Tu as déjà une team.');
    if (name.length < 2 || name.length > 24 || /[<@`*_\n]/.test(name)) return fail(ctx, 'Nom invalide (2 à 24 caractères simples).');
    if (Object.values(all(client, gid)).some(t => t.name.toLowerCase() === name.toLowerCase())) return fail(ctx, 'Ce nom est pris.');
    if (a.wallet < R.creation) return fail(ctx, `Il te faut **${nf(R.creation)}** coins.`);
    let id;
    do id = String(rand(1000, 9999)); while (all(client, gid)[id]);
    a.wallet -= R.creation;
    all(client, gid)[id] = { id, name, owner: me, members: [me], coins: 0, rep: 0, army: 0, wounded: 0, level: 1, locks: R.cadenas };
    save(client);
    return send(ctx.message, 'Team créée', `**${name}** (ID \`${id}\`)`);
  }
  if (!mine) return fail(ctx, `Tu n'as pas de team : \`${p}team create nom\``);
  if (sub === 'add' || sub === 'kick') {
    const id = rest[0]?.replace(/\D/g, '');
    if (mine.owner !== me) return fail(ctx, 'Seul le chef peut le faire.');
    if (sub === 'kick') {
      if (!mine.members.includes(id) || id === me) return fail(ctx, `\`${p}team kick @membre\``);
      mine.members = mine.members.filter(x => x !== id);
      mine.officers = (mine.officers ?? []).filter(x => x !== id);
      save(client);
      return send(ctx.message, 'Team', `<@${id}> a été retiré.`);
    }
    if (!/^\d{15,25}$/.test(id ?? '') || id === me) return fail(ctx, `\`${p}team add @membre\``);
    if (teamOf(client, gid, id) || mine.members.length >= 10) return fail(ctx, 'Ce membre a déjà une team, ou la tienne est complète.');
    return invite(ctx, mine, id);
  }
  if (sub === 'leave') {
    if (atWar.has(`${gid}-${mine.id}`)) return fail(ctx, 'Ta team est en guerre.');
    if (mine.owner === me) {
      account(client, gid, me).wallet += mine.coins;
      delete all(client, gid)[mine.id];
    } else {
      mine.members = mine.members.filter(x => x !== me);
      mine.officers = (mine.officers ?? []).filter(x => x !== me);
    }
    save(client);
    return send(ctx.message, 'Team', 'Tu as quitté la team.');
  }
  if (sub === 'dep') {
    const a = account(client, gid, me);
    const n = amountOf(rest[0], a.wallet);
    if (n <= 0 || n > a.wallet) return fail(ctx, `\`${p}team dep montant|all\``);
    a.wallet -= n;
    mine.coins += n;
    save(client);
    return send(ctx.message, 'Team', `Coffre : **${nf(mine.coins)}** coins.`);
  }
  if (sub === 'rep') {
    if (mine.owner !== me) return fail(ctx, 'Seul le chef peut le faire.');
    if (mine.coins < R.prixRep) return fail(ctx, `Il faut **${nf(R.prixRep)}** coins dans le coffre.`);
    mine.coins -= R.prixRep;
    mine.rep++;
    save(client);
    return send(ctx.message, 'Team', `Réputation : **${mine.rep}**`);
  }
  return send(ctx.message, mine.name, card(mine));
}

async function invite(ctx, t, id) {
  const msg = await send(ctx.message, 'Invitation', `<@${id}>, rejoindre la team **${t.name}** ?`,
    [row(button('yes', 'Rejoindre', ButtonStyle.Success), button('no', 'Refuser', ButtonStyle.Danger))], [id]);
  listen(msg, 60000, async (i, collector) => {
    if (i.user.id !== id) return whisper(i, 'Refusé', "Cette invitation n'est pas pour toi.");
    collector.stop('done');
    let body = 'Invitation refusée.';
    if (i.customId === 'yes') {
      if (!all(ctx.client, ctx.gid)[t.id] || teamOf(ctx.client, ctx.gid, id) || t.members.length >= 10) body = "L'invitation n'est plus valable.";
      else { t.members.push(id); save(ctx.client); body = `<@${id}> a rejoint **${t.name}**.`; }
    }
    await i.update(view('Invitation', body));
  }, async reason => { if (reason !== 'done') await msg.edit(view('Invitation', 'Invitation expirée.')); });
}

// Renvoie la team de l'auteur si l'armée est débloquée
function armyTeam(ctx) {
  const t = teamOf(ctx.client, ctx.gid, ctx.me);
  if (!t) fail(ctx, `Tu n'as pas de team : \`${ctx.p}team create nom\``);
  else if (t.rep < R.repArmee) fail(ctx, `Il faut **${R.repArmee}** réputations de team (\`${ctx.p}team rep\`).`);
  else return t;
  return null;
}

async function tarmy(ctx) {
  const t = armyTeam(ctx);
  if (!t) return;
  const render = () => {
    settle(t);
    const names = { form: 'Entraînement', upgrade: 'Amélioration', heal: 'Soins' };
    let rows = [];
    if (t.job) rows = [row(button('refresh', `${names[t.job.type]} en cours (actualiser)`))];
    else if (t.owner === ctx.me) rows = [row(new StringSelectMenuBuilder().setCustomId('army').setPlaceholder("Gérer l'armée").addOptions(
      { label: 'Former des troupes', value: 'form', description: `${R.troupes * t.level} troupes pour ${nf(R.prixFormation * t.level)} coins` },
      { label: 'Améliorer le camp', value: 'upgrade', description: `Niveau ${t.level + 1} pour ${nf(R.prixAmelioration * t.level)} coins` },
      { label: 'Soigner les blessés', value: 'heal', description: `${t.wounded} troupes` }))];
    return view(`Armée de ${t.name}`, `Troupes : **${t.army}**\nBlessés : **${t.wounded}**\nCamp : niveau **${t.level}**\nCoffre : **${nf(t.coins)}** coins` +
      (t.job ? `\n${names[t.job.type]} : fin ${stamp(t.job.until)}` : ''), rows);
  };
  const msg = await ctx.message.reply(render());
  listen(msg, 120000, async i => {
    if (i.user.id !== ctx.me) return whisper(i, 'Refusé', "Ce menu n'est pas à toi.");
    settle(t);
    let error = null;
    if (i.isStringSelectMenu() && !t.job && t.owner === ctx.me) {
      const v = i.values[0];
      const price = v === 'form' ? R.prixFormation * t.level : v === 'upgrade' ? R.prixAmelioration * t.level : 0;
      if (v === 'heal' && !t.wounded) error = 'Aucun blessé.';
      else if (t.coins < price) error = `Il manque **${nf(price - t.coins)}** coins dans le coffre.`;
      else {
        t.coins -= price;
        const qty = v === 'form' ? R.troupes * t.level : v === 'heal' ? t.wounded : 0;
        const ms = v === 'form' ? R.minutesFormation * 60000 : v === 'upgrade' ? R.minutesAmelioration * 60000 : qty * R.secondesSoinParBlesse * 1000;
        if (v === 'heal') t.wounded = 0;
        t.job = { type: v, qty, until: Date.now() + ms };
      }
    }
    save(ctx.client);
    await i.update(render());
    if (error) await whisper(i, 'Armée', error);
  });
}

function tarmysend(ctx) {
  const t = armyTeam(ctx);
  if (!t) return;
  const other = findTeam(ctx, ctx.args[0]);
  const n = amountOf(ctx.args[1], t.army);
  if (!other || other.id === t.id) return fail(ctx, `\`${ctx.p}tarmysend idteam troupes|all\``);
  if (t.owner !== ctx.me) return fail(ctx, 'Seul le chef peut envoyer des troupes.');
  if (atWar.has(`${ctx.gid}-${t.id}`)) return fail(ctx, 'Ta team est en guerre.');
  if (n <= 0 || n > t.army) return fail(ctx, `Tu as **${t.army}** troupes.`);
  t.army -= n;
  other.army += n;
  save(ctx.client);
  return send(ctx.message, 'Renforts', `**${n}** troupes envoyées à **${other.name}**.`);
}

function tspy(ctx) {
  const other = findTeam(ctx, ctx.args[0]);
  if (!other) return fail(ctx, `\`${ctx.p}tspy idteam\``);
  if (other.members.includes(ctx.me)) return fail(ctx, "C'est ta propre team.");
  const key = `${ctx.gid}-${ctx.me}`;
  const next = (spyAt.get(key) ?? 0) + 3600000;
  if (next > Date.now()) return send(ctx.message, 'Patiente', `Reviens ${stamp(next)}.`);
  spyAt.set(key, Date.now());
  return send(ctx.message, 'Espionnage', `**${other.name}** a **${other.army}** troupes.`);
}

async function tattack(ctx) {
  const t = armyTeam(ctx);
  if (!t) return;
  const other = findTeam(ctx, ctx.args[0]);
  const n = amountOf(ctx.args[1], t.army);
  if (!other || other.id === t.id) return fail(ctx, `\`${ctx.p}tattack idteam troupes|all\``);
  if (t.owner !== ctx.me) return fail(ctx, 'Seul le chef peut attaquer.');
  if (n <= 0 || n > t.army) return fail(ctx, `Tu as **${t.army}** troupes.`);
  const keys = [`${ctx.gid}-${t.id}`, `${ctx.gid}-${other.id}`];
  if (keys.some(k => atWar.has(k))) return fail(ctx, 'Une des deux teams est déjà en guerre.');
  const next = (attackAt.get(keys[0]) ?? 0) + 3600000;
  if (next > Date.now()) return send(ctx.message, 'Patiente', `Reviens ${stamp(next)}.`);
  keys.forEach(k => atWar.add(k));
  attackAt.set(keys[0], Date.now());
  const msg = await send(ctx.message, `Ralliement contre ${other.name}`, `**${n}** troupes partent ${stamp(Date.now() + 30000)}.`);
  setTimeout(async () => {
    try {
      const attack = Math.min(n, t.army);
      let a = attack, d = other.army, aHurt = 0, dHurt = 0;
      const defense = d;
      while (a > 0 && d > 0) {
        if (rand(0, 1)) { a--; if (rand(1, 3) > 1) aHurt++; }
        else { d--; if (rand(1, 3) > 1) dHurt++; }
      }
      const victory = a > 0;
      t.army -= attack - a;
      t.wounded += aHurt;
      other.army = d;
      other.wounded += dHurt;
      let result = `**Défaite contre ${other.name}.**`;
      if (victory) {
        const broke = other.locks > 1;
        if (broke) other.locks--;
        result = `**Victoire contre ${other.name} !**\n${broke ? 'Elle perd 1 cadenas.' : 'Son dernier cadenas ne peut pas être cassé.'}`;
      }
      save(ctx.client);
      await msg.edit(view('Bataille terminée', `${result}\n\n**Attaque** : ${a} survivants, ${aHurt} blessés, ${attack - a - aHurt} morts\n**Défense** : ${d} survivants, ${dHurt} blessés, ${defense - d - dHurt} morts`));
    } catch (e) { console.error('[tattack]', e); }
    finally { keys.forEach(k => atWar.delete(k)); }
  }, 30000);
}

module.exports = { team, tarmy, tarmysend, tspy, tattack, teamOf };
