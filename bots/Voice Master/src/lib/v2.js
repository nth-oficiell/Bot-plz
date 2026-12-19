const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags
} = require("discord.js");

const PINK = 0xFF69B4;

function box(lines, color = PINK) {
    return new ContainerBuilder()
        .setAccentColor(color)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(Array.isArray(lines) ? lines.join("\n") : String(lines)));
}

const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const text = (c) => new TextDisplayBuilder().setContent(c);

function msg(lines, { ephemeral = false, color = PINK } = {}) {
    return {
        components: [box(lines, color)],
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
        allowedMentions: { parse: [] }
    };
}

function edit(lines, color = PINK) {
    return { components: [box(lines, color)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = { PINK, box, sep, text, msg, edit };
