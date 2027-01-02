// Une seule réponse au lieu de deux : beaucoup de commandes envoient « le bot réfléchit », attendent l'accord de Discord,
// puis envoient la vraie réponse. Ici l'accusé de réception attend un peu : si la réponse est prête avant, elle part à sa place,
// et le membre la voit un aller-retour plus tôt. Sinon il part tout seul, comme avant.
const { CommandInteraction, MessageComponentInteraction, ModalSubmitInteraction, InteractionResponse, MessageFlags, MessageFlagsBitField, MessagePayload } = require('discord.js');

const PATIENCE = 300;       // ms : au-delà, « le bot réfléchit » s'affiche
const TARD = 1200;          // ms : commande déjà vieille (processus occupé, horloge décalée) : accusé tout de suite, Discord n'attend que 3 s
const LOURD = 1_500_000;    // octets : un gros fichier prend du temps à partir, l'accusé passe d'abord

const fast = new WeakSet();     // clients concernés
const attentes = new WeakMap(); // interaction -> { maj, flags, accuser, envoi, timer }

// Poids des fichiers joints, ou Infinity s'il faut encore les chercher (lien, chemin, flux).
const poids = o => (o.files || []).reduce((n, f) => { const b = f?.attachment ?? f; return n + (Buffer.isBuffer(b) ? b.length : Infinity); }, 0);

function patch(C) {
  const p = C.prototype, { deferReply, deferUpdate, reply, update, editReply } = p;

  // Retient l'accusé. `accuser` l'envoie vraiment (une seule fois) et se termine quand Discord l'a reçu.
  const retenir = (i, vrai, options, a) => {
    a.accuser = () => {
      clearTimeout(a.timer);
      if (a.envoi) return a.envoi;
      i.deferred = false;
      a.envoi = vrai.call(i, options);
      i.deferred = true; // le reste de la commande voit déjà la réponse comme différée
      a.envoi.then(() => attentes.delete(i), () => attentes.delete(i));
      return a.envoi;
    };
    a.lancer = () => { a.timer = setTimeout(() => a.accuser().catch(() => {}), PATIENCE); };
    attentes.set(i, a);
    i.deferred = true;
    a.lancer();
    // Tout le reste (followUp, fetchReply, deleteReply, i.webhook…) a besoin que Discord ait reçu l'accusé.
    for (const nom of ['send', 'editMessage', 'fetchMessage', 'deleteMessage']) {
      const suite = i.webhook[nom];
      i.webhook[nom] = async (...args) => {
        const b = attentes.get(i);
        if (b) await b.accuser();
        return suite.apply(i.webhook, args);
      };
    }
  };
  const direct = (i, options) => {
    const age = Date.now() - i.createdTimestamp;
    return !fast.has(i.client) || i.deferred || i.replied || options.withResponse || options.fetchReply || age > TARD || age < -TARD;
  };

  p.deferReply = async function (options = {}) {
    if (direct(this, options)) return deferReply.call(this, options);
    const flags = new MessageFlagsBitField(options.flags);
    if (options.ephemeral) flags.add(MessageFlags.Ephemeral);
    this.ephemeral = flags.has(MessageFlags.Ephemeral);
    retenir(this, deferReply, options, { maj: false, flags: flags.bitfield });
    return new InteractionResponse(this);
  };
  if (deferUpdate) p.deferUpdate = async function (options = {}) {
    if (direct(this, options)) return deferUpdate.call(this, options);
    retenir(this, deferUpdate, options, { maj: true, flags: 0 });
    return new InteractionResponse(this, this.message?.interactionMetadata?.id);
  };

  p.editReply = async function (options) {
    const a = attentes.get(this);
    if (!a) return editReply.call(this, options);
    const o = typeof options === 'string' ? { content: options } : options;
    if (a.envoi || !o || o instanceof MessagePayload || (o.message && o.message !== '@original') || poids(o) > LOURD) {
      await a.accuser();
      return editReply.call(this, options);
    }
    clearTimeout(a.timer);
    const { message, ...rest } = o;
    const flags = new MessageFlagsBitField(o.flags ?? 0).add(a.flags).bitfield;
    this.deferred = false;
    const envoi = (a.maj ? update : reply).call(this, { ...rest, ...((flags || o.flags != null) && { flags }), withResponse: true });
    this.deferred = true;
    a.envoi = envoi; // une autre modification lancée en même temps attend celle-ci
    try {
      const r = await envoi;
      attentes.delete(this);
      return r.resource?.message ?? this.fetchReply();
    } catch (e) {
      // Refusée par Discord : l'interaction attend toujours un accusé. La commande peut encore dire ce qui ne va pas.
      if (e.code === 40060) { attentes.delete(this); return editReply.call(this, options); }
      a.envoi = null;
      a.lancer();
      throw e;
    }
  };
}
for (const C of [CommandInteraction, MessageComponentInteraction, ModalSubmitInteraction]) patch(C);

module.exports = { attach: client => fast.add(client), PATIENCE };
