import SwiftUI

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

/// Date « 31/12 20:30 » ou « 31/12/2027 20:30 » (heure de l'iPhone) → millisecondes, comme l'appli PC.
func parseWhen(_ raw: String) -> Double? {
    let s = raw.trimmed.replacingOccurrences(of: "h", with: ":")
    guard !s.isEmpty else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.timeZone = .current
    f.isLenient = false
    let now = Date()
    let cal = Calendar.current
    f.dateFormat = "dd/MM/yyyy HH:mm"
    if let d = f.date(from: s) { return d.timeIntervalSince1970 * 1000 }
    f.dateFormat = "dd/MM HH:mm"
    guard let d = f.date(from: s) else { return nil }
    var comps = cal.dateComponents([.day, .month, .hour, .minute], from: d)
    comps.year = cal.component(.year, from: now)
    guard let sameYear = cal.date(from: comps) else { return nil }
    let date = sameYear < now ? (cal.date(byAdding: .year, value: 1, to: sameYear) ?? sameYear) : sameYear
    return date.timeIntervalSince1970 * 1000
}

// MARK: - Page Messages (créateur de messages, comme sur PC)

struct MessagesPage: View {
    @EnvironmentObject var manager: Manager

    @State private var templates: [JSON] = []
    @State private var queue: [JSON] = []
    @State private var messagesLoaded = false
    @State private var error: String?
    @State private var actionError: String?

    @State private var bots: [JSON] = []
    @State private var botPick = ""
    @State private var guilds: [JSON] = []
    @State private var guildPick = ""
    @State private var channels: [JSON] = []
    @State private var chanPick = ""
    @State private var loadingPlaces = false
    @State private var placesError = ""

    @State private var title = ""
    @State private var text = ""
    @State private var color = "5865F2"
    @State private var image = ""
    @State private var label = ""
    @State private var link = ""
    @State private var plain = false
    @State private var whenText = ""
    @State private var templateName = ""
    @State private var busy = false

    var body: some View {
        PageScroll {
            if let e = error {
                ErrorBox(message: e) { Task { await loadMessages() } }
            } else if !messagesLoaded {
                LoadingCard()
            } else {
                if let e = actionError { ErrorNotice(text: e) }
                if !placesError.isEmpty { ErrorNotice(text: placesError) }
                destinationCard
                composerCard
                previewCard
                templatesCard
                queueCard
            }
        }
        .appToolbar("Messages")
        .task {
            manager.touch(view: "createur")
            await loadBots()
            while !Task.isCancelled {
                await loadMessages()
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            }
        }
    }

    // MARK: Où envoyer

    private var onlineBots: [JSON] { bots.filter { jstr($0["state"]) == "online" } }

    private var destinationCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Où envoyer le message")
            Card {
                VStack(alignment: .leading, spacing: 11) {
                    if onlineBots.isEmpty {
                        fieldHelp("Aucun bot en ligne pour l’instant. Démarre un bot dans la page Bots pour envoyer un message.")
                        Button("Actualiser") { Task { await loadBots() } }
                            .buttonStyle(SoftButtonStyle())
                    } else {
                        VStack(alignment: .leading, spacing: 5) {
                            fieldLabel("Bot")
                            ChoiceMenu(options: onlineBots.map { b in
                                let n = jstr(b["name"])
                                let id = String(jint(b["id"]))
                                return (id, "\(n.isEmpty ? jstr(b["product"]) : n) (n°\(id))")
                            }, current: botPick, emptyLabel: "Choisir un bot…", disabled: loadingPlaces) { id in
                                chooseBot(id)
                            }
                        }
                        VStack(alignment: .leading, spacing: 5) {
                            fieldLabel("Serveur")
                            if guilds.isEmpty {
                                fieldHelp(loadingPlaces ? "Chargement des serveurs…" : (botPick.isEmpty ? "Choisis d’abord un bot." : "Ce bot n’est sur aucun serveur (il doit être en ligne)."))
                                if !botPick.isEmpty && !loadingPlaces {
                                    Button("Recharger les serveurs") { Task { await loadGuilds() } }
                                        .buttonStyle(SoftButtonStyle())
                                }
                            } else {
                                ChoiceMenu(options: guilds.map { (jstr($0["id"]), jstr($0["name"])) }, current: guildPick,
                                           emptyLabel: "Choisir un serveur…", disabled: loadingPlaces) { id in
                                    chooseGuild(id)
                                }
                            }
                        }
                        VStack(alignment: .leading, spacing: 5) {
                            fieldLabel("Salon")
                            if channels.isEmpty {
                                fieldHelp(loadingPlaces ? "Chargement des salons…" : (guildPick.isEmpty ? "Choisis d’abord un serveur." : "Aucun salon texte trouvé sur ce serveur."))
                            } else {
                                ChoiceMenu(options: channels.map { (jstr($0["id"]), "#" + jstr($0["name"])) }, current: chanPick,
                                           emptyLabel: "Choisir un salon…", disabled: loadingPlaces) { id in
                                    chanPick = id
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private func loadBots() async {
        do {
            let r = try await manager.get("/api/bots")
            bots = jobjs(r["bots"])
            let online = bots.filter { jstr($0["state"]) == "online" }
            if online.isEmpty {
                botPick = ""
                guilds = []; guildPick = ""; channels = []; chanPick = ""
            } else if botPick.isEmpty || !online.contains(where: { String(jint($0["id"])) == botPick }) {
                botPick = String(jint(online[0]["id"]))
                await loadGuilds()
            }
        } catch {
            placesError = errorFull(error)
        }
    }

    private func chooseBot(_ id: String) {
        botPick = id
        guilds = []; guildPick = ""; channels = []; chanPick = ""
        placesError = ""
        Task { await loadGuilds() }
    }

    private func loadGuilds() async {
        guard let bid = Int(botPick) else { return }
        loadingPlaces = true
        defer { loadingPlaces = false }
        do {
            let d = try await manager.get("/api/bots/\(bid)")
            guilds = jobjs(d["servers"])
            channels = []; chanPick = ""
            if guilds.contains(where: { jstr($0["id"]) == guildPick }) {
                await loadChannels()
            } else if let first = guilds.first {
                guildPick = jstr(first["id"])
                await loadChannels()
            } else {
                guildPick = ""
            }
            placesError = ""
        } catch {
            guilds = []; guildPick = ""; channels = []; chanPick = ""
            placesError = errorFull(error)
        }
    }

    private func chooseGuild(_ id: String) {
        guildPick = id
        channels = []; chanPick = ""
        placesError = ""
        Task { await loadChannels() }
    }

    private func loadChannels() async {
        guard let bid = Int(botPick), !guildPick.isEmpty else { return }
        loadingPlaces = true
        defer { loadingPlaces = false }
        do {
            let r = try await manager.get("/api/bots/\(bid)/channels?guild=\(guildPick)")
            channels = jobjs(r["channels"])
            if !channels.contains(where: { jstr($0["id"]) == chanPick }) {
                chanPick = channels.first.map { jstr($0["id"]) } ?? ""
            }
            placesError = ""
        } catch {
            channels = []; chanPick = ""
            placesError = errorFull(error)
        }
    }

    // MARK: Le message

    private var parsedWhen: Double? { parseWhen(whenText) }

    private var hasContent: Bool {
        !title.trimmed.isEmpty || !text.trimmed.isEmpty || !image.trimmed.isEmpty
    }

    private var canSend: Bool {
        !busy && !botPick.isEmpty && !guildPick.isEmpty && !chanPick.isEmpty && hasContent
            && (whenText.trimmed.isEmpty || parsedWhen != nil)
    }

    private var composerCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Le message")
            Card {
                VStack(alignment: .leading, spacing: 12) {
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Titre")
                        TextField("", text: $title, prompt: Text("Titre (facultatif)").foregroundColor(Theme.muted))
                            .darkField()
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Texte")
                        TextField("", text: $text, prompt: Text("Ton message…").foregroundColor(Theme.muted), axis: .vertical)
                            .lineLimit(3...8)
                            .darkField()
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Couleur")
                        HStack(spacing: 10) {
                            Circle()
                                .fill(Color(hex: color))
                                .frame(width: 30, height: 30)
                                .overlay(Circle().strokeBorder(Theme.stroke, lineWidth: 1))
                            TextField("", text: $color, prompt: Text("5865F2").foregroundColor(Theme.muted))
                                .darkField()
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                        }
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Lien de l’image")
                        TextField("", text: $image, prompt: Text("https://… (facultatif)").foregroundColor(Theme.muted))
                            .darkField()
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Bouton (facultatif)")
                        TextField("", text: $label, prompt: Text("Texte du bouton").foregroundColor(Theme.muted))
                            .darkField()
                        TextField("", text: $link, prompt: Text("Lien du bouton (https://…)").foregroundColor(Theme.muted))
                            .darkField()
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                        fieldHelp("Pour un bouton, il faut un texte et un lien http(s).")
                    }
                    Toggle(isOn: $plain) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Message classique")
                                .font(Theme.font(14.5, .semibold))
                                .foregroundColor(Theme.text)
                            fieldHelp("Sans cadre, sans titre et sans bouton : juste le texte.")
                        }
                    }
                    .tint(Theme.accent)
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Envoyer plus tard (facultatif)")
                        TextField("", text: $whenText, prompt: Text("31/12 20:30").foregroundColor(Theme.muted))
                            .darkField()
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        if whenText.trimmed.isEmpty {
                            fieldHelp("Laisse vide pour envoyer tout de suite. Sinon : 31/12 20:30 ou 31/12/2027 20:30.")
                        } else if let ms = parsedWhen {
                            fieldHelp(whenHint(ms))
                        } else {
                            Text("Cette date n’est pas au bon format. Exemple : 31/12 20:30")
                                .font(Theme.font(12.5, .medium))
                                .foregroundColor(Theme.danger)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    Button {
                        Task { await send() }
                    } label: {
                        Text(busy ? "Un instant…" : (parsedWhen != nil ? "Programmer l’envoi" : "Envoyer maintenant"))
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!canSend)
                    .opacity(canSend ? 1 : 0.5)
                    if botPick.isEmpty || guildPick.isEmpty || chanPick.isEmpty {
                        fieldHelp("Choisis le bot, le serveur et le salon en haut.")
                    }
                }
            }
        }
    }

    private func whenHint(_ ms: Double) -> String {
        let d = Date(timeIntervalSince1970: ms / 1000)
        let cal = Calendar.current
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        f.dateFormat = cal.component(.year, from: d) == cal.component(.year, from: Date()) ? "dd/MM HH:mm" : "dd/MM/yyyy HH:mm"
        return "Sera envoyé le \(f.string(from: d))."
    }

    private func send() async {
        guard let bid = Int(botPick) else { return }
        let w = whenText.trimmed
        let at = parseWhen(w)
        if !w.isEmpty && at == nil {
            manager.toast("Date invalide. Exemple : 31/12 20:30", bad: true)
            return
        }
        guard !guildPick.isEmpty, !chanPick.isEmpty else {
            manager.toast("Choisis le bot, le serveur et le salon.", bad: true)
            return
        }
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            var body: JSON = ["guild": guildPick, "channel": chanPick, "title": title, "text": text,
                              "color": color, "image": image, "label": label, "link": link, "plain": plain]
            if let at = at { body["at"] = Int(at) }
            let r = try await manager.post("/api/bots/\(bid)/send", body)
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? (at == nil ? "Message envoyé." : "Message programmé.") : m)
            await loadMessages()
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    // MARK: Aperçu

    private var previewCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Aperçu")
            Card {
                if plain {
                    let body = text.trimmed.isEmpty ? "Ton message apparaîtra ici." : text.trimmed
                    Text(body)
                        .font(Theme.font(14.5, .medium))
                        .foregroundColor(text.trimmed.isEmpty ? Theme.muted : Theme.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    HStack(alignment: .top, spacing: 10) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(Color(hex: color))
                            .frame(width: 4)
                        VStack(alignment: .leading, spacing: 7) {
                            if !title.trimmed.isEmpty {
                                Text(title.trimmed)
                                    .font(Theme.font(16, .bold))
                                    .foregroundColor(Theme.text)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            if !text.trimmed.isEmpty && !title.trimmed.isEmpty {
                                Rectangle().fill(Color.white.opacity(0.12)).frame(height: 1)
                            }
                            if !text.trimmed.isEmpty { markdownText(text.trimmed) }
                            let img = image.trimmed
                            if img.hasPrefix("https://"), let u = URL(string: img) {
                                AsyncImage(url: u) { phase in
                                    if let i = phase.image {
                                        i.resizable().scaledToFit()
                                    } else {
                                        EmptyView()
                                    }
                                }
                                .frame(maxHeight: 150)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                            }
                            if !label.trimmed.isEmpty {
                                Text(label.trimmed)
                                    .font(Theme.font(14, .semibold))
                                    .foregroundColor(Theme.text)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 9)
                                    .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            }
                            if title.trimmed.isEmpty && text.trimmed.isEmpty && image.trimmed.isEmpty {
                                Text("Ton message apparaîtra ici.")
                                    .font(Theme.font(14, .medium))
                                    .foregroundColor(Theme.muted)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(12)
                    .background(Color.black.opacity(0.28), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
            }
        }
    }

    @ViewBuilder
    private func markdownText(_ raw: String) -> some View {
        let lines = raw.components(separatedBy: .newlines)
        VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                let t = line.replacingOccurrences(of: "**", with: "")
                if t.hasPrefix("-# ") {
                    Text(String(t.dropFirst(3)))
                        .font(Theme.font(12, .medium))
                        .foregroundColor(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                } else if t.hasPrefix("## ") || t.hasPrefix("# ") {
                    Text(String(t.drop { $0 == "#" || $0 == " " }))
                        .font(Theme.font(15, .bold))
                        .foregroundColor(Theme.text)
                        .fixedSize(horizontal: false, vertical: true)
                } else if !t.isEmpty {
                    Text(t)
                        .font(Theme.font(14, .regular))
                        .foregroundColor(Theme.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Modèles

    private var templatesCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Modèles")
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    if templates.isEmpty {
                        fieldHelp("Aucun modèle enregistré. Écris un message puis enregistre-le ici pour le réutiliser.")
                    }
                    ForEach(Array(templates.enumerated()), id: \.offset) { idx, t in
                        if idx > 0 { RowSep() }
                        let msg = jdict(t["msg"])
                        VStack(alignment: .leading, spacing: 6) {
                            Text(jstr(t["name"]))
                                .font(Theme.font(14.5, .semibold))
                                .foregroundColor(Theme.text)
                            fieldHelp(templateSummary(msg))
                            HStack(spacing: 8) {
                                Button("Utiliser") { useTemplate(msg) }
                                    .buttonStyle(SoftButtonStyle())
                                Button("Supprimer") { confirmDeleteTemplate(jstr(t["name"])) }
                                    .buttonStyle(DangerButtonStyle())
                            }
                        }
                    }
                    RowSep()
                    VStack(alignment: .leading, spacing: 6) {
                        fieldLabel("Nom du modèle")
                        TextField("", text: $templateName, prompt: Text("Exemple : Bienvenue").foregroundColor(Theme.muted))
                            .darkField()
                        Button(busy ? "Un instant…" : "Enregistrer comme modèle") {
                            Task { await saveTemplate() }
                        }
                        .buttonStyle(SoftButtonStyle())
                        .disabled(busy || templateName.trimmed.isEmpty || !hasContent)
                        .opacity(templateName.trimmed.isEmpty || !hasContent || busy ? 0.5 : 1)
                        if !hasContent {
                            fieldHelp("Écris au moins un titre, un texte ou une image avant d’enregistrer un modèle.")
                        }
                    }
                }
            }
        }
    }

    private func templateSummary(_ msg: JSON) -> String {
        var parts: [String] = []
        let t = jstr(msg["title"]).trimmed
        if !t.isEmpty { parts.append(t) }
        let x = jstr(msg["text"]).trimmed
        if !x.isEmpty { parts.append(x.count > 70 ? String(x.prefix(70)) + "…" : x) }
        if !jstr(msg["image"]).trimmed.isEmpty { parts.append("image") }
        if !jstr(msg["label"]).trimmed.isEmpty { parts.append("bouton : " + jstr(msg["label"])) }
        if jbool(msg["plain"]) { parts.append("message classique") }
        return parts.isEmpty ? "Message vide" : parts.joined(separator: " · ")
    }

    private func useTemplate(_ msg: JSON) {
        title = jstr(msg["title"])
        text = jstr(msg["text"])
        let c = jstr(msg["color"]).trimmed
        color = c.isEmpty ? "5865F2" : c
        image = jstr(msg["image"])
        label = jstr(msg["label"])
        link = jstr(msg["link"])
        plain = jbool(msg["plain"])
        actionError = nil
        manager.toast("Modèle chargé.")
    }

    private func confirmDeleteTemplate(_ name: String) {
        manager.ask("Supprimer le modèle ?", "« \(name) » sera retiré de tes modèles.", label: "Supprimer", danger: true) {
            Task { await deleteTemplate(name) }
        }
    }

    private func deleteTemplate(_ name: String) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let r = try await manager.post("/api/messages", ["action": "delete", "name": name])
            templates = jobjs(r["templates"])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Modèle supprimé." : m)
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func saveTemplate() async {
        let name = templateName.trimmed
        guard !name.isEmpty else { return }
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let body: JSON = ["action": "save", "name": name, "title": title, "text": text, "color": color,
                              "image": image, "label": label, "link": link, "plain": plain]
            let r = try await manager.post("/api/messages", body)
            templates = jobjs(r["templates"])
            templateName = ""
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Modèle enregistré." : m)
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    // MARK: Messages programmés

    private var queueCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Messages programmés")
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    if queue.isEmpty {
                        fieldHelp("Aucun message programmé pour l’instant.")
                    }
                    ForEach(Array(queue.enumerated()), id: \.offset) { idx, q in
                        if idx > 0 { RowSep() }
                        HStack(alignment: .top, spacing: 10) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("\(dateTimeStr(jdbl(q["at"]))) · #\(jstr(q["channelName"]))")
                                    .font(Theme.font(13.5, .semibold))
                                    .foregroundColor(Theme.text)
                                let t = jstr(q["title"])
                                if !t.isEmpty { fieldHelp(t) }
                            }
                            Spacer(minLength: 6)
                            Button("Annuler l’envoi") { confirmCancel(q) }
                                .buttonStyle(SoftButtonStyle())
                        }
                    }
                }
            }
        }
    }

    private func confirmCancel(_ q: JSON) {
        let id = jstr(q["id"])
        manager.ask("Annuler cet envoi ?", "Le message programmé ne sera pas envoyé.", label: "Annuler l’envoi", danger: true) {
            Task { await cancelQueued(id) }
        }
    }

    private func cancelQueued(_ id: String) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let r = try await manager.post("/api/messages", ["action": "cancel", "id": id])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Envoi annulé." : m)
            await loadMessages()
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func loadMessages() async {
        do {
            let r = try await manager.get("/api/messages")
            templates = jobjs(r["templates"])
            queue = jobjs(r["queue"])
            messagesLoaded = true
            error = nil
        } catch {
            if !messagesLoaded { self.error = errorFull(error) }
        }
    }
}
