import SwiftUI

struct HeroButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(14, .semibold))
            .foregroundColor(.white)
            .padding(.horizontal, 13)
            .padding(.vertical, 9)
            .background(Color.white.opacity(configuration.isPressed ? 0.32 : 0.20), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.white.opacity(0.25), lineWidth: 1))
    }
}

struct WatchRow: Identifiable {
    let id: Int
    let product: String
    let avatar: String?
    let name: String
    let label: String
    let tone: Tone
}

struct HomePage: View {
    @EnvironmentObject var manager: Manager
    @State private var overview: JSON?
    @State private var bots: [JSON] = []
    @State private var audit: [JSON] = []
    @State private var monitor: JSON?
    @State private var live: JSON?
    @State private var servers: JSON?
    @State private var errors: JSON?
    @State private var error: String?
    @State private var maintText = ""
    @State private var maintLoaded = false

    var body: some View {
        PageScroll {
            content
        }
        .appToolbar("Accueil")
        .task {
            manager.touch(view: "overview")
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        if let o = overview {
            hero(o)
            if let u = manager.updateOffer { updateBanner(u) }
            tiles(o)
            watchCard(o)
            if manager.isOwner, o["maintenance"] is [String: Any] {
                maintenanceCard(jdict(o["maintenance"]))
            }
            auditCard
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    private func load() async {
        do {
            let o = try await manager.get("/api/overview")
            overview = o
            if !maintLoaded {
                maintText = jstr(jdict(o["maintenance"])["message"])
                maintLoaded = true
            }
            let bl = try await manager.get("/api/bots")
            bots = jobjs(bl["bots"])
            let al = try await manager.get("/api/audit")
            audit = jobjs(al["entries"])
            monitor = try? await manager.get("/api/monitor")
            if manager.isOwner {
                live = try? await manager.get("/api/live")
            } else {
                servers = try? await manager.get("/api/servers")
                errors = try? await manager.get("/api/errors")
            }
            error = nil
        } catch {
            if overview == nil { self.error = errorFull(error) }
        }
    }

    // MARK: En-tête

    private func hero(_ o: JSON) -> some View {
        let b = jdict(o["bots"])
        let online = jint(b["online"])
        let total = jint(b["total"])
        let clients = jint(o["clients"])
        let sub = manager.isOwner
            ? "\(online) en ligne sur \(total) bot\(total > 1 ? "s" : "") · \(clients) client\(clients > 1 ? "s" : "")"
            : "\(online) en ligne sur \(total) bot\(total > 1 ? "s" : "")"
        let maint = manager.isOwner && jbool(jdict(o["maintenance"])["enabled"])
        return VStack(alignment: .leading, spacing: 10) {
            Text("\(greetings()), \(manager.userName)")
                .font(Theme.font(24, .bold))
                .foregroundColor(.white)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
            Text(sub)
                .font(Theme.font(14, .medium))
                .foregroundColor(Color.white.opacity(0.86))
            if maint { Pill(text: "Maintenance en cours", tone: .warn) }
            HStack(spacing: 10) {
                Button(manager.isOwner && !manager.isClientMode ? "Tous les bots" : "Mes bots") {
                    manager.go(.page("bots"))
                }
                .buttonStyle(HeroButtonStyle())
                Button("Tout démarrer") {
                    bulk("start", "Tout démarrer ?", "Tous les bots prêts seront lancés.")
                }
                .buttonStyle(HeroButtonStyle())
            }
            .padding(.top, 4)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(colors: [Theme.accent.opacity(0.88), Theme.accent2.opacity(0.78)], startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 24, style: .continuous)
        )
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(Color.white.opacity(0.20), lineWidth: 1))
    }

    private func updateBanner(_ u: UpdateOffer) -> some View {
        let ready = u.install != nil || manager.updateFile != nil
        return Button { manager.openUpdate() } label: {
            Card {
                HStack(spacing: 11) {
                    Image(systemName: ready ? "arrow.down.circle.fill" : "arrow.down.circle")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundColor(Theme.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(ready ? "Mise à jour \(u.version) prête" : "Mise à jour \(u.version) disponible")
                            .font(Theme.font(14.5, .semibold))
                            .foregroundColor(Theme.text)
                        Text(updateBannerText)
                            .font(Theme.font(12.5, .regular))
                            .foregroundColor(manager.updateNote.isEmpty ? Theme.muted : Theme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: ready ? "square.and.arrow.down" : "chevron.right").foregroundColor(Theme.muted)
                }
            }
        }
        .buttonStyle(.plain)
    }

    private var updateBannerText: String {
        if let u = manager.updateOffer, u.install != nil { return "Touche pour installer : iOS demande de confirmer." }
        if manager.downloading { return manager.downloadingText.isEmpty ? "Téléchargement de la mise à jour…" : manager.downloadingText }
        if manager.updateFile != nil { return "Touche pour installer : iOS demande de signer le fichier avec ton outil." }
        if !manager.updateNote.isEmpty { return "Téléchargement impossible. Touche pour réessayer." }
        return "La mise à jour se télécharge toute seule."
    }

    private func bulk(_ action: String, _ title: String, _ message: String) {
        manager.ask(title, message, label: "Confirmer", danger: action == "stop") {
            Task {
                await manager.actBulk(action)
                await load()
            }
        }
    }

    // MARK: Tuiles

    @ViewBuilder
    private func tiles(_ o: JSON) -> some View {
        let b = jdict(o["bots"])
        let p = jdict(monitor?["process"])
        let onlineCount = jobjs(live?["online"]).count
        let errCount = manager.isOwner ? jint(o["errors24h"]) : jint(errors?["total"])
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
            if manager.isOwner {
                Button { manager.go(.page("monitor")) } label: {
                    StatTile(title: "RAM du manager", value: mo(jdbl(p["ram"])),
                             sub: p["ramLimit"] != nil ? "sur \(mo(jdbl(p["ramLimit"])))" : "", tone: .accent)
                }.buttonStyle(.plain)
                Button { manager.go(.page("monitor")) } label: {
                    let cpu = jdbl(p["cpu"])
                    StatTile(title: "Processeur", value: "\(numberText(cpu, 1)) %",
                             sub: "\(jint(p["cores"])) cœur\(jint(p["cores"]) > 1 ? "s" : "") · \(jint(p["lag"])) ms de retard",
                             tone: cpu > 80 ? .bad : .ok)
                }.buttonStyle(.plain)
                Button { manager.go(.page("live")) } label: {
                    StatTile(title: "En direct", value: "\(onlineCount)", sub: "sur le site et l’appli", tone: .ok)
                }.buttonStyle(.plain)
                Button { manager.go(.page("servers")) } label: {
                    let srv = jdict(o["servers"])
                    StatTile(title: "Serveurs", value: thousands(jint(srv["count"])),
                             sub: "\(jint(srv["botCount"])) bots présents", tone: .accent)
                }.buttonStyle(.plain)
                Button { manager.go(.page("bots")) } label: {
                    StatTile(title: "Bots en ligne", value: "\(jint(b["online"]))", sub: "sur \(jint(b["total"])) bots", tone: .ok)
                }.buttonStyle(.plain)
                Button { manager.go(.page("errors")) } label: {
                    StatTile(title: "Erreurs (24 h)", value: "\(errCount)", sub: errCount == 0 ? "Aucune" : "À regarder",
                             tone: errCount == 0 ? .ok : .warn)
                }.buttonStyle(.plain)
            } else {
                Button { manager.go(.page("bots")) } label: {
                    StatTile(title: "Bots en ligne", value: "\(jint(b["online"]))", sub: "sur \(jint(b["total"])) bots", tone: .ok)
                }.buttonStyle(.plain)
                Button { manager.go(.page("bots")) } label: {
                    let exp = jint(o["expiringTotal"])
                    StatTile(title: "Expirent bientôt", value: "\(exp)", sub: exp == 0 ? "Rien dans 7 jours" : "Dans moins de 7 jours",
                             tone: exp == 0 ? .ok : .warn)
                }.buttonStyle(.plain)
                Button { manager.go(.page("servers")) } label: {
                    StatTile(title: "Serveurs", value: "\(jarr(servers?["bots"]).count)", sub: "avec tes bots", tone: .accent)
                }.buttonStyle(.plain)
                Button { manager.go(.page("bots")) } label: {
                    let off = jint(b["offline"]) + jint(b["stopped"])
                    StatTile(title: "Hors ligne", value: "\(off)", sub: off == 0 ? "Tout va bien" : "Bots à relancer",
                             tone: off == 0 ? .ok : .bad)
                }.buttonStyle(.plain)
                Button { manager.go(.page("errors")) } label: {
                    StatTile(title: "Erreurs", value: "\(errCount)", sub: errCount == 0 ? "Aucune" : "À regarder",
                             tone: errCount == 0 ? .ok : .warn)
                }.buttonStyle(.plain)
            }
        }
    }

    // MARK: À surveiller

    private func watchRows(_ o: JSON) -> [WatchRow] {
        var out: [WatchRow] = []
        var seen = Set<Int>()
        for e in jobjs(o["expiring"]) {
            let id = jint(e["id"])
            if id == 0 || seen.contains(id) { continue }
            seen.insert(id)
            let product = jstr(e["product"])
            out.append(WatchRow(id: id, product: product, avatar: jstr(e["avatar"]),
                                name: jstr(e["name"]).isEmpty ? product : jstr(e["name"]),
                                label: "Expire dans \(duree(jdbl(e["remainingMs"])))", tone: .warn))
        }
        for b in bots {
            let id = jint(b["id"])
            let st = jstr(b["state"])
            if seen.contains(id) { continue }
            if ["offline", "no_token", "suspended", "expired"].contains(st) {
                let info = stateInfo(st)
                let product = jstr(b["product"])
                out.append(WatchRow(id: id, product: product, avatar: jstr(b["avatar"]),
                                    name: jstr(b["name"]).isEmpty ? product : jstr(b["name"]),
                                    label: info.0, tone: info.1))
            }
        }
        return Array(out.prefix(8))
    }

    @ViewBuilder
    private func watchCard(_ o: JSON) -> some View {
        let rows = watchRows(o)
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "À surveiller")
            Card {
                if rows.isEmpty {
                    Text(bots.isEmpty && jint(jdict(o["bots"])["total"]) == 0 ? "Aucun bot pour l’instant." : "Rien à signaler : tous tes bots vont bien.")
                        .font(Theme.font(14, .medium))
                        .foregroundColor(Theme.text2)
                } else {
                    VStack(spacing: 10) {
                        ForEach(Array(rows.enumerated()), id: \.element.id) { idx, row in
                            if idx > 0 { RowSep() }
                            NavigationLink(value: Route.bot(row.id)) {
                                HStack(spacing: 11) {
                                    BotBadge(product: row.product, avatar: row.avatar, size: 36, dim: row.tone == .muted)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(row.name)
                                            .font(Theme.font(14.5, .semibold))
                                            .foregroundColor(Theme.text)
                                            .lineLimit(1)
                                        Text("\(row.product) · n°\(row.id)")
                                            .font(Theme.font(12, .medium))
                                            .foregroundColor(Theme.muted)
                                            .lineLimit(1)
                                    }
                                    Spacer(minLength: 4)
                                    Pill(text: row.label, tone: row.tone)
                                }
                                .padding(.vertical, 2)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    // MARK: Maintenance (owners)

    private func maintenanceCard(_ m: JSON) -> some View {
        let on = jbool(m["enabled"])
        return VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Maintenance de la boutique")
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    if on {
                        HStack(spacing: 8) {
                            Pill(text: "Activée", tone: .warn)
                            if jdbl(m["since"]) > 0 {
                                Text("depuis \(ago(jdbl(m["since"])))")
                                    .font(Theme.font(12.5, .medium))
                                    .foregroundColor(Theme.muted)
                            }
                        }
                        Text(jstr(m["message"]))
                            .font(Theme.font(14, .medium))
                            .foregroundColor(Theme.text)
                            .fixedSize(horizontal: false, vertical: true)
                        Button("Désactiver la maintenance") {
                            manager.ask("Désactiver la maintenance ?", "La boutique rouvrira tout de suite.", label: "Désactiver", danger: true) {
                                Task {
                                    await setMaintenance(false, "")
                                    await load()
                                }
                            }
                        }
                        .buttonStyle(SoftButtonStyle())
                    } else {
                        Text("La boutique est ouverte. Tu peux la fermer pour maintenance avec un message.")
                            .font(Theme.font(13.5, .medium))
                            .foregroundColor(Theme.text2)
                            .fixedSize(horizontal: false, vertical: true)
                        TextField("", text: $maintText, prompt: Text("Message montré aux clients (facultatif)").foregroundColor(Theme.muted))
                            .darkField()
                        Button("Activer la maintenance") {
                            let msg = maintText
                            manager.ask("Activer la maintenance ?", "La boutique sera fermée aux clients.", label: "Activer", danger: true) {
                                Task {
                                    await setMaintenance(true, msg)
                                    await load()
                                }
                            }
                        }
                        .buttonStyle(SoftButtonStyle())
                    }
                }
            }
        }
    }

    private func setMaintenance(_ on: Bool, _ message: String) async {
        do {
            _ = try await manager.post("/api/maintenance", ["enabled": on, "message": message])
            manager.toast(on ? "Maintenance activée." : "Maintenance désactivée.")
        } catch {
            manager.toast(errorText(error), bad: true)
        }
    }

    // MARK: Dernières actions

    private var auditCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Dernières actions")
            Card {
                let rows = Array(audit.prefix(7))
                if rows.isEmpty {
                    Text("Aucune action pour l’instant.")
                        .font(Theme.font(14, .medium))
                        .foregroundColor(Theme.text2)
                } else {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(Array(rows.enumerated()), id: \.offset) { idx, e in
                            if idx > 0 { RowSep() }
                            auditRow(e)
                        }
                    }
                }
            }
        }
    }

    private func auditRow(_ e: JSON) -> some View {
        let info = actionInfo(jstr(e["action"]))
        return HStack(alignment: .top, spacing: 10) {
            Circle().fill(info.1.color.opacity(0.85)).frame(width: 8, height: 8).padding(.top, 6)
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
        }
    }
}
