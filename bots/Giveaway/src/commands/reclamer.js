const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { card, error, success } = require("../utils/v2");
const panelstore = require("../panelstore");
const giveaway = require("../giveaway");

const HOUR = 3600000;
const label = ms => (ms % (24 * HOUR) === 0 ? `${ms / (24 * HOUR)} jour${ms > 24 * HOUR ? "s" : ""}` : `${ms / HOUR} heure${ms > HOUR ? "s" : ""}`);

function parse(raw) {
    const m = /^(\d{1,3})\s*(h|j|d)$/i.exec(String(raw || "").trim());
    const ms = m ? Number(m[1]) * (m[2].toLowerCase() === "h" ? HOUR : 24 * HOUR) : 0;
    return ms >= HOUR && ms <= 14 * 24 * HOUR ? ms : null;
}

function run(guildId, raw) {
    if (!raw) {
        const ms = giveaway.claimMs(guildId);
        return card({
            title: "Réclamer son lot",
            body: [
                ms ? `Les gagnants ont **${label(ms)}** pour cliquer sur « Récupérer mon lot ». Après, un autre gagnant est tiré.` : "Aucun délai : les gagnants gardent leur lot sans rien faire.",
                "-# Changer : `reclamer 24h` ou `reclamer 2j`. Arrêter : `reclamer off`."
            ]
        });
    }
    const conf = panelstore.get(guildId);
    if (/^(off|non|0)$/i.test(raw.trim())) {
        delete conf.claimMs;
        panelstore.save();
        return success("Réclamer son lot", "Désactivé pour les prochains giveaways.");
    }
    const ms = parse(raw);
    if (!ms) return error("Donne un délai entre 1 heure et 14 jours, par exemple `24h` ou `2j`. Pour arrêter : `off`.");
    conf.claimMs = ms;
    panelstore.save();
    return success("Réclamer son lot", `Les prochains gagnants auront **${label(ms)}** pour cliquer sur « Récupérer mon lot ». Après, un autre gagnant sera tiré.`);
}

module.exports = {
    name: "reclamer",
    description: "Délai pour réclamer son lot, sinon un autre gagnant est tiré",
    arguments: "[24h/2j/off]",
    aliases: ["claim"],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args) { return message.channel.send(run(message.guild.id, args.join(""))); },
    async executeSlash(client, interaction) { return interaction.reply(run(interaction.guildId, interaction.options.getString("delai"))); },
    get data() {
        return new SlashCommandBuilder().setName(this.name).setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions[0])
            .addStringOption(o => o.setName("delai").setDescription("24h, 2j, ou off pour arrêter").setRequired(false).setMaxLength(10));
    }
};
