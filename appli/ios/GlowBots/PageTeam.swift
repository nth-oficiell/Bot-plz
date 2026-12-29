import SwiftUI

// MARK: - Page Équipe (owners) : les membres qui aident, avec certains droits seulement

struct TeamPage: View {
    @EnvironmentObject var manager: Manager

    @State private var rights: JSON = [:]
    @State private var folders: [String] = []
    @State private var members: [JSON] = []
    @State private var loaded = false
    @State private var error: String?
    @State private var actionError: String?

    @State private var userId = ""
    @State private var picked: [String] = []
    @State private var pickedFolders: [String] = []
    @State private var editingName = ""
    @State private var busy = false

    private let rightOrder = ["bots", "errors", "tickets", "blacklist", "sales", "files"]
    private let rightNames: [String: String] = [
        "bots": "Bots",
        "errors": "Erreurs",
        "tickets": "Tickets",
        "blacklist": "Blacklist",
        "sales": "Ventes",
        "files": "Fichiers",
    ]

    var body: some View {
        PageScroll {
            if let e = error {
                ErrorBox(message: e) { Task { await load() } }
            } else if !loaded {
                LoadingCard()
            } else {
                if let e = actionError { ErrorNotice(text: e) }
                membersCard
                formCard
                HintCard(icon: "person.2.badge.gearshape", text: "Les membres de l’équipe voient seulement les pages des droits que tu leur donnes. Le droit Fichiers ne donne accès qu’aux dossiers de bots choisis. Pour retirer quelqu’un, utilise « Retirer » sur sa ligne.")
            }
        }
        .appToolbar("Équipe")
        .task {
            manager.touch(view: "account")
            await load()
        }
    }

    private var orderedRights: [String] {
        var keys = rightOrder.filter { rights[$0] != nil }
        for k in rights.keys.sorted() where !keys.contains(k) { keys.append(k) }
        return keys
    }

    private func shortRight(_ key: String) -> String {
        rightNames[key] ?? key
    }

    private func rightsText(_ m: JSON) -> String {
        let rs = jarr(m["rights"]).map(jstr)
        let fs = jarr(m["folders"]).map(jstr)
        let labels = rs.map { shortRight($0) }
        var text = labels.isEmpty ? "Aucun droit" : labels.joined(separator: ", ")
        if rs.contains("files") && !fs.isEmpty {
            text += " (dossiers : \(fs.joined(separator: ", ")))"
        }
        return text
    }

    // MARK: Membres

    private var membersCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Membres de l’équipe (\(members.count))")
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    if members.isEmpty {
                        fieldHelp("Aucun membre pour l’instant. Ajoute quelqu’un avec son identifiant Discord, plus bas.")
                    }
                    ForEach(Array(members.enumerated()), id: \.offset) { idx, m in
                        if idx > 0 { RowSep() }
                        let id = jstr(m["id"])
                        let name = jstr(m["name"]).isEmpty ? id : jstr(m["name"])
                        VStack(alignment: .leading, spacing: 7) {
                            HStack(spacing: 10) {
                                CircleAvatar(name: name, size: 36, tint: Theme.accent2)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(name)
                                        .font(Theme.font(14.5, .semibold))
                                        .foregroundColor(Theme.text)
                                        .lineLimit(1)
                                    Text("n°\(id)")
                                        .font(Theme.font(12, .medium))
                                        .foregroundColor(Theme.muted)
                                }
                                Spacer(minLength: 4)
                            }
                            fieldHelp(rightsText(m))
                            HStack(spacing: 8) {
                                Button("Modifier") { edit(m) }
                                    .buttonStyle(SoftButtonStyle())
                                Button("Retirer") { confirmRemove(m) }
                                    .buttonStyle(DangerButtonStyle())
                            }
                            if !jstr(m["by"]).isEmpty {
                                fieldHelp("Ajouté par \(jstr(m["by"]))\(jdbl(m["at"]) > 0 ? " · \(dateStr(jdbl(m["at"])))" : "").")
                            }
                        }
                    }
                }
            }
        }
    }

    private func edit(_ m: JSON) {
        actionError = nil
        userId = jstr(m["id"])
        picked = jarr(m["rights"]).map(jstr).filter { rights[$0] != nil }
        pickedFolders = jarr(m["folders"]).map(jstr)
        editingName = jstr(m["name"]).isEmpty ? jstr(m["id"]) : jstr(m["name"])
        manager.toast("Tu modifies \(editingName) : change ses droits puis enregistre.")
    }

    private func confirmRemove(_ m: JSON) {
        let id = jstr(m["id"])
        let name = jstr(m["name"]).isEmpty ? id : jstr(m["name"])
        manager.ask("Retirer \(name) ?", "Cette personne n’aura plus accès aux pages de l’équipe.", label: "Retirer", danger: true) {
            Task { await remove(id) }
        }
    }

    private func remove(_ id: String) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let r = try await manager.post("/api/team", ["userId": id, "rights": [String]()])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Membre retiré de l’équipe." : m)
            if userId == id { clearForm() }
            await load()
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    // MARK: Formulaire

    private var formCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Ajouter ou modifier un membre")
            Card {
                VStack(alignment: .leading, spacing: 12) {
                    if !editingName.isEmpty {
                        HStack(spacing: 8) {
                            fieldHelp("Tu modifies \(editingName).")
                            Spacer(minLength: 4)
                            Button("Nouveau membre") { clearForm() }
                                .buttonStyle(SoftButtonStyle())
                        }
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        fieldLabel("Identifiant Discord")
                        TextField("", text: $userId, prompt: Text("Exemple : 123456789012345678").foregroundColor(Theme.muted))
                            .darkField()
                            .keyboardType(.numberPad)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        fieldHelp("Clic droit sur la personne dans Discord → Copier l’identifiant (17 à 20 chiffres).")
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        fieldLabel("Droits")
                        ForEach(Array(orderedRights.enumerated()), id: \.offset) { _, key in
                            rightRow(key)
                        }
                    }
                    if picked.contains("files") {
                        if folders.isEmpty {
                            fieldHelp("Aucun dossier de bots trouvé pour le droit Fichiers.")
                        } else {
                            MultiChoice(label: "Dossiers de bots autorisés",
                                        options: folders.map { ($0, $0) },
                                        readOnly: false,
                                        help: "Le droit Fichiers ne donne accès qu’à ces dossiers de bots.",
                                        selected: $pickedFolders)
                        }
                    }
                    Button(busy ? "Un instant…" : "Enregistrer dans l’équipe") {
                        Task { await save() }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .frame(maxWidth: .infinity)
                    .disabled(busy)
                    .opacity(busy ? 0.5 : 1)
                    if picked.isEmpty {
                        fieldHelp("Choisis au moins un droit. Pour retirer un membre, utilise « Retirer » sur sa ligne.")
                    }
                }
            }
        }
    }

    private func rightRow(_ key: String) -> some View {
        let on = picked.contains(key)
        return Button {
            toggleRight(key)
        } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: on ? "checkmark.square.fill" : "square")
                    .font(.system(size: 19, weight: .medium))
                    .foregroundColor(on ? Theme.accent : Theme.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(shortRight(key))
                        .font(Theme.font(14.5, .semibold))
                        .foregroundColor(Theme.text)
                    fieldHelp(jstr(rights[key]))
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func toggleRight(_ key: String) {
        if let i = picked.firstIndex(of: key) {
            picked.remove(at: i)
            if key == "files" { pickedFolders = [] }
        } else {
            picked.append(key)
        }
        actionError = nil
    }

    private func clearForm() {
        userId = ""
        picked = []
        pickedFolders = []
        editingName = ""
        actionError = nil
    }

    private func save() async {
        let id = userId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard id.range(of: "^\\d{17,20}$", options: .regularExpression) != nil else {
            manager.toast("Identifiant Discord invalide (17 à 20 chiffres).", bad: true)
            return
        }
        guard !picked.isEmpty else {
            manager.toast("Choisis au moins un droit.", bad: true)
            return
        }
        if picked.contains("files") && pickedFolders.isEmpty {
            manager.toast("Choisis au moins un dossier de bots pour le droit Fichiers.", bad: true)
            return
        }
        let ordered = orderedRights.filter { picked.contains($0) } + picked.filter { !orderedRights.contains($0) }
        var body: JSON = ["userId": id, "rights": ordered]
        if picked.contains("files") { body["folders"] = pickedFolders }
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let r = try await manager.post("/api/team", body)
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Équipe mise à jour." : m)
            clearForm()
            await load()
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func load() async {
        do {
            let r = try await manager.get("/api/team")
            rights = jdict(r["rights"])
            folders = jarr(r["folders"]).map(jstr)
            members = jobjs(r["members"])
            loaded = true
            error = nil
        } catch {
            if !loaded { self.error = errorFull(error) }
        }
    }
}
