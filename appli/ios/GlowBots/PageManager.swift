import SwiftUI

// MARK: - Page Manager (owners) : redémarrage, IA, sauvegardes et réglages de config.js

struct ManagerPage: View {
    @EnvironmentObject var manager: Manager

    @State private var about: JSON?
    @State private var loaded = false
    @State private var error: String?
    @State private var actionError: String?

    @State private var backups: JSON?
    @State private var backupsError = ""
    @State private var prefsSet = false
    @State private var prefOn = true
    @State private var prefCopy = false
    @State private var prefKeep = "14"
    @State private var openBackups = false

    @State private var restoreName: String?
    @State private var restoreBots: [JSON] = []
    @State private var restorePick = "all"

    @State private var restarted = false
    @State private var iaMessage = ""
    @State private var iaBad = false
    @State private var busy = false

    var body: some View {
        PageScroll {
            if let e = error {
                ErrorBox(message: e) { Task { await load() } }
            } else if !loaded {
                LoadingCard()
            } else {
                if let e = actionError { ErrorNotice(text: e) }
                headerCard
                if restarted {
                    HintCard(icon: "arrow.triangle.2.circlepath", text: "Le manager redémarre… L’appli attend qu’il revienne (environ une minute).")
                }
                iaCard
                backupsSection
                settingsSection
                HintCard(icon: "info.circle", text: "Le code du manager et des bots se met à jour avec /sync. Le token du manager se change seulement dans config.js, sur l’hébergeur.")
            }
        }
        .appToolbar("Manager")
        .task {
            manager.touch(view: "manager")
            await load()
        }
    }

    // MARK: Chargement

    private func load() async {
        do {
            let r = try await manager.get("/api/manager")
            about = jdict(r["about"])
            error = nil
            loaded = true
        } catch {
            if !loaded { self.error = errorFull(error) }
        }
        await loadBackups()
    }

    private func loadBackups() async {
        do {
            let b = try await manager.get("/api/manager/backups")
            if jbool(b["absent"]) {
                backups = nil
            } else {
                backups = b
                if !prefsSet {
                    applyPrefs(b)
                    prefsSet = true
                }
            }
            backupsError = ""
        } catch {
            backupsError = errorFull(error)
        }
    }

    private func applyPrefs(_ b: JSON) {
        prefOn = jbool(b["on"])
        prefCopy = jbool(b["copy"])
        let keep = jint(b["keep"])
        prefKeep = keep > 0 ? String(keep) : "14"
    }

    // MARK: En-tête

    private var headerCard: some View {
        let a = about ?? [:]
        let tag = jstr(a["tag"])
        let brand = jstr(manager.state?["brand"])
        let title = tag.isEmpty ? (brand.isEmpty ? "Manager" : brand) : tag
        let v = jstr(a["sha"])
        let node = jstr(a["node"])
        var hint = "En marche depuis \(duree(jdbl(a["uptime"])))"
        if !v.isEmpty { hint += ", version \(v)" }
        if !node.isEmpty { hint += ", Node \(node)" }
        let can = jbool(a["canRestart"])
        return Card {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    CircleAvatar(name: title, avatar: jstr(a["avatar"]), size: 54, tint: Color(hex: "#9a4bdc"))
                    VStack(alignment: .leading, spacing: 3) {
                        Text(title)
                            .font(Theme.font(20, .bold))
                            .foregroundColor(Theme.text)
                            .lineLimit(2)
                        fieldHelp(hint)
                    }
                }
                Button(restarted ? "Redémarrage…" : "Redémarrer le manager") { restartManager() }
                    .buttonStyle(SoftButtonStyle())
                    .disabled(busy || restarted || !can)
                    .opacity(!can || restarted ? 0.5 : 1)
                if !can {
                    fieldHelp("Pour redémarrer le manager, fais-le depuis l’hébergeur.")
                }
            }
        }
    }

    private func restartManager() {
        manager.ask("Redémarrer le manager ?", "L’appli et le site ne répondent plus pendant une minute environ. Les bots continuent de tourner.", label: "Redémarrer") {
            Task {
                busy = true
                actionError = nil
                do {
                    let r = try await manager.post("/api/manager/restart", ["confirm": true])
                    let m = jstr(r["message"])
                    manager.toast(m.isEmpty ? "Le manager redémarre." : m)
                    restarted = true
                    waitBack()
                } catch {
                    actionError = errorFull(error)
                    manager.toast(errorText(error), bad: true)
                }
                busy = false
            }
        }
    }

    /// Après un redémarrage ou une restauration : attend que le manager réponde de nouveau.
    private func waitBack() {
        Task {
            for _ in 0..<9 {
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                if Task.isCancelled { return }
                if (try? await manager.send("GET", "/api/state", auth: true, timeout: 6)) != nil {
                    restarted = false
                    manager.toast("Le manager est revenu.")
                    await load()
                    return
                }
            }
            restarted = false
            manager.toast("Le manager ne répond toujours pas. Regarde sur l’hébergeur.", bad: true)
        }
    }

    // MARK: IA

    @ViewBuilder
    private var iaCard: some View {
        let a = about ?? [:]
        if a["ia"] != nil && !(a["ia"] is NSNull) {
            let ready = jbool(a["ia"])
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        Image(systemName: "sparkles")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundColor(Theme.accent2)
                        Text("IA")
                            .font(Theme.font(15, .bold))
                            .foregroundColor(Theme.text)
                        Spacer()
                        Pill(text: ready ? "Prête" : "Éteinte", tone: ready ? .ok : .muted)
                    }
                    fieldHelp("L’IA aide +setupall à reconnaître les salons d’un serveur. Elle ne reçoit que les noms et descriptions des salons et les noms des rôles.")
                    if ready {
                        Button(busy ? "Vérification…" : "Vérifier l’IA") {
                            Task { await testIA() }
                        }
                        .buttonStyle(SoftButtonStyle())
                        .disabled(busy)
                    } else {
                        fieldHelp("Aucune IA n’est réglée ou elle est éteinte : règle-la dans la section IA plus bas, puis redémarre le manager si besoin.")
                    }
                    if !iaMessage.isEmpty {
                        if iaBad {
                            ErrorNotice(text: iaMessage)
                        } else {
                            Text(iaMessage)
                                .font(Theme.font(13.5, .semibold))
                                .foregroundColor(Theme.ok)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
    }

    private func testIA() async {
        busy = true
        iaMessage = ""
        iaBad = false
        defer { busy = false }
        do {
            let r = try await manager.post("/api/manager/ia", [:])
            let m = jstr(r["message"])
            iaMessage = m.isEmpty ? "L’IA répond." : m
            iaBad = false
            manager.toast(iaMessage)
        } catch {
            iaMessage = errorFull(error)
            iaBad = true
            manager.toast(errorText(error), bad: true)
        }
    }

    // MARK: Sauvegardes

    private var prefsDirty: Bool {
        guard let b = backups else { return false }
        return jbool(b["on"]) != prefOn || jbool(b["copy"]) != prefCopy || String(jint(b["keep"])) != prefKeep
    }

    private var keepOptions: [(String, String)] {
        var vals = ["3", "7", "14", "30", "60"]
        if !prefKeep.isEmpty && !vals.contains(prefKeep) { vals.append(prefKeep) }
        return vals.map { ($0, $0) }
    }

    @ViewBuilder
    private var backupsSection: some View {
        if let b = backups {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: "Sauvegardes")
                Card {
                    VStack(alignment: .leading, spacing: 11) {
                        fieldHelp("Le manager sauvegarde tout seul la base, config.js et les données des bots dans data/sauvegardes (une fois par jour).")
                        Toggle(isOn: $prefOn) {
                            Text("Sauvegarde automatique chaque jour")
                                .font(Theme.font(14.5, .semibold))
                                .foregroundColor(Theme.text)
                        }
                        .tint(Theme.accent)
                        Toggle(isOn: $prefCopy) {
                            Text("Envoyer aussi la sauvegarde en message privé sur Discord")
                                .font(Theme.font(14.5, .semibold))
                                .foregroundColor(Theme.text)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .tint(Theme.accent)
                        VStack(alignment: .leading, spacing: 5) {
                            fieldLabel("Sauvegardes gardées")
                            ChoiceMenu(options: keepOptions, current: prefKeep, emptyLabel: "Choisir…", disabled: busy) { prefKeep = $0 }
                        }
                        HStack(spacing: 8) {
                            Button("Enregistrer les réglages") {
                                Task { await savePrefs() }
                            }
                            .buttonStyle(PrimaryButtonStyle())
                            .disabled(busy || !prefsDirty)
                            .opacity(busy || !prefsDirty ? 0.5 : 1)
                            Button(busy ? "Un instant…" : "Sauvegarder maintenant") {
                                Task { await backupAct(["action": "make"]) }
                            }
                            .buttonStyle(SoftButtonStyle())
                            .disabled(busy)
                        }
                        RowSep()
                        let list = jobjs(b["list"])
                        if let first = list.first {
                            fieldHelp("Dernière sauvegarde : \(dateTimeStr(jdbl(first["at"])))")
                        } else {
                            fieldHelp("Aucune sauvegarde pour l’instant.")
                        }
                        if jint(b["left"]) > 0 {
                            fieldHelp("\(jint(b["left"])) sauvegarde\(jint(b["left"]) > 1 ? "s" : "") à envoyer dès que possible.")
                        }
                        if !list.isEmpty {
                            Button(openBackups ? "Masquer les sauvegardes" : "Voir les sauvegardes (\(list.count))") {
                                openBackups.toggle()
                            }
                            .buttonStyle(SoftButtonStyle())
                        }
                        if openBackups {
                            VStack(alignment: .leading, spacing: 10) {
                                ForEach(Array(list.enumerated()), id: \.offset) { idx, item in
                                    if idx > 0 { RowSep() }
                                    backupRow(item, canRestore: jbool(b["canRestore"]))
                                }
                            }
                        }
                        if !jbool(b["canRestore"]) && !list.isEmpty {
                            fieldHelp("La restauration n’est possible que si le manager peut redémarrer seul (pas sur cet hébergement).")
                        }
                    }
                }
                if let name = restoreName { restoreCard(name) }
            }
        } else if !backupsError.isEmpty {
            ErrorNotice(text: backupsError)
        }
    }

    @ViewBuilder
    private func backupRow(_ item: JSON, canRestore: Bool) -> some View {
        let name = jstr(item["name"])
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(dateTimeStr(jdbl(item["at"])))
                    .font(Theme.font(14, .semibold))
                    .foregroundColor(Theme.text)
                Text("· \(sizeText(jdbl(item["size"])))")
                    .font(Theme.font(12.5, .medium))
                    .foregroundColor(Theme.muted)
            }
            if jbool(item["before"]) {
                fieldHelp("Faite juste avant une restauration.")
            }
            HStack(spacing: 8) {
                if canRestore {
                    Button("Restaurer") {
                        Task { await startRestore(name) }
                    }
                    .buttonStyle(SoftButtonStyle())
                    .disabled(busy)
                }
                Button("Envoyer en MP") {
                    Task { await backupAct(["action": "send", "name": name]) }
                }
                .buttonStyle(SoftButtonStyle())
                .disabled(busy)
                Button("Supprimer") {
                    manager.ask("Supprimer cette sauvegarde ?", "« \(name) » sera effacée de data/sauvegardes. C’est irréversible.", label: "Supprimer", danger: true) {
                        Task { await backupAct(["action": "delete", "name": name, "confirm": true]) }
                    }
                }
                .buttonStyle(DangerButtonStyle())
                .disabled(busy)
            }
        }
    }

    @ViewBuilder
    private func restoreCard(_ name: String) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Restaurer « \(name) »")
                    .font(Theme.font(15, .bold))
                    .foregroundColor(Theme.text)
                    .fixedSize(horizontal: false, vertical: true)
                fieldHelp("Que veux-tu remettre en place ?")
                pickRow(value: "all", label: "Tout : le manager et tous les bots")
                ForEach(Array(restoreBots.enumerated()), id: \.offset) { _, b in
                    let id = String(jint(b["id"]))
                    let n = jstr(b["name"])
                    pickRow(value: id, label: "\(n.isEmpty ? jstr(b["product"]) : n) (n°\(id))")
                }
                HStack(spacing: 8) {
                    Button("Restaurer") { confirmRestore() }
                        .buttonStyle(DangerButtonStyle())
                        .disabled(busy)
                    Button("Annuler") {
                        restoreName = nil
                        restoreBots = []
                    }
                    .buttonStyle(SoftButtonStyle())
                }
            }
        }
    }

    private func pickRow(value: String, label: String) -> some View {
        Button {
            restorePick = value
        } label: {
            HStack(spacing: 10) {
                Image(systemName: restorePick == value ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 18, weight: .medium))
                    .foregroundColor(restorePick == value ? Theme.accent : Theme.muted)
                Text(label)
                    .font(Theme.font(14, .semibold))
                    .foregroundColor(Theme.text)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 11)
            .padding(.vertical, 9)
            .background(Color.white.opacity(restorePick == value ? 0.10 : 0.05), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(restorePick == value ? Theme.accent.opacity(0.6) : Theme.stroke, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func backupAct(_ body: JSON, restore: Bool = false) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let r = try await manager.post("/api/manager/backups", body)
            if let b = r["backups"] as? JSON {
                backups = b
                applyPrefs(b)
                prefsSet = true
            }
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "C’est fait." : m)
            if restore {
                restarted = true
                waitBack()
            }
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func savePrefs() async {
        guard let keep = Int(prefKeep) else { return }
        await backupAct(["action": "settings", "on": prefOn, "copy": prefCopy, "keep": keep])
    }

    private func startRestore(_ name: String) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let enc = name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? name
            let r = try await manager.get("/api/manager/backups?name=\(enc)")
            restoreBots = jobjs(r["bots"])
            restorePick = "all"
            restoreName = name
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func confirmRestore() {
        guard let name = restoreName else { return }
        let pick = restorePick
        let what: String
        if pick == "all" {
            what = "Tout : le manager et tous les bots"
        } else {
            let b = restoreBots.first(where: { String(jint($0["id"])) == pick })
            if let b = b {
                what = "\(jstr(b["name"]).isEmpty ? jstr(b["product"]) : jstr(b["name"])) (n°\(jint(b["id"])))"
            } else {
                what = "le bot n°\(pick)"
            }
        }
        manager.ask("Remettre cette sauvegarde ?", "« \(name) » va remettre \(what). L’état actuel est d’abord sauvegardé, puis le manager redémarre (environ une minute).", label: "Restaurer", danger: true) {
            Task {
                var body: JSON = ["action": "restore", "name": name, "confirm": true]
                if let bid = Int(pick) { body["bot"] = bid }
                await backupAct(body, restore: true)
                restoreName = nil
                restoreBots = []
            }
        }
    }

    // MARK: Réglages du manager

    private var settingsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Réglages du manager")
            fieldHelp("Ce sont les réglages de config.js : boutique, codes promo, FAQ, salons, tickets, émojis, site, IA et technique. Ce qui s’applique tout de suite l’est ; sinon, redémarre le manager.")
            SettingsView(source: .manager)
        }
    }
}
