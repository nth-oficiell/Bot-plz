import SwiftUI

// MARK: - Serveurs

struct ServersPage: View {
    @EnvironmentObject var manager: Manager
    @Environment(\.openURL) private var openURL
    @State private var data: JSON?
    @State private var error: String?
    @State private var search = ""

    var body: some View {
        PageScroll { content }
            .appToolbar("Serveurs")
            .task {
                manager.touch(view: "servers")
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 20_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let d = data {
            if jint(d["botCount"]) == 0 {
                HintCard(icon: "server.rack", text: "Aucun serveur pour l’instant : tes bots doivent être en ligne.")
            } else {
                TextField("", text: $search, prompt: Text("Rechercher un serveur").foregroundColor(Theme.muted))
                    .darkField()
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                let owner = jstr(d["scope"]) == "owner"
                let all = jobjs(d["servers"])
                let q = search.trimmingCharacters(in: .whitespaces).lowercased()
                let list = q.isEmpty ? all : all.filter { jstr($0["name"]).lowercased().contains(q) || jstr($0["id"]).contains(q) }
                Text("\(thousands(list.count)) serveur\(list.count > 1 ? "s" : "") · \(thousands(jint(d["botCount"]))) bot\(jint(d["botCount"]) > 1 ? "s" : "") connecté\(jint(d["botCount"]) > 1 ? "s" : "")")
                    .font(Theme.font(12.5, .medium))
                    .foregroundColor(Theme.muted)
                    .padding(.horizontal, 4)
                if list.isEmpty {
                    HintCard(icon: "magnifyingglass", text: "Aucun serveur ne correspond à cette recherche.")
                } else {
                    Card {
                        VStack(spacing: 12) {
                            ForEach(Array(list.enumerated()), id: \.offset) { idx, s in
                                if idx > 0 { RowSep() }
                                row(s, owner: owner)
                            }
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    private func row(_ s: JSON, owner: Bool) -> some View {
        let botsField = s["bots"]
        let botText: String
        if let n = botsField as? NSNumber {
            let c = n.intValue
            botText = "\(c) bot\(c > 1 ? "s" : "")"
        } else {
            let c = jobjs(botsField).count
            botText = "\(c) de tes bot\(c > 1 ? "s" : "")"
        }
        let members = jint(s["members"])
        let who = jobjs(s["who"])
        let vanity = jstr(s["vanity"])
        return HStack(alignment: .top, spacing: 11) {
            CircleAvatar(name: jstr(s["name"]), avatar: jstr(s["icon"]), size: 40, tint: Theme.accent)
            VStack(alignment: .leading, spacing: 3) {
                Text(jstr(s["name"]))
                    .font(Theme.font(15, .semibold))
                    .foregroundColor(Theme.text)
                    .lineLimit(1)
                Text("\(botText) · \(thousands(members)) membre\(members > 1 ? "s" : "")")
                    .font(Theme.font(12.5, .medium))
                    .foregroundColor(Theme.muted)
                    .lineLimit(1)
                if !who.isEmpty {
                    HStack(spacing: -7) {
                        ForEach(Array(who.enumerated()), id: \.offset) { _, w in
                            BotBadge(product: jstr(w["product"]), avatar: jstr(w["avatar"]), size: 22)
                                .overlay(RoundedRectangle(cornerRadius: 22 * 0.28, style: .continuous).strokeBorder(Theme.bg, lineWidth: 1.5))
                        }
                        if jint(s["whoTotal"]) > who.count {
                            Text("+\(jint(s["whoTotal"]) - who.count)")
                                .font(Theme.font(11, .bold))
                                .foregroundColor(Theme.muted)
                                .padding(.leading, 12)
                        }
                    }
                    .padding(.top, 2)
                }
            }
            Spacer(minLength: 4)
            if !vanity.isEmpty {
                Button("Ouvrir") {
                    if let u = URL(string: "https://discord.gg/\(vanity)") { openURL(u) }
                }
                .buttonStyle(SoftButtonStyle())
            }
        }
    }

    private func load() async {
        do {
            data = try await manager.get("/api/servers")
            error = nil
        } catch {
            if data == nil { self.error = errorText(error) }
        }
    }
}

// MARK: - Erreurs

struct ErrorsPage: View {
    @EnvironmentObject var manager: Manager
    @State private var data: JSON?
    @State private var bots: [JSON] = []
    @State private var error: String?
    @State private var filter = ""

    private var canManage: Bool { manager.isOwner || manager.can("errors") }

    private var filterOptions: [(String, String)] {
        var out: [(String, String)] = [("", "Tous les bots")]
        if canManage { out.append(("manager", "Manager (pas un bot)")) }
        for b in bots {
            let n = jstr(b["name"]).isEmpty ? jstr(b["product"]) : jstr(b["name"])
            out.append(("\(jint(b["id"]))", "n°\(jint(b["id"])) · \(n)"))
        }
        return out
    }

    var body: some View {
        PageScroll { content }
            .appToolbar("Erreurs")
            .task {
                manager.touch(view: "errors")
                if let bl = try? await manager.get("/api/bots") { bots = jobjs(bl["bots"]) }
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 15_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let d = data {
            ChoiceMenu(options: filterOptions, current: filter, emptyLabel: "Tous les bots", disabled: false) { v in
                filter = v
                Task { await load() }
            }
            HStack {
                Text("\(thousands(jint(d["total"]))) erreur\(jint(d["total"]) > 1 ? "s" : "")")
                    .font(Theme.font(12.5, .medium))
                    .foregroundColor(Theme.muted)
                Spacer()
                if canManage {
                    Button("Vider le journal") {
                        manager.ask("Vider le journal des erreurs ?", "Toutes les erreurs enregistrées seront effacées.", label: "Vider", danger: true) {
                            Task { await clearErrors() }
                        }
                    }
                    .buttonStyle(SoftButtonStyle())
                }
            }
            let list = jobjs(d["errors"])
            if list.isEmpty {
                HintCard(icon: "checkmark.seal.fill", text: "Aucune erreur enregistrée. Tout va bien.")
            } else {
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(list.enumerated()), id: \.offset) { idx, e in
                            if idx > 0 { RowSep() }
                            errorRow(e)
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    private func errorRow(_ e: JSON) -> some View {
        let sid = e["subId"] is NSNull || e["subId"] == nil ? 0 : jint(e["subId"])
        let name = jstr(e["name"])
        let product = jstr(e["product"])
        let title = sid > 0 ? "\(name.isEmpty ? "Bot" : name) · n°\(sid)" : product
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 7) {
                Pill(text: title.isEmpty ? "Manager" : title, tone: sid > 0 ? .accent : .muted)
                if !jstr(e["source"]).isEmpty { Pill(text: jstr(e["source"]), tone: .bad) }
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

    private func load() async {
        do {
            let path = "/api/errors" + (filter.isEmpty ? "" : "?bot=\(filter)")
            data = try await manager.get(path)
            error = nil
        } catch {
            if data == nil { self.error = errorText(error) }
        }
    }

    private func clearErrors() async {
        do {
            let r = try await manager.post("/api/errors/clear")
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Journal vidé." : m)
            await load()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
    }
}

// MARK: - Historique

struct AuditPage: View {
    @EnvironmentObject var manager: Manager
    @State private var entries: [JSON] = []
    @State private var loaded = false
    @State private var error: String?

    var body: some View {
        PageScroll { content }
            .appToolbar("Historique")
            .task {
                manager.touch(view: "audit")
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 25_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if loaded {
            if entries.isEmpty {
                HintCard(icon: "clock", text: "Aucune action enregistrée pour l’instant.")
            } else {
                Text("\(thousands(entries.count)) dernière\(entries.count > 1 ? "s" : "") action\(entries.count > 1 ? "s" : "")")
                    .font(Theme.font(12.5, .medium))
                    .foregroundColor(Theme.muted)
                    .padding(.horizontal, 4)
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(entries.enumerated()), id: \.offset) { idx, e in
                            if idx > 0 { RowSep() }
                            row(e)
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    @ViewBuilder
    private func row(_ e: JSON) -> some View {
        let sid = e["subId"] is NSNull || e["subId"] == nil ? 0 : jint(e["subId"])
        if sid > 0 {
            NavigationLink(value: Route.bot(sid)) {
                rowBody(e, sid: sid)
            }
            .buttonStyle(.plain)
        } else {
            rowBody(e, sid: 0)
        }
    }

    private func rowBody(_ e: JSON, sid: Int) -> some View {
        let info = actionInfo(jstr(e["action"]))
        let product = jstr(e["product"]).isEmpty ? "Manager" : jstr(e["product"])
        return HStack(alignment: .top, spacing: 10) {
            if sid > 0 {
                BotBadge(product: product, size: 30)
            } else {
                CircleAvatar(name: info.0, size: 30, tint: info.1.color)
            }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(info.0)
                        .font(Theme.font(13, .bold))
                        .foregroundColor(info.1.color)
                    Text("· \(ago(jdbl(e["at"])))")
                        .font(Theme.font(12, .medium))
                        .foregroundColor(Theme.muted)
                }
                Text(jstr(e["detail"]))
                    .font(Theme.font(13.5, .medium))
                    .foregroundColor(Theme.text)
                    .fixedSize(horizontal: false, vertical: true)
                if !jstr(e["actor"]).isEmpty {
                    Text("par \(jstr(e["actor"]))")
                        .font(Theme.font(12, .medium))
                        .foregroundColor(Theme.muted)
                }
            }
            Spacer(minLength: 0)
            if sid > 0 {
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(Theme.muted)
                    .padding(.top, 4)
            }
        }
        .contentShape(Rectangle())
    }

    private func load() async {
        do {
            let r = try await manager.get("/api/audit")
            entries = jobjs(r["entries"])
            loaded = true
            error = nil
        } catch {
            if !loaded { self.error = errorText(error) }
        }
    }
}

// MARK: - Performances

struct MonitorPage: View {
    @EnvironmentObject var manager: Manager
    @State private var data: JSON?
    @State private var error: String?

    var body: some View {
        PageScroll { content }
            .appToolbar("Performances")
            .task {
                manager.touch(view: "monitor")
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 6_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let d = data {
            if d["process"] is [String: Any] {
                let p = jdict(d["process"])
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                    StatTile(title: "RAM du manager", value: mo(jdbl(p["ram"])), sub: "sur \(mo(jdbl(p["ramLimit"])))", tone: .accent)
                    StatTile(title: "Processeur", value: "\(numberText(jdbl(p["cpu"]), 1)) %", sub: "\(jint(p["cores"])) cœur\(jint(p["cores"]) > 1 ? "s" : "")", tone: jdbl(p["cpu"]) > 80 ? .bad : .ok)
                    StatTile(title: "Retard", value: "\(jint(p["lag"])) ms", sub: "boucle du manager", tone: jint(p["lag"]) > 120 ? .bad : .ok)
                    StatTile(title: "Mémoire Node", value: mo(jdbl(p["heap"])), sub: "Node \(jstr(p["node"]))", tone: .accent)
                    StatTile(title: "Manager lancé", value: duree(jdbl(p["uptime"])), sub: "depuis le démarrage", tone: .ok)
                }
            }
            SectionTitle(text: "Bots")
            let bots = jobjs(d["bots"])
            if bots.isEmpty {
                HintCard(icon: "cpu", text: "Aucun bot pour l’instant.")
            } else {
                Card {
                    VStack(spacing: 11) {
                        ForEach(Array(bots.enumerated()), id: \.offset) { idx, b in
                            if idx > 0 { RowSep() }
                            NavigationLink(value: Route.bot(jint(b["id"]))) {
                                HStack(spacing: 11) {
                                    BotBadge(product: jstr(b["product"]), avatar: jstr(b["avatar"]), size: 38, dim: !jbool(b["up"]))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(jstr(b["name"]).isEmpty ? jstr(b["product"]) : jstr(b["name"]))
                                            .font(Theme.font(14.5, .semibold))
                                            .foregroundColor(Theme.text)
                                            .lineLimit(1)
                                        let ping = b["ping"] == nil || b["ping"] is NSNull ? "—" : "\(jint(b["ping"])) ms"
                                        Text(jbool(b["up"]) ? "\(ping) · \(jint(b["events"]))/min · \(thousands(jint(b["members"]))) membres · \(jint(b["guilds"])) serveur\(jint(b["guilds"]) > 1 ? "s" : "")" : "Arrêté")
                                            .font(Theme.font(12, .medium))
                                            .foregroundColor(Theme.muted)
                                            .lineLimit(1)
                                    }
                                    Spacer(minLength: 4)
                                    Pill(text: jbool(b["up"]) ? "En ligne" : "Arrêté", tone: jbool(b["up"]) ? .ok : .muted)
                                }
                                .padding(.vertical, 2)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    private func load() async {
        do {
            data = try await manager.get("/api/monitor")
            error = nil
        } catch {
            if data == nil { self.error = errorText(error) }
        }
    }
}

// MARK: - En direct

struct LivePage: View {
    @EnvironmentObject var manager: Manager
    @State private var data: JSON?
    @State private var error: String?

    var body: some View {
        PageScroll { content }
            .appToolbar("En direct")
            .task {
                manager.touch(view: "live")
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 5_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let d = data {
            let now = jdbl(d["at"])
            let online = jobjs(d["online"])
            let gone = jobjs(d["gone"])
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                StatTile(title: "Connectés", value: "\(online.count)", sub: "sur le site et l’appli", tone: .ok)
                StatTile(title: "Visiteurs du site", value: "\(jint(d["visitors"]))", sub: "sans compte", tone: .accent)
            }
            SectionTitle(text: "En ligne")
            if online.isEmpty {
                HintCard(icon: "dot.radiowaves.left.and.right", text: "Personne sur le site ou l’appli en ce moment.")
            } else {
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(online.enumerated()), id: \.offset) { idx, p in
                            if idx > 0 { RowSep() }
                            person(p, now: now)
                        }
                    }
                }
            }
            if !gone.isEmpty {
                SectionTitle(text: "Partis récemment")
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(Array(gone.prefix(10).enumerated()), id: \.offset) { idx, p in
                            if idx > 0 { RowSep() }
                            HStack(spacing: 10) {
                                CircleAvatar(name: jstr(p["name"]), avatar: jstr(p["avatar"]), size: 30, tint: Theme.muted)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(jstr(p["name"])).font(Theme.font(13.5, .semibold)).foregroundColor(Theme.text2).lineLimit(1)
                                    Text("parti \(ago(jdbl(p["last"])))").font(Theme.font(12, .medium)).foregroundColor(Theme.muted)
                                }
                                Spacer()
                            }
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    private func person(_ p: JSON, now: Double) -> some View {
        let owner = jbool(p["owner"])
        let bots = jint(p["bots"])
        let since = jdbl(p["since"])
        return HStack(alignment: .top, spacing: 10) {
            CircleAvatar(name: jstr(p["name"]), avatar: jstr(p["avatar"]), size: 38)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(jstr(p["name"])).font(Theme.font(14.5, .semibold)).foregroundColor(Theme.text).lineLimit(1)
                    if owner { Pill(text: "Owner", tone: .warn) }
                    if bots > 0 { Pill(text: "\(bots) bot\(bots > 1 ? "s" : "")", tone: .accent) }
                }
                Text("@\(jstr(p["username"])) · depuis \(duree(max(0, now - since)))")
                    .font(Theme.font(12, .medium))
                    .foregroundColor(Theme.muted)
                    .lineLimit(1)
                ForEach(Array(jobjs(p["places"]).enumerated()), id: \.offset) { _, pl in
                    HStack(spacing: 5) {
                        Image(systemName: jbool(pl["app"]) ? "iphone" : "globe")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundColor(Theme.accent)
                        Text("\(jbool(pl["app"]) ? "Appli" : "Site") · \(jstr(pl["page"]))")
                            .font(Theme.font(12.5, .medium))
                            .foregroundColor(Theme.text2)
                            .lineLimit(1)
                    }
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func load() async {
        do {
            data = try await manager.get("/api/live")
            error = nil
        } catch {
            if data == nil { self.error = errorText(error) }
        }
    }
}
