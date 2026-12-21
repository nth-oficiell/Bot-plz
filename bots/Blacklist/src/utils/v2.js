const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    MessageFlags
} = require("discord.js");

const COLOR = 0x6366F1;
const MAX_TEXT = 3800;

const text = (content) => new TextDisplayBuilder().setContent(String(content).slice(0, MAX_TEXT));
const separator = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

function container(title, body) {
    const c = new ContainerBuilder().setAccentColor(COLOR);
    if (title) c.addTextDisplayComponents(text(`## ${title}`));
    if (title && body) c.addSeparatorComponents(separator());
    if (body) c.addTextDisplayComponents(text(body));
    return c;
}

function payload(c, { ephemeral = false } = {}) {
    return {
        components: [c],
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
        allowedMentions: { parse: [] }
    };
}

const note = (body, opts) => payload(container(null, body), opts);

const panel = (title, body, opts) => payload(container(title, body), opts);

module.exports = { COLOR, text, separator, container, payload, note, panel };
