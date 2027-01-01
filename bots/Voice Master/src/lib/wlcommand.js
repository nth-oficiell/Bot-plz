const { SlashCommandBuilder } = require("discord.js");
const { msg, done, fail } = require("./v2");
const wl = require("./wl");

function apply(client, guildId, user, add) {
    if (client.config.owners.includes(user.id)) return fail("Le propriétaire du bot a déjà tous les accès.");
    if (add && user.bot) return fail("Un bot ne peut pas être ajouté à la whitelist.");
    if (!wl.set(guildId, user.id, add)) return fail(`${user} est ${add ? "déjà" : "n'est pas"} dans la whitelist.`);
    return done("Whitelist mise à jour", `${user} a été ${add ? "ajouté à" : "retiré de"} la whitelist.`);
}

// Fabrique les commandes wl (add = true) et unwl (add = false).
module.exports = (name, description, add) => ({
    name,
    description,
    arguments: "<user>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    noWhitelist: true, // un membre whitelisté ne peut pas gérer la whitelist
    async execute(client, message, args) {
        const id = (args[0] || "").match(/^(?:<@!?)?(\d{17,20})>?$/)?.[1];
        const user = id ? await client.users.fetch(id).catch(() => null) : null;
        if (!user) return message.channel.send(msg(fail(`Utilisation : \`${client.config.prefix}${name} <@membre ou ID>\``)));
        message.channel.send(msg(apply(client, message.guild.id, user, add)));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser("user");
        interaction.reply(msg(apply(client, interaction.guildId, user, add), { ephemeral: true }));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(0)
            .setContexts(0)
            .addUserOption(o => o.setName("user").setDescription("Membre visé").setRequired(true));
    }
});
