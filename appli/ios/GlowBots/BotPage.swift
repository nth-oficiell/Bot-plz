import SwiftUI

struct BotPage: View {
    let id: Int
    @EnvironmentObject var manager: Manager
    @Environment(\.openURL) private var openURL
    @State private var detail: JSON?
    @State private var error: String?
    @State private var tab = "apercu"
    @State private var guildPick = ""
    @State private var busy = false
    @State private var showCode = false

    private var title: String {
        guard let d = detail else { return "Bot" }
        let n = jstr(d["name"])
        return n.isEmpty ? jstr(d["product"]) : n
    }

    var body: some View {
        PageScroll {
            content
        }
        .appToolbar(title)
        .task {
            while !Task.isCancelled {
                await load()
                manager.touch(view: "bot", bot: id, tab: tab)
                try? await Task.sleep(nanoseconds: 10_000_000_000)
            }
        }
        .onChange(of: tab) { newTab in
            manager.touch(view: "bot", bot: id, tab: newTab)
        }
    }

    @ViewBuilder
    private var content: some View {
        if let d = detail {
            header(d)
            if jstr(d["state"]) == "retired" {
                HintCard(icon: "xmark.circle.fill", text: "Ce bot n’est plus proposé. Ses données sont gardées.")
            }
            if jbool(d["suspended"]) {
                HintCard(icon: "pause.circle.fill",
                         text: "Bot suspendu par l’équipe.\(jstr(d["suspendedReason"]).isEmpty ? "" : " (\(jstr(d["suspendedReason"])))")")
            }
            tabBar(d)
            switch tab {
            case "reglages":
                guildSettings(d)
            case "config":
                SettingsView(source: .bot(id, nil))
            case "perf":
                BotPerfView(id: id)
            case "erreurs":
                botErrors(d)
            default:
                overview(d)
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    private func load() async {
        do {
            let d = try await manager.get("/api/bots/\(id)")
            detail = d
            error = nil
            if tab == "reglages" && !jbool(d["guildSettings"]) { tab = "apercu" }
            if tab == "config" && !jbool(d["botSettings"]) { tab = "apercu" }
            let servers = jobjs(d["servers"])
            if guildPick.isEmpty || !servers.contains(where: { jstr($0["id"]) == guildPick }) {
                guildPick = jstr(servers.first?["id"])
            }
        } catch {
            if detail == nil { self.error = errorFull(error) }
        }
    }

    private func act(_ what: String, _ body: JSON = [:]) async {
        busy = true
        if await manager.act(id, what, body) { await load() }
        busy = false
    }

    // MARK: En-tête

    private func header(_ d: JSON) -> some View {
        let product = jstr(d["product"])
        let name = jstr(d["name"]).isEmpty ? product : jstr(d["name"])
        let st = jstr(d["state"])
        let awake = jbool(d["running"]) || st == "online" || st == "starting"
        let blocked = jbool(d["suspended"]) || jbool(d["expired"]) || st == "retired"
        let invite = URL(string: jstr(d["invite"]))
        return Card {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    BotBadge(product: product, avatar: jstr(d["avatar"]), size: 58,
                             dim: st == "stopped" || st == "expired" || st == "suspended")
                    VStack(alignment: .leading, spacing: 3) {
                        Text(name)
                            .font(Theme.font(19, .bold))
                            .foregroundColor(Theme.text)
                            .lineLimit(2)
                            .minimumScaleFactor(0.7)
                        Text("\(product) · bot n°\(id)")
                            .font(Theme.font(12.5, .medium))
                            .foregroundColor(Theme.muted)
                        StatePill(state: st)
                    }
                    Spacer(minLength: 0)
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        if awake {
                            Button("Redémarrer") {
                                manager.ask("Redémarrer \(name) ?", "Le bot sera relancé.", label: "Redémarrer") {
                                    Task { await act("restart") }
                                }
                            }
                            .buttonStyle(SoftButtonStyle())
                            .disabled(busy)
                            Button("Arrêter") {
                                manager.ask("Arrêter \(name) ?", "Le bot s’arrêtera jusqu’à son prochain démarrage.", label: "Arrêter", danger: true) {
                                    Task { await act("stop") }
                                }
                            }
                            .buttonStyle(DangerButtonStyle())
                            .disabled(busy)
                        } else {
                            Button("Démarrer") { Task { await act("start") } }
                                .buttonStyle(PrimaryButtonStyle())
                                .disabled(busy || blocked || !jbool(d["hasToken"]))
                                .opacity(blocked || !jbool(d["hasToken"]) ? 0.5 : 1)
                        }
                        if let invite = invite {
                            Button("Inviter le bot") { openURL(invite) }.buttonStyle(SoftButtonStyle())
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    private func tabs(_ d: JSON) -> [(String, String)] {
        var out: [(String, String)] = [("apercu", "Aperçu")]
        if jbool(d["guildSettings"]) { out.append(("reglages", "Réglages")) }
        if jbool(d["botSettings"]) { out.append(("config", "Configuration")) }
        out.append(("perf", "Performances"))
        let n = jobjs(d["errors"]).count
        out.append(("erreurs", n > 0 ? "Erreurs (\(n))" : "Erreurs"))
        return out
    }

    private func tabBar(_ d: JSON) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(tabs(d), id: \.0) { t in
                    Button {
                        tab = t.0
                    } label: {
                        Text(t.1)
                            .font(Theme.font(13.5, .semibold))
                            .foregroundColor(tab == t.0 ? .white : Theme.text2)
                            .padding(.horizontal, 13)
                            .padding(.vertical, 8)
                            .background(tab == t.0 ? Theme.accent : Color.white.opacity(0.08), in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.vertical, 2)
        }
    }

    // MARK: Aperçu

    @ViewBuilder
    private func overview(_ d: JSON) -> some View {
        facts(d)
        serversCard(d)
        IdentityEditor(botId: id, currentName: jstr(d["name"]).isEmpty ? jstr(d["product"]) : jstr(d["name"]),
                       currentStatus: jdict(d["status"]),
                       onDone: { await load() })
            .id("identity-\(jstr(d["name"]))-\(jstr(jdict(d["status"])["text"]))-\(jstr(jdict(d["status"])["type"]))-\(jstr(jdict(d["status"])["presence"]))")
        if manager.isOwner {
            OwnerTools(botId: id, name: title, suspended: jbool(d["suspended"]),
                       onDone: { await load() },
                       onDeleted: { manager.go(.page("bots")) })
                .id("owner-\(jbool(d["suspended"]))")
        }
        tokenCard()
        codeCard(d)
        if jbool(d["canShare"]), !jobjs(d["shared"]).isEmpty { sharedCard(d) }
    }

    private func facts(_ d: JSON) -> some View {
        let owner = jdict(d["owner"])
        let ownerName = jstr(owner["globalName"]).isEmpty ? jstr(owner["username"]) : jstr(owner["globalName"])
        let servers = jobjs(d["servers"]).count
        let guilds = servers > 0 ? servers : jint(d["guilds"])
        let expires = jdbl(d["expiresAt"])
        let remaining = d["remainingMs"] is NSNull ? nil : jdbl(d["remainingMs"])
        let hasExpiry = expires > 0
        let expText: String = hasExpiry ? "\(dateStr(expires))\(remaining != nil ? " · dans \(duree(remaining ?? 0))" : "")" : "Sans date de fin"
        let expSoon = hasExpiry && (remaining ?? 0) > 0 && (remaining ?? 0) <= 7 * 86400000
        let pingText = d["ping"] == nil || d["ping"] is NSNull ? "—" : "\(jint(d["ping"])) ms"
        return Card {
            VStack(alignment: .leading, spacing: 9) {
                if !ownerName.isEmpty { KeyValue(key: "Propriétaire", value: ownerName) }
                KeyValue(key: "Abonnement", value: expText, tone: jbool(d["expired"]) ? .bad : (expSoon ? .warn : .muted))
                KeyValue(key: "Serveurs", value: "\(thousands(guilds))")
                KeyValue(key: "Latence Discord", value: pingText)
                KeyValue(key: "Token", value: jbool(d["hasToken"]) ? "Enregistré" : "Manquant", tone: jbool(d["hasToken"]) ? .muted : .warn)
                if jdbl(d["uptime"]) > 0 { KeyValue(key: "En ligne depuis", value: duree(jdbl(d["uptime"]))) }
                if !jstr(d["tag"]).isEmpty { KeyValue(key: "Compte Discord", value: jstr(d["tag"])) }
            }
        }
    }

    @ViewBuilder
    private func serversCard(_ d: JSON) -> some View {
        let servers = jobjs(d["servers"])
        let count = max(servers.count, jint(d["guilds"]))
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Serveurs (\(count))")
            Card {
                if servers.isEmpty {
                    Text(jbool(d["online"]) ? "Le bot n’est sur aucun serveur." : "Le bot est arrêté : la liste des serveurs s’affiche quand il est en ligne.")
                        .font(Theme.font(14, .medium))
                        .foregroundColor(Theme.text2)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    VStack(spacing: 10) {
                        ForEach(Array(servers.enumerated()), id: \.offset) { idx, g in
                            if idx > 0 { RowSep() }
                            HStack(spacing: 10) {
                                CircleAvatar(name: jstr(g["name"]), avatar: jstr(g["icon"]), size: 34, tint: productColor(jstr(d["product"])))
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(jstr(g["name"]))
                                        .font(Theme.font(14.5, .semibold))
                                        .foregroundColor(Theme.text)
                                        .lineLimit(1)
                                    Text("\(thousands(jint(g["members"]))) membre\(jint(g["members"]) > 1 ? "s" : "")")
                                        .font(Theme.font(12, .medium))
                                        .foregroundColor(Theme.muted)
                                }
                                Spacer(minLength: 4)
                                if jbool(d["guildSettings"]) {
                                    Button("Régler") {
                                        guildPick = jstr(g["id"])
                                        tab = "reglages"
                                    }
                                    .buttonStyle(SoftButtonStyle())
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: Réglages d'un serveur

    @ViewBuilder
    private func guildSettings(_ d: JSON) -> some View {
        let servers = jobjs(d["servers"])
        if servers.isEmpty {
            HintCard(icon: "server.rack", text: "Aucun serveur pour l’instant : le bot doit être en ligne et invité sur un serveur.")
        } else {
            serverPicker(servers)
            SettingsView(source: .bot(id, pickedGuild(servers)))
        }
    }

    private func pickedGuild(_ servers: [JSON]) -> String {
        if servers.contains(where: { jstr($0["id"]) == guildPick }) { return guildPick }
        return jstr(servers.first?["id"])
    }

    private func serverPicker(_ servers: [JSON]) -> some View {
        let current = pickedGuild(servers)
        let cur = servers.first(where: { jstr($0["id"]) == current })
        let label = cur == nil ? "Choisir un serveur…" : "\(jstr(cur?["name"])) · \(thousands(jint(cur?["members"]))) membres"
        return Menu {
            ForEach(Array(servers.enumerated()), id: \.offset) { _, g in
                Button("\(jstr(g["name"])) · \(thousands(jint(g["members"]))) membres") {
                    guildPick = jstr(g["id"])
                }
            }
        } label: {
            HStack {
                Text(label)
                    .font(Theme.font(15, .semibold))
                    .foregroundColor(Theme.text)
                    .lineLimit(1)
                Spacer()
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(Theme.muted)
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 11)
            .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
        }
        .tint(Theme.text)
    }

    // MARK: Token

    private func tokenCard() -> some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Token du bot")
            Card {
                VStack(alignment: .leading, spacing: 9) {
                    Text("Si le bot ne démarre plus parce que son token Discord a changé, colle le nouveau ici : l’appli l’enregistre et relance le bot.")
                        .font(Theme.font(13, .medium))
                        .foregroundColor(Theme.text2)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Changer le token") {
                        manager.askText(title: "Changer le token",
                                        message: "Colle le nouveau token du bot Discord. Il ne doit pas servir à un autre bot.",
                                        placeholder: "Token du bot",
                                        secure: true,
                                        confirm: "Changer le token") { value in
                            Task {
                                if await manager.act(id, "token", ["token": value]) { await load() }
                            }
                        }
                    }
                    .buttonStyle(SoftButtonStyle())
                }
            }
        }
    }

    // MARK: Code de récupération et partage

    @ViewBuilder
    private func codeCard(_ d: JSON) -> some View {
        let code = jstr(d["code"])
        if !code.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Code de récupération")
                Card {
                    VStack(alignment: .leading, spacing: 9) {
                        Text(showCode ? code : String(repeating: "•", count: 16))
                            .font(.system(size: 15, weight: .semibold, design: .monospaced))
                            .foregroundColor(Theme.text)
                            .textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                        Text("À garder pour toi : il sert à récupérer le bot avec /recupbot. Ne le montre à personne.")
                            .font(Theme.font(12.5, .regular))
                            .foregroundColor(Theme.muted)
                            .fixedSize(horizontal: false, vertical: true)
                        HStack(spacing: 8) {
                            Button(showCode ? "Cacher" : "Afficher") { showCode.toggle() }.buttonStyle(SoftButtonStyle())
                            Button("Copier") { manager.copy(code) }.buttonStyle(SoftButtonStyle())
                        }
                    }
                }
            }
        }
    }

    private func sharedCard(_ d: JSON) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Partagé avec")
            Card {
                VStack(alignment: .leading, spacing: 7) {
                    ForEach(Array(jobjs(d["shared"]).enumerated()), id: \.offset) { _, s in
                        HStack(spacing: 9) {
                            CircleAvatar(name: jstr(s["name"]), size: 28, tint: productColor(jstr(d["product"])))
                            Text(jstr(s["name"])).font(Theme.font(14, .medium)).foregroundColor(Theme.text).lineLimit(1)
                            Spacer()
                        }
                    }
                }
            }
        }
    }

    // MARK: Erreurs du bot

    @ViewBuilder
    private func botErrors(_ d: JSON) -> some View {
        let errs = jobjs(d["errors"])
        if errs.isEmpty {
            HintCard(icon: "checkmark.seal.fill", text: "Aucune erreur récente pour ce bot.")
        } else {
            Card {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(errs.enumerated()), id: \.offset) { idx, e in
                        if idx > 0 { RowSep() }
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 7) {
                                Pill(text: jstr(e["source"]).isEmpty ? "Erreur" : jstr(e["source"]), tone: .bad)
                                Text(ago(jdbl(e["at"]))).font(Theme.font(12, .medium)).foregroundColor(Theme.muted)
                            }
                            Text(jstr(e["message"]))
                                .font(Theme.font(13.5, .medium))
                                .foregroundColor(Theme.text)
                                .fixedSize(horizontal: false, vertical: true)
                                .textSelection(.enabled)
                            if !jstr(e["stack"]).isEmpty {
                                DisclosureGroup("Détails techniques") {
                                    Text(jstr(e["stack"]))
                                        .font(.system(size: 11.5, design: .monospaced))
                                        .foregroundColor(Theme.muted)
                                        .textSelection(.enabled)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .padding(.top, 4)
                                }
                                .font(Theme.font(12.5, .semibold))
                                .foregroundColor(Theme.text2)
                                .tint(Theme.muted)
                            }
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Identité du bot

struct IdentityEditor: View {
    let botId: Int
    let currentName: String
    let currentStatus: JSON
    let onDone: () async -> Void
    @EnvironmentObject var manager: Manager
    @State private var name = ""
    @State private var statusText = ""
    @State private var statusType = "Playing"
    @State private var statusPresence = "online"
    @State private var busy = false
    @State private var ready = false

    private let types: [(String, String)] = [
        ("Playing", "Joue à"), ("Watching", "Regarde"), ("Listening", "Écoute"),
        ("Competing", "Participe à"), ("Streaming", "En stream"), ("Custom", "Statut perso"),
    ]
    private let presences: [(String, String)] = [
        ("online", "En ligne"), ("idle", "Absent"), ("dnd", "Ne pas déranger"), ("invisible", "Invisible"),
    ]

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var trimmedStatus: String { statusText.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var originalType: String { jstr(currentStatus["type"]).isEmpty ? "Playing" : jstr(currentStatus["type"]) }
    private var originalPresence: String { jstr(currentStatus["presence"]).isEmpty ? "online" : jstr(currentStatus["presence"]) }
    private var statusDirty: Bool {
        jstr(currentStatus["text"]) != trimmedStatus || originalType != statusType || originalPresence != statusPresence
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Identité")
            Card {
                VStack(alignment: .leading, spacing: 13) {
                    VStack(alignment: .leading, spacing: 6) {
                        fieldLabel("Nom du bot")
                        TextField("", text: $name, prompt: Text(currentName).foregroundColor(Theme.muted)).darkField()
                        Button(busy ? "Un instant…" : "Renommer") {
                            Task { await rename() }
                        }
                        .buttonStyle(SoftButtonStyle())
                        .disabled(busy || trimmedName.isEmpty || trimmedName == currentName)
                        .opacity(trimmedName.isEmpty || trimmedName == currentName ? 0.5 : 1)
                    }
                    RowSep()
                    VStack(alignment: .leading, spacing: 6) {
                        fieldLabel("Statut affiché dans Discord")
                        TextField("", text: $statusText, prompt: Text("Texte à côté du bot").foregroundColor(Theme.muted)).darkField()
                        HStack(spacing: 10) {
                            ChoiceMenu(options: types, current: statusType, emptyLabel: "Joue à", disabled: false) { statusType = $0 }
                            ChoiceMenu(options: presences, current: statusPresence, emptyLabel: "En ligne", disabled: false) { statusPresence = $0 }
                        }
                        Button(busy ? "Un instant…" : "Enregistrer le statut") {
                            Task { await saveStatus() }
                        }
                        .buttonStyle(SoftButtonStyle())
                        .disabled(busy || trimmedStatus.isEmpty || !statusDirty)
                        .opacity(trimmedStatus.isEmpty || !statusDirty ? 0.5 : 1)
                    }
                }
            }
        }
        .onAppear {
            guard !ready else { return }
            ready = true
            name = currentName
            statusText = jstr(currentStatus["text"])
            statusType = originalType
            statusPresence = originalPresence
        }
    }

    private func rename() async {
        busy = true
        do {
            let r = try await manager.post("/api/bots/\(botId)/rename", ["name": trimmedName])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Bot renommé." : m)
            await onDone()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }

    private func saveStatus() async {
        busy = true
        do {
            let r = try await manager.post("/api/bots/\(botId)/status", ["text": trimmedStatus, "type": statusType, "presence": statusPresence])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Statut mis à jour." : m)
            await onDone()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }
}

// MARK: - Outils owner

struct OwnerTools: View {
    let botId: Int
    let name: String
    let suspended: Bool
    let onDone: () async -> Void
    let onDeleted: () -> Void
    @EnvironmentObject var manager: Manager
    @State private var days = 30
    @State private var reason = ""
    @State private var busy = false

    private let dayChoices = [1, 7, 30, 90, 180, 365]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Owner")
            Card {
                VStack(alignment: .leading, spacing: 12) {
                    VStack(alignment: .leading, spacing: 6) {
                        fieldLabel("Prolonger l’abonnement")
                        HStack(spacing: 10) {
                            ChoiceMenu(options: dayChoices.map { ("\($0)", "\($0) jour\($0 > 1 ? "s" : "")") },
                                       current: "\(days)", emptyLabel: "30 jours", disabled: false) { days = Int($0) ?? 30 }
                            Button(busy ? "Un instant…" : "Ajouter") {
                                let n = days
                                Task { await act("extend", ["days": n], ok: "Abonnement prolongé de \(n) jour\(n > 1 ? "s" : "").") }
                            }
                            .buttonStyle(SoftButtonStyle())
                            .disabled(busy)
                        }
                    }
                    RowSep()
                    if suspended {
                        VStack(alignment: .leading, spacing: 6) {
                            fieldLabel("Réactiver le bot")
                            Button("Réactiver le bot") {
                                manager.ask("Réactiver \(name) ?", "Le bot pourra redémarrer.", label: "Réactiver") {
                                    Task { await act("unsuspend", [:], ok: "Bot réactivé.") }
                                }
                            }
                            .buttonStyle(SoftButtonStyle())
                            .disabled(busy)
                        }
                    } else {
                        VStack(alignment: .leading, spacing: 6) {
                            fieldLabel("Suspendre le bot")
                            TextField("", text: $reason, prompt: Text("Raison (facultatif)").foregroundColor(Theme.muted)).darkField()
                            Button("Suspendre") {
                                let r = reason.trimmingCharacters(in: .whitespacesAndNewlines)
                                manager.ask("Suspendre \(name) ?", "Le bot sera arrêté et son propriétaire prévenu.", label: "Suspendre", danger: true) {
                                    Task { await act("suspend", ["reason": r], ok: "Bot suspendu.") }
                                }
                            }
                            .buttonStyle(DangerButtonStyle())
                            .disabled(busy)
                        }
                    }
                    RowSep()
                    VStack(alignment: .leading, spacing: 6) {
                        fieldLabel("Supprimer le bot")
                        Button("Supprimer le bot") {
                            manager.ask("Supprimer \(name) ?", "Cette action est définitive : le bot et son abonnement seront supprimés.", label: "Supprimer", danger: true) {
                                Task { await deleteBot() }
                            }
                        }
                        .buttonStyle(DangerButtonStyle())
                        .disabled(busy)
                    }
                }
            }
        }
    }

    private func act(_ what: String, _ body: JSON, ok: String) async {
        busy = true
        do {
            let r = try await manager.post("/api/bots/\(botId)/\(what)", body)
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? ok : m, bad: jint(r["failed"]) > 0)
            await onDone()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }

    private func deleteBot() async {
        busy = true
        do {
            let r = try await manager.post("/api/bots/\(botId)/delete", ["confirm": "SUPPRIMER"])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Bot supprimé." : m)
            onDeleted()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }
}

// MARK: - Performances d'un bot

struct BotPerfView: View {
    let id: Int
    @EnvironmentObject var manager: Manager
    @State private var perf: JSON?
    @State private var error: String?

    var body: some View {
        Group {
            if let p = perf {
                content(p)
            } else if let e = error {
                ErrorBox(message: e) { Task { await load() } }
            } else {
                LoadingCard()
            }
        }
        .task {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(nanoseconds: 8_000_000_000)
            }
        }
    }

    private func load() async {
        do {
            perf = try await manager.get("/api/bots/\(id)/perf")
            error = nil
        } catch {
            if perf == nil { self.error = errorFull(error) }
        }
    }

    @ViewBuilder
    private func content(_ p: JSON) -> some View {
        if !jbool(p["up"]) {
            HintCard(icon: "moon.zzz.fill", text: "Le bot est arrêté : les performances s’affichent quand il tourne.")
        } else {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                StatTile(title: "Latence",
                         value: p["ping"] == nil || p["ping"] is NSNull ? "—" : "\(jint(p["ping"])) ms",
                         sub: "ping Discord", tone: .ok)
                StatTile(title: "Événements", value: "\(jint(p["events"]))", sub: "par minute", tone: .accent)
                StatTile(title: "Serveurs", value: "\(jint(p["guilds"]))", sub: "où le bot est présent", tone: .accent)
                StatTile(title: "Membres", value: thousands(jint(p["members"])), sub: "vus par le bot", tone: .accent)
                StatTile(title: "En ligne depuis", value: duree(jdbl(p["uptime"])), sub: "sans coupure", tone: .ok)
            }
        }
    }
}
