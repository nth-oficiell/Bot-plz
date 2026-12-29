import SwiftUI

// MARK: - Ventes

struct SalesPage: View {
    @EnvironmentObject var manager: Manager
    @State private var data: JSON?
    @State private var error: String?

    var body: some View {
        PageScroll { content }
            .appToolbar("Ventes")
            .task {
                manager.touch(view: "sales")
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 30_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let d = data {
            let today = jdict(d["today"])
            let month = jdict(d["month"])
            let lastMonth = jdict(d["lastMonth"])
            let waiting = jdict(d["waiting"])
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                StatTile(title: "Total encaissé", value: euros(jdbl(d["total"])),
                         sub: "\(thousands(jint(d["orders"]))) commande\(jint(d["orders"]) > 1 ? "s" : "") · \(thousands(jint(d["clients"]))) client\(jint(d["clients"]) > 1 ? "s" : "")", tone: .ok)
                StatTile(title: "Aujourd’hui", value: euros(jdbl(today["total"])),
                         sub: "\(thousands(jint(today["orders"]))) commande\(jint(today["orders"]) > 1 ? "s" : "")", tone: .accent)
                StatTile(title: "Ce mois", value: euros(jdbl(month["total"])),
                         sub: "le mois dernier : \(euros(jdbl(lastMonth["total"])))", tone: .accent)
                StatTile(title: "En attente", value: "\(thousands(jint(waiting["count"])))",
                         sub: euros(jdbl(waiting["total"])), tone: jint(waiting["count"]) > 0 ? .warn : .ok)
            }
            daysCard(d)
            productsCard(d)
            recentCard(d)
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        } else {
            LoadingCard()
        }
    }

    @ViewBuilder
    private func daysCard(_ d: JSON) -> some View {
        let last7 = Array(jobjs(d["days"]).suffix(7))
        let maxTotal = max(1.0, last7.map { jdbl($0["total"]) }.max() ?? 0)
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "7 derniers jours")
            Card {
                VStack(spacing: 9) {
                    ForEach(Array(last7.enumerated()), id: \.offset) { _, day in
                        let total = jdbl(day["total"])
                        HStack(spacing: 10) {
                            Text(dayLabel(jstr(day["date"])))
                                .font(Theme.font(12.5, .semibold))
                                .foregroundColor(Theme.text2)
                                .frame(width: 46, alignment: .leading)
                            GeometryReader { geo in
                                ZStack(alignment: .leading) {
                                    Capsule().fill(Color.white.opacity(0.07))
                                    Capsule()
                                        .fill(LinearGradient(colors: [Theme.accent, Theme.accent2], startPoint: .leading, endPoint: .trailing))
                                        .frame(width: total > 0 ? max(5, geo.size.width * CGFloat(total / maxTotal)) : 0)
                                }
                            }
                            .frame(height: 8)
                            Text(total > 0 ? euros(total) : "—")
                                .font(Theme.font(12.5, .semibold))
                                .foregroundColor(total > 0 ? Theme.text : Theme.muted)
                                .frame(width: 78, alignment: .trailing)
                                .lineLimit(1)
                                .minimumScaleFactor(0.7)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func productsCard(_ d: JSON) -> some View {
        let products = Array(jobjs(d["products"]).prefix(6))
        if !products.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Meilleurs produits")
                Card {
                    VStack(spacing: 10) {
                        ForEach(Array(products.enumerated()), id: \.offset) { idx, p in
                            if idx > 0 { RowSep() }
                            HStack(spacing: 10) {
                                BotBadge(product: jstr(p["product"]), size: 32)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(jstr(p["product"])).font(Theme.font(14.5, .semibold)).foregroundColor(Theme.text).lineLimit(1)
                                    Text("\(thousands(jint(p["sold"]))) vendu\(jint(p["sold"]) > 1 ? "s" : "") · \(thousands(jint(p["renewed"]))) renouvellement\(jint(p["renewed"]) > 1 ? "s" : "")")
                                        .font(Theme.font(12, .medium)).foregroundColor(Theme.muted).lineLimit(1)
                                }
                                Spacer(minLength: 4)
                                Text(euros(jdbl(p["total"]))).font(Theme.font(14, .bold)).foregroundColor(Theme.text)
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func recentCard(_ d: JSON) -> some View {
        let recent = Array(jobjs(d["recent"]).prefix(12))
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Dernières ventes")
            if recent.isEmpty {
                HintCard(icon: "eurosign.circle", text: "Aucune vente pour l’instant.")
            } else {
                Card {
                    VStack(spacing: 10) {
                        ForEach(Array(recent.enumerated()), id: \.offset) { idx, o in
                            if idx > 0 { RowSep() }
                            saleRow(o)
                        }
                    }
                }
            }
        }
    }

    private func saleRow(_ o: JSON) -> some View {
        let u = jdict(o["user"])
        let items = jobjs(o["items"])
        let summary = items.map { i -> String in
            let label = jstr(i["label"])
            let qty = jint(i["qty"])
            return "\(jstr(i["product"]))\(label.isEmpty ? "" : " \(label)")\(qty > 1 ? " ×\(qty)" : "")"
        }.joined(separator: ", ")
        var subParts: [String] = []
        if !jstr(o["method"]).isEmpty { subParts.append(jstr(o["method"])) }
        subParts.append(dateTimeStr(jdbl(o["at"])))
        if !jstr(o["coupon"]).isEmpty { subParts.append("code \(jstr(o["coupon"]))") }
        return HStack(alignment: .top, spacing: 10) {
            CircleAvatar(name: jstr(u["name"]), avatar: jstr(u["avatar"]), size: 34)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(jstr(u["name"])).font(Theme.font(14, .semibold)).foregroundColor(Theme.text).lineLimit(1)
                    if jbool(o["renew"]) { Pill(text: "Renouvellement", tone: .accent) }
                }
                if !summary.isEmpty {
                    Text(summary).font(Theme.font(12.5, .medium)).foregroundColor(Theme.text2).fixedSize(horizontal: false, vertical: true)
                }
                Text(subParts.joined(separator: " · "))
                    .font(Theme.font(12, .medium)).foregroundColor(Theme.muted).lineLimit(2)
            }
            Spacer(minLength: 4)
            Text(euros(jdbl(o["total"]))).font(Theme.font(14.5, .bold)).foregroundColor(Theme.text)
        }
    }

    private func load() async {
        do {
            data = try await manager.get("/api/sales")
            error = nil
        } catch {
            if data == nil { self.error = errorFull(error) }
        }
    }
}

// MARK: - Blacklist

struct BlacklistPage: View {
    @EnvironmentObject var manager: Manager
    @State private var data: JSON?
    @State private var error: String?
    @State private var userId = ""
    @State private var reason = ""
    @State private var busy = false

    private var cleanId: String { userId.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var idIsValid: Bool {
        let t = cleanId
        return t.count >= 15 && t.count <= 21 && t.allSatisfy { $0.isNumber }
    }

    var body: some View {
        PageScroll { content }
            .appToolbar("Blacklist")
            .task {
                manager.touch(view: "blacklist")
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(nanoseconds: 25_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        addCard
        if let d = data {
            let items = jobjs(d["items"])
            let lists = jobjs(d["botLists"])
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Blacklist globale (\(items.count))")
                if items.isEmpty {
                    HintCard(icon: "nosign", text: "Personne n’est blacklisté pour l’instant.")
                } else {
                    Card {
                        VStack(spacing: 11) {
                            ForEach(Array(items.enumerated()), id: \.offset) { idx, e in
                                if idx > 0 { RowSep() }
                                globalRow(e)
                            }
                        }
                    }
                }
            }
            ForEach(Array(lists.enumerated()), id: \.offset) { _, list in
                VStack(alignment: .leading, spacing: 8) {
                    SectionTitle(text: "\(jstr(list["name"])) (\(jobjs(list["items"]).count))")
                    Card {
                        VStack(spacing: 11) {
                            ForEach(Array(jobjs(list["items"]).enumerated()), id: \.offset) { idx, e in
                                if idx > 0 { RowSep() }
                                botListRow(e)
                            }
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await load() } }
        }
    }

    private var addCard: some View {
        Card {
            VStack(alignment: .leading, spacing: 10) {
                fieldLabel("Blacklister un utilisateur")
                TextField("", text: $userId, prompt: Text("ID Discord (15 à 21 chiffres)").foregroundColor(Theme.muted))
                    .darkField()
                    .keyboardType(.numberPad)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                TextField("", text: $reason, prompt: Text("Raison (facultatif)").foregroundColor(Theme.muted))
                    .darkField()
                if !cleanId.isEmpty && !idIsValid {
                    Text("L’ID Discord doit faire 15 à 21 chiffres.")
                        .font(Theme.font(12.5, .medium))
                        .foregroundColor(Theme.warn)
                }
                Button(busy ? "Un instant…" : "Blacklister") {
                    let id = cleanId
                    let why = reason.trimmingCharacters(in: .whitespacesAndNewlines)
                    manager.ask("Blacklister \(id) ?", "L’utilisateur sera banni de tous les serveurs accessibles par tes bots.", label: "Blacklister", danger: true) {
                        Task { await add(id, why) }
                    }
                }
                .buttonStyle(DangerButtonStyle())
                .disabled(busy || !idIsValid)
                .opacity(idIsValid ? 1 : 0.5)
            }
        }
    }

    private func globalRow(_ e: JSON) -> some View {
        let id = jstr(e["id"])
        let name = jstr(e["username"])
        var subParts: [String] = []
        if !jstr(e["reason"]).isEmpty { subParts.append(jstr(e["reason"])) }
        if jdbl(e["at"]) > 0 { subParts.append(ago(jdbl(e["at"]))) }
        return HStack(alignment: .top, spacing: 10) {
            CircleAvatar(name: name.isEmpty ? id : name, size: 34, tint: Theme.danger)
            VStack(alignment: .leading, spacing: 2) {
                Text(name.isEmpty ? id : name).font(Theme.font(14, .semibold)).foregroundColor(Theme.text).lineLimit(1)
                Text(id).font(.system(size: 12, weight: .medium, design: .monospaced)).foregroundColor(Theme.muted)
                if !subParts.isEmpty {
                    Text(subParts.joined(separator: " · "))
                        .font(Theme.font(12.5, .medium))
                        .foregroundColor(Theme.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 4)
            Button("Retirer") {
                manager.ask("Retirer \(name.isEmpty ? id : name) de la blacklist ?", "L’utilisateur sera débanni des serveurs accessibles par tes bots.", label: "Retirer") {
                    Task { await remove(id) }
                }
            }
            .buttonStyle(SoftButtonStyle())
        }
    }

    private func botListRow(_ e: JSON) -> some View {
        let id = jstr(e["id"])
        let name = jstr(e["username"])
        return HStack(alignment: .top, spacing: 10) {
            CircleAvatar(name: name.isEmpty ? id : name, size: 30, tint: Theme.muted)
            VStack(alignment: .leading, spacing: 2) {
                Text(name.isEmpty ? id : name).font(Theme.font(13.5, .semibold)).foregroundColor(Theme.text).lineLimit(1)
                Text(id).font(.system(size: 11.5, weight: .medium, design: .monospaced)).foregroundColor(Theme.muted)
                if !jstr(e["reason"]).isEmpty {
                    Text(jstr(e["reason"])).font(Theme.font(12.5, .medium)).foregroundColor(Theme.text2).fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func load() async {
        do {
            data = try await manager.get("/api/blacklist")
            error = nil
        } catch {
            if data == nil { self.error = errorFull(error) }
        }
    }

    private func add(_ id: String, _ why: String) async {
        busy = true
        do {
            let r = try await manager.post("/api/blacklist", ["userId": id, "reason": why])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Utilisateur blacklisté." : m)
            userId = ""
            reason = ""
            await load()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }

    private func remove(_ id: String) async {
        do {
            let r = try await manager.post("/api/blacklist/remove", ["userId": id])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Retiré de la blacklist." : m)
            await load()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
    }
}

// MARK: - Tickets

struct TicketsPage: View {
    @EnvironmentObject var manager: Manager
    @State private var tickets: [JSON] = []
    @State private var loaded = false
    @State private var error: String?
    @State private var openId: String?
    @State private var ticket: JSON?
    @State private var messages: [JSON] = []
    @State private var replyText = ""
    @State private var busy = false

    var body: some View {
        PageScroll { content }
            .appToolbar("Tickets")
            .task {
                manager.touch(view: "tickets")
                while !Task.isCancelled {
                    if let cid = openId {
                        await loadDetail(cid, silent: true)
                    } else {
                        await loadList()
                    }
                    try? await Task.sleep(nanoseconds: 8_000_000_000)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let cid = openId {
            detail(cid)
        } else if loaded {
            if tickets.isEmpty {
                HintCard(icon: "ticket", text: "Aucun ticket ouvert pour l’instant.")
            } else {
                Card {
                    VStack(spacing: 11) {
                        ForEach(Array(tickets.enumerated()), id: \.offset) { idx, t in
                            if idx > 0 { RowSep() }
                            Button {
                                openId = jstr(t["channelId"])
                                ticket = t
                                messages = []
                                Task { await loadDetail(jstr(t["channelId"]), silent: false) }
                            } label: {
                                HStack(alignment: .top, spacing: 10) {
                                    CircleAvatar(name: jstr(t["user"]), size: 34, tint: Theme.accent)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("Ticket #\(jstr(t["id"]))\(jstr(t["title"]).isEmpty ? "" : " · \(jstr(t["title"]))")")
                                            .font(Theme.font(14.5, .semibold))
                                            .foregroundColor(Theme.text)
                                            .lineLimit(1)
                                        Text("\(jstr(t["type"])) · \(jstr(t["user"])) · \(ago(jdbl(t["createdAt"])))")
                                            .font(Theme.font(12.5, .medium))
                                            .foregroundColor(Theme.muted)
                                            .lineLimit(1)
                                        if let c = t["claimedBy"], !(c is NSNull), !jstr(c).isEmpty {
                                            Pill(text: "Pris par \(jstr(c))", tone: .warn)
                                        }
                                    }
                                    Spacer(minLength: 4)
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundColor(Theme.muted)
                                        .padding(.top, 6)
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        } else if let e = error {
            ErrorBox(message: e) { Task { await loadList() } }
        } else {
            LoadingCard()
        }
    }

    @ViewBuilder
    private func detail(_ cid: String) -> some View {
        Button("← Tous les tickets") {
            openId = nil
            ticket = nil
            messages = []
            replyText = ""
        }
        .buttonStyle(SoftButtonStyle())
        if let t = ticket {
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        Text("Ticket #\(jstr(t["id"]))").font(Theme.font(18, .bold)).foregroundColor(Theme.text)
                        Pill(text: jstr(t["type"]), tone: .accent)
                        Spacer(minLength: 0)
                    }
                    if !jstr(t["title"]).isEmpty {
                        Text(jstr(t["title"])).font(Theme.font(14, .semibold)).foregroundColor(Theme.text2).fixedSize(horizontal: false, vertical: true)
                    }
                    Text("Ouvert par \(jstr(t["user"])) · \(ago(jdbl(t["createdAt"])))")
                        .font(Theme.font(12.5, .medium))
                        .foregroundColor(Theme.muted)
                    if let c = t["claimedBy"], !(c is NSNull), !jstr(c).isEmpty {
                        Pill(text: "Pris par \(jstr(c))", tone: .warn)
                    }
                    Button("Fermer le ticket") {
                        manager.ask("Fermer le ticket #\(jstr(t["id"])) ?", "Le salon du ticket sera supprimé.", label: "Fermer", danger: true) {
                            Task { await close(cid) }
                        }
                    }
                    .buttonStyle(DangerButtonStyle())
                    .disabled(busy)
                }
            }
        }
        SectionTitle(text: "Messages")
        if messages.isEmpty {
            HintCard(icon: "bubble.left.and.bubble.right", text: "Aucun message pour l’instant.")
        } else {
            VStack(alignment: .leading, spacing: 9) {
                ForEach(Array(messages.enumerated()), id: \.offset) { _, m in
                    let isBot = jbool(m["bot"])
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(jstr(m["author"])).font(Theme.font(13, .bold)).foregroundColor(Theme.text)
                            if isBot { Pill(text: "Bot", tone: .accent) }
                            Spacer(minLength: 4)
                            Text(ago(jdbl(m["at"]))).font(Theme.font(11.5, .medium)).foregroundColor(Theme.muted)
                        }
                        Text(jstr(m["text"]))
                            .font(Theme.font(13.5, .medium))
                            .foregroundColor(Theme.text2)
                            .fixedSize(horizontal: false, vertical: true)
                            .textSelection(.enabled)
                    }
                    .padding(11)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(isBot ? Theme.accent.opacity(0.10) : Color.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
                }
            }
        }
        Card {
            VStack(alignment: .leading, spacing: 9) {
                TextField("", text: $replyText, prompt: Text("Répondre au ticket…").foregroundColor(Theme.muted), axis: .vertical)
                    .lineLimit(2...5)
                    .darkField()
                Button(busy ? "Un instant…" : "Envoyer la réponse") {
                    Task { await reply(cid) }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(busy || replyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .opacity(replyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.5 : 1)
            }
        }
    }

    private func loadList() async {
        do {
            let r = try await manager.get("/api/tickets")
            tickets = jobjs(r["tickets"])
            loaded = true
            error = nil
        } catch {
            if !loaded { self.error = errorFull(error) }
        }
    }

    private func loadDetail(_ cid: String, silent: Bool) async {
        do {
            let r = try await manager.get("/api/tickets?id=\(cid)")
            guard openId == cid else { return }
            if r["ticket"] is [String: Any] { ticket = jdict(r["ticket"]) }
            messages = jobjs(r["messages"])
        } catch {
            if !silent { manager.toast(errorText(error), bad: true) }
        }
    }

    private func reply(_ cid: String) async {
        let text = replyText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        busy = true
        do {
            let r = try await manager.post("/api/tickets/reply", ["id": cid, "text": text])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Réponse envoyée." : m)
            replyText = ""
            await loadDetail(cid, silent: true)
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }

    private func close(_ cid: String) async {
        busy = true
        do {
            let r = try await manager.post("/api/tickets/close", ["id": cid])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Ticket fermé." : m)
            openId = nil
            ticket = nil
            messages = []
            replyText = ""
            await loadList()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }
}

// MARK: - Mon compte

struct AccountPage: View {
    @EnvironmentObject var manager: Manager
    @State private var busy = false

    var body: some View {
        PageScroll {
            if let m = manager.me {
                Card {
                    VStack(alignment: .leading, spacing: 11) {
                        HStack(spacing: 12) {
                            CircleAvatar(name: jstr(m["globalName"]).isEmpty ? jstr(m["username"]) : jstr(m["globalName"]),
                                         avatar: jstr(m["avatar"]), size: 58)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(manager.userName).font(Theme.font(19, .bold)).foregroundColor(Theme.text).lineLimit(1)
                                Text(manager.userTag).font(Theme.font(13.5, .medium)).foregroundColor(Theme.text2)
                                Text("ID \(jstr(m["id"]))").font(.system(size: 12, weight: .medium, design: .monospaced)).foregroundColor(Theme.muted)
                            }
                            Spacer(minLength: 0)
                        }
                        HStack(spacing: 7) {
                            Pill(text: manager.roleLabel, tone: manager.isOwner ? .warn : .accent)
                            if manager.isClientMode { Pill(text: "Mode client", tone: .muted) }
                            if let ms = manager.pingMs { Pill(text: "\(ms) ms", tone: .ok) }
                        }
                        if !manager.teamRights.isEmpty {
                            Text("Droits d’équipe : \(manager.teamRights.joined(separator: ", "))")
                                .font(Theme.font(12.5, .medium))
                                .foregroundColor(Theme.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        KeyValue(key: "Manager", value: manager.panelDisplay)
                        KeyValue(key: "Appli", value: "Glow Bots \(AppInfo.version) · iOS")
                        if let s = manager.state {
                            KeyValue(key: "Connexion Discord", value: jbool(s["configured"]) ? "Prête" : "Non configurée", tone: jbool(s["configured"]) ? .ok : .warn)
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 8) {
                    SectionTitle(text: "Session")
                    Card {
                        VStack(alignment: .leading, spacing: 10) {
                            Button(busy ? "Un instant…" : "Déconnecter tous mes appareils") {
                                manager.ask("Déconnecter tous tes appareils ?", "Le site, l’appli PC et cette appli seront déconnectés partout.", label: "Tout déconnecter", danger: true) {
                                    Task {
                                        busy = true
                                        await manager.logoutAll()
                                        busy = false
                                    }
                                }
                            }
                            .buttonStyle(DangerButtonStyle())
                            .disabled(busy)
                            Button("Se déconnecter") {
                                manager.ask("Se déconnecter ?", "Tu devras te reconnecter avec Discord.", label: "Se déconnecter") {
                                    Task {
                                        busy = true
                                        await manager.logout()
                                        busy = false
                                    }
                                }
                            }
                            .buttonStyle(SoftButtonStyle())
                            .disabled(busy)
                            Text("La connexion dure 30 jours : l’appli se reconnecte toute seule tant que tu ne te déconnectes pas.")
                                .font(Theme.font(12.5, .regular))
                                .foregroundColor(Theme.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            } else {
                LoadingCard()
            }
        }
        .appToolbar("Mon compte")
        .task { manager.touch(view: "account") }
    }
}

// MARK: - Réglages de l'appli

struct AppSettingsPage: View {
    @EnvironmentObject var manager: Manager
    @State private var address = ""
    @State private var addressError = ""
    @State private var savingAddress = false
    @State private var started = false

    var body: some View {
        PageScroll {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Adresse du manager")
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Glow Bots est déjà réglé sur ton manager. Change cette adresse seulement s’il a déménagé : ça te déconnecte.")
                            .font(Theme.font(13, .medium))
                            .foregroundColor(Theme.text2)
                            .fixedSize(horizontal: false, vertical: true)
                        TextField("", text: $address, prompt: Text("1.2.3.4:3000").foregroundColor(Theme.muted))
                            .darkField()
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                        if !addressError.isEmpty {
                            Text(addressError)
                                .font(Theme.font(13, .medium))
                                .foregroundColor(Theme.danger)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Button(savingAddress ? "Vérification…" : "Enregistrer l’adresse") {
                            Task {
                                savingAddress = true
                                addressError = await manager.changePanel(address) ?? ""
                                savingAddress = false
                            }
                        }
                        .buttonStyle(SoftButtonStyle())
                        .disabled(savingAddress)
                    }
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Diagnostic")
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Un doute sur la connexion au manager ? Teste-la : le rapport donne l’adresse appelée, le code et la réponse. Copie-le pour me l’envoyer.")
                            .font(Theme.font(13, .medium))
                            .foregroundColor(Theme.text2)
                            .fixedSize(horizontal: false, vertical: true)
                        DiagPanel()
                    }
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Mise à jour")
                Card {
                    VStack(alignment: .leading, spacing: 11) {
                        KeyValue(key: "Version installée", value: "Glow Bots \(AppInfo.version) · iOS")
                        if let u = manager.updateOffer {
                            Text("La version \(u.version) est disponible sur ton manager.")
                                .font(Theme.font(14.5, .semibold))
                                .foregroundColor(Theme.text)
                                .fixedSize(horizontal: false, vertical: true)
                            Text("L’appli télécharge le nouveau fichier GlowBots.ipa depuis le manager et vérifie qu’il est intact (empreinte SHA-256). iOS ne laisse pas une appli s’installer toute seule : enregistre le fichier ou ouvre-le avec l’outil qui signe l’appli avec ton certificat, puis installe la nouvelle version.")
                                .font(Theme.font(13, .regular))
                                .foregroundColor(Theme.muted)
                                .fixedSize(horizontal: false, vertical: true)
                            Button(manager.downloading ? (manager.downloadingText.isEmpty ? "Téléchargement…" : manager.downloadingText) : "Télécharger la version \(u.version)") {
                                Task { await manager.downloadUpdate() }
                            }
                            .buttonStyle(PrimaryButtonStyle())
                            .frame(maxWidth: .infinity)
                            .disabled(manager.downloading)
                            .opacity(manager.downloading ? 0.6 : 1)
                        } else {
                            Text("L’appli vérifie toute seule au lancement s’il y a une version plus récente sur ton manager.")
                                .font(Theme.font(13, .regular))
                                .foregroundColor(Theme.muted)
                                .fixedSize(horizontal: false, vertical: true)
                            Button("Chercher une mise à jour") {
                                Task { await manager.checkUpdate(silent: false) }
                            }
                            .buttonStyle(SoftButtonStyle())
                        }
                    }
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "À propos")
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Glow Bots pour iPhone est une appli à part : elle parle directement à l’API du manager, sans site ni fenêtre web. Elle reprend l’accueil, les bots (démarrage, arrêt, réglages, configuration avec photo de profil et bannière, performances, erreurs), les serveurs, les messages (modèles et envois programmés), les erreurs, l’historique, les performances, les ventes, le manager et ses sauvegardes, la blacklist, les tickets, les fichiers GitHub, l’équipe, l’en direct (owners), ton compte et les mises à jour.")
                            .font(Theme.font(13, .regular))
                            .foregroundColor(Theme.text2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .appToolbar("Réglages de l'appli")
        .onAppear {
            manager.touch(view: "app")
            if !started {
                started = true
                address = PanelAddress.display(manager.panel)
            }
        }
        .sheet(item: $manager.shareFile) { f in
            ActivityView(items: [f.url])
                .ignoresSafeArea()
        }
    }
}
