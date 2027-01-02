import SwiftUI

struct BotsPage: View {
    @EnvironmentObject var manager: Manager
    @State private var bots: [JSON] = []
    @State private var loaded = false
    @State private var error: String?
    @State private var search = ""
    @State private var filter = 0

    private var listTitle: String {
        manager.isOwner && !manager.isClientMode ? "Tous les bots" : "Mes bots"
    }

    var body: some View {
        PageScroll {
            content
        }
        .appToolbar(listTitle)
        .task {
            manager.touch(view: "bots")
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(nanoseconds: 12_000_000_000)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        if let e = error, bots.isEmpty {
            ErrorBox(message: e) { Task { await load() } }
        } else if !loaded {
            LoadingCard()
        } else {
            TextField("", text: $search, prompt: Text("Rechercher un bot (nom, produit, numéro)").foregroundColor(Theme.muted))
                .darkField()
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Picker("Filtre", selection: $filter) {
                Text("Tous").tag(0)
                Text("En ligne").tag(1)
                Text("Arrêtés").tag(2)
                Text("Finis").tag(3)
            }
            .pickerStyle(.segmented)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    Button("Tout démarrer") {
                        bulk("start", "Tout démarrer ?", "Tous les bots prêts seront lancés.", danger: false)
                    }.buttonStyle(SoftButtonStyle())
                    Button("Tout redémarrer") {
                        bulk("restart", "Tout redémarrer ?", "Tous les bots en ligne seront redémarrés.", danger: false)
                    }.buttonStyle(SoftButtonStyle())
                    Button("Tout arrêter") {
                        bulk("stop", "Tout arrêter ?", "Tous les bots seront arrêtés.", danger: true)
                    }.buttonStyle(DangerButtonStyle())
                }
                .padding(.vertical, 2)
            }
            rows
        }
    }

    @ViewBuilder
    private var rows: some View {
        let list = filtered
        if list.isEmpty {
            HintCard(icon: "cpu", text: bots.isEmpty ? "Aucun bot pour l’instant." : "Aucun bot ne correspond à cette recherche.")
        } else {
            Card {
                VStack(spacing: 10) {
                    ForEach(Array(list.enumerated()), id: \.offset) { idx, b in
                        if idx > 0 { RowSep() }
                        BotRow(bot: b, showOwner: manager.isOwner) { what in
                            Task {
                                if await manager.act(jint(b["id"]), what) { await load() }
                            }
                        }
                    }
                }
            }
        }
    }

    private var filtered: [JSON] {
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        return bots.filter { b in
            let st = jstr(b["state"])
            switch filter {
            case 1:
                if st != "online" && st != "starting" { return false }
            case 2:
                if !["stopped", "offline", "no_token"].contains(st) { return false }
            case 3:
                if !["expired", "suspended", "retired"].contains(st) { return false }
            default:
                break
            }
            if q.isEmpty { return true }
            let hay = [jstr(b["name"]), jstr(b["product"]), String(jint(b["id"])), jstr(b["tag"]),
                       jstr(jdict(b["owner"])["username"]), jstr(jdict(b["owner"])["globalName"])].joined(separator: " ").lowercased()
            return hay.contains(q)
        }
    }

    private func load() async {
        do {
            let r = try await manager.get("/api/bots")
            bots = jobjs(r["bots"])
            loaded = true
            error = nil
        } catch {
            if !loaded { self.error = errorFull(error) }
        }
    }

    private func bulk(_ action: String, _ title: String, _ message: String, danger: Bool) {
        manager.ask(title, message, label: "Confirmer", danger: danger) {
            Task {
                await manager.actBulk(action)
                await load()
            }
        }
    }
}

struct BotRow: View {
    let bot: JSON
    let showOwner: Bool
    let run: (String) -> Void
    @EnvironmentObject var manager: Manager

    var body: some View {
        let id = jint(bot["id"])
        let product = jstr(bot["product"])
        let name = jstr(bot["name"]).isEmpty ? product : jstr(bot["name"])
        let st = jstr(bot["state"])
        let awake = jbool(bot["running"]) || st == "online" || st == "starting"
        let blocked = jbool(bot["suspended"]) || jbool(bot["expired"]) || st == "retired"
        HStack(spacing: 8) {
            NavigationLink(value: Route.bot(id)) {
                HStack(spacing: 11) {
                    BotBadge(product: product, avatar: jstr(bot["avatar"]), size: 42, dim: st == "stopped" || st == "expired" || st == "suspended")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(name)
                            .font(Theme.font(15, .semibold))
                            .foregroundColor(Theme.text)
                            .lineLimit(1)
                        Text(subtitle(product: product, id: id))
                            .font(Theme.font(12, .medium))
                            .foregroundColor(Theme.muted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    StatePill(state: st)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Menu {
                if awake {
                    Button("Redémarrer") {
                        manager.ask("Redémarrer \(name) ?", "Le bot sera relancé.", label: "Redémarrer") { run("restart") }
                    }
                    Button("Arrêter", role: .destructive) {
                        manager.ask("Arrêter \(name) ?", "Le bot s’arrêtera jusqu’à son prochain démarrage.", label: "Arrêter", danger: true) { run("stop") }
                    }
                } else {
                    Button("Démarrer") { run("start") }
                        .disabled(blocked || !jbool(bot["hasToken"]))
                }
                Button("Ouvrir la fiche") { manager.path.append(.bot(id)) }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.system(size: 21, weight: .medium))
                    .foregroundColor(Theme.text2)
                    .frame(width: 34, height: 38)
                    .contentShape(Rectangle())
            }
        }
        .padding(.vertical, 2)
    }

    private func subtitle(product: String, id: Int) -> String {
        var parts = ["\(product) · n°\(id)"]
        if showOwner {
            let o = jdict(bot["owner"])
            let n = jstr(o["globalName"]).isEmpty ? jstr(o["username"]) : jstr(o["globalName"])
            if !n.isEmpty { parts.append(n) }
        }
        let tag = jstr(bot["tag"])
        if !tag.isEmpty { parts.append(tag) }
        return parts.joined(separator: " · ")
    }
}
