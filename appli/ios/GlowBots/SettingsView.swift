import SwiftUI

// MARK: - Valeurs des formulaires (comme l'appli PC : seuls les champs changés partent)

/// La valeur du manager, prête à être modifiée dans un formulaire.
func editableValue(_ f: JSON, _ v: Any?) -> Any {
    switch jstr(f["type"]) {
    case "lines":
        return jarr(v).map { jstr($0) }.joined(separator: "\n")
    case "number":
        if v == nil || v is NSNull { return "" }
        return jstr(v)
    case "bool":
        return jbool(v)
    case "roles", "channels", "choices":
        return jarr(v).map { jstr($0) }
    case "list":
        return jobjs(v).map { it -> JSON in
            var o = it
            for sub in jobjs(f["fields"]) {
                let k = jstr(sub["key"])
                o[k] = editableValue(sub, o[k] ?? sub["value"])
            }
            return o
        }
    default:
        if v == nil || v is NSNull { return "" }
        return jstr(v)
    }
}

/// La valeur dans la forme que le manager attend pour enregistrer.
func shapeValue(_ f: JSON, _ v: Any?) -> Any {
    switch jstr(f["type"]) {
    case "bool":
        return jbool(v)
    case "roles", "channels", "choices":
        return jarr(v).map { jstr($0).trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    case "number":
        if let n = v as? NSNumber { return n }
        let s = jstr(v).trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: ".")
        if s.isEmpty { return NSNull() }
        if let d = Double(s), d.isFinite {
            if d == d.rounded() && abs(d) < 9e15 { return Int(d) }
            return d
        }
        return jstr(v)
    case "channel", "role":
        let t = jstr(v).trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? NSNull() : t
    case "color":
        return jstr(v).trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    case "image":
        let t = jstr(v)
        return t.hasPrefix("data:image/") ? t : ""
    case "lines":
        var lines: [String] = []
        if let s = v as? String {
            lines = s.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        } else {
            lines = jarr(v).map { jstr($0).trimmingCharacters(in: .whitespacesAndNewlines) }
        }
        return lines.filter { !$0.isEmpty }
    case "list":
        return jobjs(v).map { it -> JSON in
            var o: JSON = [:]
            if let id = it["_id"], !(id is NSNull) { o["_id"] = id }
            for sub in jobjs(f["fields"]) {
                let k = jstr(sub["key"])
                o[k] = shapeValue(sub, it[k] ?? sub["value"])
            }
            return o
        }
    default:
        return jstr(v)
    }
}

func channelOptions(_ cfg: JSON, source: String) -> [(String, String)] {
    let from = source.isEmpty ? "text" : source
    let list = jobjs(jdict(cfg["channels"])[from])
    return list.map { c in
        let t = jint(c["type"])
        let prefix = (t == 2 || t == 13) ? "Vocal : " : (t == 4 ? "Catégorie : " : "#")
        return (jstr(c["id"]), prefix + jstr(c["name"]))
    }
}

func roleOptions(_ cfg: JSON, usableOnly: Bool, keep: String) -> [(String, String)] {
    jobjs(cfg["roles"])
        .filter { !usableOnly || jbool($0["usable"]) || jstr($0["id"]) == keep }
        .map { (jstr($0["id"]), "@" + jstr($0["name"])) }
}

// MARK: - La page de réglages (générée à partir de ce que le manager envoie)

/// D'où viennent les réglages : un bot (configuration ou serveur) ou le manager lui-même.
enum SettingsSource: Equatable {
    case bot(Int, String?)
    case manager
}

struct SettingsView: View {
    let source: SettingsSource
    @EnvironmentObject var manager: Manager
    @State private var cfg: JSON?
    @State private var error: String?
    @State private var sectionId = ""
    @State private var values: [String: Any] = [:]
    @State private var busy = false

    private var botId: Int {
        if case .bot(let id, _) = source { return id }
        return 0
    }
    private var guildId: String? {
        if case .bot(_, let gid) = source { return gid }
        return nil
    }
    private var isManager: Bool { source == .manager }
    private var taskKey: String {
        switch source {
        case .bot(let id, let gid): return "bot-\(id)-\(gid ?? "")"
        case .manager: return "manager"
        }
    }

    var body: some View {
        Group {
            if let cfg = cfg {
                content(cfg)
            } else if let e = error {
                ErrorBox(message: e) { Task { await load() } }
            } else {
                LoadingCard()
            }
        }
        .task(id: taskKey) { await load() }
    }

    private func path(_ suffix: String) -> String {
        if let gid = guildId { return "/api/bots/\(botId)/guilds/\(gid)/\(suffix)" }
        return "/api/bots/\(botId)/\(suffix)"
    }

    private func load() async {
        do {
            let v = try await manager.get(isManager ? "/api/manager" : path("settings"))
            apply(v)
            error = nil
        } catch {
            self.error = errorFull(error)
        }
    }

    private func apply(_ v: JSON) {
        let sections = jobjs(v["sections"])
        if !sections.contains(where: { jstr($0["id"]) == sectionId }) {
            sectionId = jstr(sections.first?["id"])
        }
        cfg = v
        var out: [String: Any] = [:]
        for sec in sections {
            for f in jobjs(sec["fields"]) {
                out[jstr(f["key"])] = editableValue(f, f["value"])
            }
        }
        values = out
    }

    @ViewBuilder
    private func content(_ cfg: JSON) -> some View {
        let sections = jobjs(cfg["sections"])
        let sec = sections.first(where: { jstr($0["id"]) == sectionId }) ?? sections.first
        VStack(alignment: .leading, spacing: 14) {
            if sections.count > 1, let cur = sec {
                sectionMenu(sections, current: jstr(cur["id"]))
            }
            if let sec = sec {
                Card {
                    VStack(alignment: .leading, spacing: 13) {
                        if !jstr(sec["desc"]).isEmpty {
                            Text(jstr(sec["desc"]))
                                .font(Theme.font(13, .medium))
                                .foregroundColor(Theme.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        let fields = jobjs(sec["fields"])
                        ForEach(Array(fields.enumerated()), id: \.offset) { idx, f in
                            let row = jstr(f["row"])
                            if !row.isEmpty && (idx == 0 || jstr(fields[idx - 1]["row"]) != row) {
                                Text(row)
                                    .font(Theme.font(14, .bold))
                                    .foregroundColor(Theme.text)
                                    .padding(.top, 5)
                            }
                            FieldEditor(field: f, cfg: cfg, value: fieldBinding(f))
                        }
                        ForEach(Array(jobjs(sec["actions"]).enumerated()), id: \.offset) { _, a in
                            actionButton(a)
                        }
                        if sec["items"] is [Any] {
                            itemsList(sec)
                        }
                    }
                }
                saveBar(sec)
            } else if sections.isEmpty {
                HintCard(icon: "slider.horizontal.3", text: isManager ? "Rien à régler ici." : "Ce bot n’a rien à régler ici.")
            }
        }
    }

    private func sectionMenu(_ sections: [JSON], current: String) -> some View {
        let cur = sections.first(where: { jstr($0["id"]) == current })
        let group = jstr(cur?["group"])
        let title = jstr(cur?["title"])
        let label = cur == nil ? "Choisir…" : (group.isEmpty ? title : "\(group) : \(title)")
        return Menu {
            ForEach(Array(sections.enumerated()), id: \.offset) { _, s in
                Button {
                    sectionId = jstr(s["id"])
                } label: {
                    let g = jstr(s["group"])
                    let t = jstr(s["title"])
                    Text(g.isEmpty ? t : "\(g) : \(t)")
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

    private func fieldBinding(_ f: JSON) -> Binding<Any> {
        let key = jstr(f["key"])
        return Binding(
            get: { values[key] ?? editableValue(f, f["value"]) },
            set: { values[key] = $0 }
        )
    }

    @ViewBuilder
    private func actionButton(_ a: JSON) -> some View {
        let label = jstr(a["label"])
        let hint = jstr(a["hint"])
        VStack(alignment: .leading, spacing: 5) {
            if jbool(a["primary"]) {
                Button(label) { runAction(a) }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(busy)
            } else {
                Button(label) { runAction(a) }
                    .buttonStyle(SoftButtonStyle())
                    .disabled(busy)
            }
            fieldHelp(hint)
        }
    }

    @ViewBuilder
    private func itemsList(_ sec: JSON) -> some View {
        let items = jobjs(sec["items"])
        if items.isEmpty {
            fieldHelp(jstr(sec["empty"]).isEmpty ? "Rien pour l’instant." : jstr(sec["empty"]))
        } else {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(Array(items.enumerated()), id: \.offset) { idx, it in
                    if idx > 0 { RowSep() }
                    VStack(alignment: .leading, spacing: 5) {
                        Text(jstr(it["title"]))
                            .font(Theme.font(14, .semibold))
                            .foregroundColor(Theme.text)
                            .fixedSize(horizontal: false, vertical: true)
                        if !jstr(it["sub"]).isEmpty { fieldHelp(jstr(it["sub"])) }
                        if !jstr(it["url"]).isEmpty, let u = URL(string: jstr(it["url"])) {
                            Link(destination: u) {
                                Text(jstr(it["url"]))
                                    .font(Theme.font(12.5, .medium))
                                    .foregroundColor(Theme.accent)
                                    .lineLimit(1)
                            }
                        }
                        HStack(spacing: 8) {
                            ForEach(Array(jobjs(it["actions"]).enumerated()), id: \.offset) { _, a in
                                Button(jstr(a["label"])) { runAction(a) }
                                    .buttonStyle(SoftButtonStyle())
                                    .disabled(busy)
                            }
                        }
                    }
                }
            }
        }
    }

    private func runAction(_ a: JSON) {
        let id = jstr(a["id"])
        let label = jstr(a["label"])
        let question = jstr(a["confirm"])
        let go: () -> Void = {
            Task { await performAction(id, label: label) }
        }
        if question.isEmpty {
            go()
        } else {
            manager.ask("\(label) ?", question, label: label, danger: true) { go() }
        }
    }

    private func performAction(_ id: String, label: String) async {
        guard case .bot(let bid, let gid?) = source else { return }
        busy = true
        do {
            let r = try await manager.post("/api/bots/\(bid)/guilds/\(gid)/action", ["action": id])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "C’est fait." : (m == "Aucun changement." ? "Rien à changer, c’est déjà comme ça." : m), bad: jint(r["failed"]) > 0)
            await load()
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }

    @ViewBuilder
    private func saveBar(_ sec: JSON) -> some View {
        let changed = changedValues(sec)
        Button {
            Task { await save(sec) }
        } label: {
            Text(busy ? "Un instant…" : (changed.isEmpty ? "Rien à enregistrer" : "Enregistrer"))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(PrimaryButtonStyle())
        .disabled(busy || changed.isEmpty)
        .opacity(changed.isEmpty || busy ? 0.5 : 1)
    }

    private func changedValues(_ sec: JSON) -> JSON {
        var out: JSON = [:]
        for f in jobjs(sec["fields"]) {
            let key = jstr(f["key"])
            let cur = values[key] ?? editableValue(f, f["value"])
            let a = shapeValue(f, cur)
            let b = shapeValue(f, f["value"])
            if !jsonEqual(a, b) { out[key] = a }
        }
        return out
    }

    private func save(_ sec: JSON) async {
        let changed = changedValues(sec)
        guard !changed.isEmpty else { return }
        busy = true
        do {
            let r = try await manager.post(isManager ? "/api/manager" : path("settings"), ["values": changed])
            if let s = r["settings"] as? JSON {
                apply(s)
            } else {
                await load()
            }
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "Réglages enregistrés." : m)
        } catch {
            manager.toast(errorText(error), bad: true)
        }
        busy = false
    }
}

// MARK: - Un champ

struct FieldEditor: View {
    let field: JSON
    let cfg: JSON
    @Binding var value: Any

    private var type: String { jstr(field["type"]) }
    private var label: String { jstr(field["label"]) }
    private var readOnly: Bool { jbool(field["readOnly"]) }
    private var help: String {
        if readOnly {
            let l = jstr(field["lockHint"])
            return l.isEmpty ? "Réservé aux owners." : l
        }
        return jstr(field["hint"])
    }

    var body: some View {
        switch type {
        case "bool":
            Toggle(isOn: Binding(get: { jbool(value) }, set: { value = $0 })) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(label)
                        .font(Theme.font(14.5, .semibold))
                        .foregroundColor(Theme.text)
                        .fixedSize(horizontal: false, vertical: true)
                    fieldHelp(help)
                }
            }
            .tint(Theme.accent)
            .disabled(readOnly)
        case "image":
            ImageField(field: field, value: $value)
        case "select", "channel", "role":
            VStack(alignment: .leading, spacing: 6) {
                fieldLabel(label)
                ChoiceMenu(options: choiceOptions(), current: jstr(value),
                           emptyLabel: jbool(field["required"]) ? "Choisir…" : "Aucun",
                           disabled: readOnly) { value = $0 }
                fieldHelp(help)
            }
        case "roles", "channels", "choices":
            MultiChoice(label: label, options: multiOptions(), readOnly: readOnly, help: help,
                        selected: Binding(get: { jarr(value).map { jstr($0) } }, set: { value = $0 }))
        case "list":
            ListEditor(field: field, cfg: cfg, readOnly: readOnly,
                       items: Binding(get: { jobjs(value) }, set: { value = $0.map { $0 as Any } }))
        default:
            VStack(alignment: .leading, spacing: 6) {
                fieldLabel(label)
                textInput
                fieldHelp(type == "lines" && help.isEmpty ? "Un par ligne." : help)
            }
        }
    }

    private var textBinding: Binding<String> {
        Binding(get: { jstr(value) }, set: { value = $0 })
    }

    private func textPrompt(_ s: String) -> Text {
        Text(s).foregroundColor(Theme.muted)
    }

    @ViewBuilder
    private var textInput: some View {
        let off = readOnly
        switch type {
        case "textarea":
            TextField("", text: textBinding, prompt: textPrompt(jstr(field["placeholder"])), axis: .vertical)
                .lineLimit(3...8)
                .darkField(disabled: off)
                .disabled(off)
        case "lines":
            TextField("", text: textBinding,
                      prompt: textPrompt(jstr(field["placeholder"]).isEmpty ? "Un par ligne" : jstr(field["placeholder"])),
                      axis: .vertical)
                .lineLimit(3...8)
                .darkField(disabled: off)
                .disabled(off)
        case "secret":
            SecureField("", text: textBinding,
                        prompt: textPrompt(jbool(field["isSet"]) ? "•••••••• (déjà rempli)" : "Non rempli"))
                .darkField(disabled: off)
                .disabled(off)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
        case "number":
            TextField("", text: textBinding, prompt: textPrompt(""))
                .keyboardType(.decimalPad)
                .darkField(disabled: off)
                .disabled(off)
        case "color":
            HStack(spacing: 10) {
                Circle()
                    .fill(Color(hex: jstr(value)))
                    .frame(width: 30, height: 30)
                    .overlay(Circle().strokeBorder(Theme.stroke, lineWidth: 1))
                TextField("", text: textBinding,
                          prompt: textPrompt(jstr(field["placeholder"]).isEmpty ? "#8b7cff" : jstr(field["placeholder"])))
                    .darkField(disabled: off)
                    .disabled(off)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }
        default:
            TextField("", text: textBinding, prompt: textPrompt(jstr(field["placeholder"])))
                .darkField(disabled: off)
                .disabled(off)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
        }
    }

    private func choiceOptions() -> [(String, String)] {
        var out: [(String, String)] = []
        if type == "select" {
            out = jobjs(field["options"]).map { (jstr($0["value"]), jstr($0["label"])) }
            return out
        }
        if !jbool(field["required"]) { out.append(("", "Aucun")) }
        if type == "channel" {
            out.append(contentsOf: channelOptions(cfg, source: jstr(field["source"])))
        } else if type == "role" {
            out.append(contentsOf: roleOptions(cfg, usableOnly: jbool(field["give"]), keep: jstr(value)))
        }
        return out
    }

    private func multiOptions() -> [(String, String)] {
        if type == "roles" { return roleOptions(cfg, usableOnly: false, keep: "") }
        if type == "channels" { return channelOptions(cfg, source: jstr(field["source"])) }
        return jobjs(field["options"]).map { (jstr($0["value"]), jstr($0["label"])) }
    }
}

struct ChoiceMenu: View {
    let options: [(String, String)]
    let current: String
    let emptyLabel: String
    let disabled: Bool
    let pick: (String) -> Void

    private func labelFor(_ v: String) -> String {
        if let hit = options.first(where: { $0.0 == v }) { return hit.1.isEmpty ? emptyLabel : hit.1 }
        return v.isEmpty ? emptyLabel : v
    }

    var body: some View {
        Menu {
            ForEach(Array(options.enumerated()), id: \.offset) { _, opt in
                Button(opt.1.isEmpty ? emptyLabel : opt.1) { pick(opt.0) }
            }
        } label: {
            HStack {
                Text(labelFor(current))
                    .font(Theme.font(15, .medium))
                    .foregroundColor(current.isEmpty ? Theme.muted : Theme.text)
                    .lineLimit(1)
                Spacer()
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(Theme.muted)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 11)
            .background(Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
        }
        .disabled(disabled)
        .opacity(disabled ? 0.55 : 1)
        .tint(Theme.text)
    }
}

struct MultiChoice: View {
    let label: String
    let options: [(String, String)]
    let readOnly: Bool
    let help: String
    @Binding var selected: [String]

    private func labelFor(_ id: String) -> String {
        options.first(where: { $0.0 == id })?.1 ?? id
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            fieldLabel(label)
            if selected.isEmpty && readOnly {
                Text("Aucun")
                    .font(Theme.font(13, .medium))
                    .foregroundColor(Theme.muted)
            }
            if !selected.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(selected, id: \.self) { id in
                        HStack(spacing: 8) {
                            Text(labelFor(id))
                                .font(Theme.font(13.5, .medium))
                                .foregroundColor(Theme.text)
                                .lineLimit(1)
                            Spacer(minLength: 4)
                            if !readOnly {
                                Button {
                                    selected.removeAll { $0 == id }
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .font(.system(size: 18))
                                        .foregroundColor(Theme.muted)
                                }
                                .accessibilityLabel("Retirer")
                            }
                        }
                        .padding(.horizontal, 11)
                        .padding(.vertical, 8)
                        .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            }
            if !readOnly {
                let rest = options.filter { !selected.contains($0.0) }
                if !rest.isEmpty {
                    ChoiceMenu(options: rest, current: "", emptyLabel: "Ajouter…", disabled: false) { id in
                        if !selected.contains(id) { selected.append(id) }
                    }
                }
            }
            fieldHelp(help)
        }
    }
}

struct ListEditor: View {
    let field: JSON
    let cfg: JSON
    let readOnly: Bool
    @Binding var items: [JSON]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            fieldLabel(jstr(field["label"]))
            ForEach(Array(items.enumerated()), id: \.offset) { idx, _ in
                VStack(alignment: .leading, spacing: 11) {
                    ForEach(Array(jobjs(field["fields"]).enumerated()), id: \.offset) { _, sub in
                        FieldEditor(field: sub, cfg: cfg, value: subBinding(idx: idx, sub: sub))
                    }
                    if !readOnly {
                        Button("Retirer") {
                            if idx < items.count { items.remove(at: idx) }
                        }
                        .buttonStyle(DangerButtonStyle())
                    }
                }
                .padding(12)
                .background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.white.opacity(0.08), lineWidth: 1))
            }
            if !readOnly {
                Button(jstr(field["addLabel"]).isEmpty ? "Ajouter" : jstr(field["addLabel"])) {
                    let maxItems = jint(field["maxItems"])
                    if maxItems > 0 && items.count >= maxItems { return }
                    var item: JSON = [:]
                    for sub in jobjs(field["fields"]) {
                        item[jstr(sub["key"])] = editableValue(sub, sub["value"])
                    }
                    items.append(item)
                }
                .buttonStyle(SoftButtonStyle())
            }
        }
    }

    private func subBinding(idx: Int, sub: JSON) -> Binding<Any> {
        let key = jstr(sub["key"])
        return Binding(
            get: {
                guard idx < items.count else { return editableValue(sub, sub["value"]) }
                return items[idx][key] ?? editableValue(sub, sub["value"])
            },
            set: { nv in
                if idx < items.count { items[idx][key] = nv }
            }
        )
    }
}
