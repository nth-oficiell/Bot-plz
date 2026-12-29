import SwiftUI
import UIKit
import UniformTypeIdentifiers

private struct OpenFileData {
    var path: String
    var sha: String
    var size: Int
    var locked: Bool
    var kind: String
    var text: String
    var original: String
    var crlf: Bool
    var image: String
}

private struct FileEntry: Identifiable {
    let id: String
    let name: String
    let path: String
    let isDir: Bool
    let size: Int
    let count: Int
}

private func encPath(_ s: String) -> String {
    s.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")) ?? s
}

private func leaf(_ p: String) -> String {
    p.split(separator: "/").last.map(String.init) ?? p
}

private func parentOf(_ p: String) -> String {
    let parts = p.split(separator: "/").map(String.init)
    return parts.dropLast().joined(separator: "/")
}

private func cleanRepoPath(_ raw: String) -> String {
    var s = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\\", with: "/")
    while s.hasPrefix("/") { s.removeFirst() }
    while s.hasSuffix("/") { s.removeLast() }
    while s.contains("//") { s = s.replacingOccurrences(of: "//", with: "/") }
    return s
}

private func decodeImageData(_ s: String) -> UIImage? {
    guard s.hasPrefix("data:image/"), let comma = s.firstIndex(of: ",") else { return nil }
    guard let d = Data(base64Encoded: String(s[s.index(after: comma)...])) else { return nil }
    return UIImage(data: d)
}

// MARK: - Page Fichiers (dépôt GitHub, comme sur PC)

struct FilesPage: View {
    @EnvironmentObject var manager: Manager

    @State private var repo: JSON?
    @State private var loaded = false
    @State private var error: String?
    @State private var actionError: String?

    @State private var path = ""
    @State private var q = ""
    @State private var file: OpenFileData?
    @State private var note = ""
    @State private var busy = false

    @State private var showChanges = false
    @State private var commits: [JSON] = []
    @State private var changesLoading = false

    @State private var importing = false

    private var files: [JSON] { jobjs(repo?["files"]) }
    private var scoped: [String] { jarr(repo?["scoped"]).map(jstr) }
    private var scopedMode: Bool { !scoped.isEmpty }
    private var branch: String { jstr(repo?["branch"]) }
    private var repoUrl: String { jstr(repo?["url"]) }

    private var lockedPrefixes: [String] {
        jarr(repo?["locked"]).map { s -> String in
            var p = jstr(s).lowercased()
            if !p.hasSuffix("/") { p += "/" }
            return p
        }
    }

    var body: some View {
        PageScroll {
            if let e = error {
                ErrorBox(message: e) { Task { await loadRepo() } }
            } else if !loaded {
                LoadingCard()
            } else {
                if let e = actionError { ErrorNotice(text: e) }
                if showChanges {
                    changesView
                } else if let f = file {
                    fileView(f)
                } else {
                    browserView
                }
            }
        }
        .appToolbar("Fichiers")
        .task {
            manager.touch(view: "files")
            await loadRepo()
        }
        .sheet(item: $manager.shareFile) { f in
            ActivityView(items: [f.url]).ignoresSafeArea()
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [UTType.item], allowsMultipleSelection: true) { result in
            handleImport(result)
        }
    }

    // MARK: Dossier et fichiers

    private func isLocked(_ p: String) -> Bool {
        var s = p.lowercased()
        while s.hasSuffix("/") { s.removeLast() }
        s += "/"
        return lockedPrefixes.contains { s.hasPrefix($0) }
    }

    private var entries: [FileEntry] {
        if scopedMode && path.isEmpty {
            return scoped.enumerated().compactMap { (i, s) -> FileEntry? in
                var p = s
                while p.hasSuffix("/") { p.removeLast() }
                guard !p.isEmpty else { return nil }
                let n = files.filter { jstr($0["path"]).hasPrefix(p + "/") }.count
                return FileEntry(id: "scoped-\(i)", name: p, path: p, isDir: true, size: 0, count: n)
            }
        }
        let prefix = path.isEmpty ? "" : path + "/"
        var dirs: [String: Int] = [:]
        var list: [FileEntry] = []
        for f in files {
            let fp = jstr(f["path"])
            guard fp.hasPrefix(prefix) else { continue }
            let rest = String(fp.dropFirst(prefix.count))
            if rest.isEmpty { continue }
            if let slash = rest.firstIndex(of: "/") {
                let d = String(rest[..<slash])
                dirs[d, default: 0] += 1
            } else {
                list.append(FileEntry(id: fp, name: rest, path: fp, isDir: false, size: jint(f["size"]), count: 0))
            }
        }
        let dirItems = dirs.keys.sorted { $0.lowercased() < $1.lowercased() }.map { name in
            FileEntry(id: prefix + name, name: name, path: prefix + name, isDir: true, size: 0, count: dirs[name] ?? 0)
        }
        let fileItems = list.sorted { $0.name.lowercased() < $1.name.lowercased() }
        return dirItems + fileItems
    }

    private var searchResults: [FileEntry] {
        let needle = q.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !needle.isEmpty else { return [] }
        return files.filter { jstr($0["path"]).lowercased().contains(needle) }.prefix(80).map { f in
            let p = jstr(f["path"])
            return FileEntry(id: p, name: p, path: p, isDir: false, size: jint(f["size"]), count: 0)
        }
    }

    private var crumbsBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                Button { goFolder("") } label: {
                    Text(rootName)
                        .font(Theme.font(13.5, .semibold))
                        .foregroundColor(path.isEmpty ? Theme.text : Theme.accent)
                }
                .buttonStyle(.plain)
                ForEach(Array(crumbs.enumerated()), id: \.offset) { _, c in
                    Text("/")
                        .font(Theme.font(13.5, .medium))
                        .foregroundColor(Theme.muted)
                    Button { goFolder(c.1) } label: {
                        Text(c.0)
                            .font(Theme.font(13.5, .semibold))
                            .foregroundColor(c.1 == path ? Theme.text : Theme.accent)
                            .lineLimit(1)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 4)
        }
    }

    private var rootName: String {
        let r = leaf(repoUrl)
        return r.isEmpty ? "Dépôt" : r
    }

    private var crumbs: [(String, String)] {
        var out: [(String, String)] = []
        var acc = ""
        for seg in path.split(separator: "/").map(String.init) {
            acc = acc.isEmpty ? seg : acc + "/" + seg
            out.append((seg, acc))
        }
        return out
    }

    private var browserView: some View {
        VStack(alignment: .leading, spacing: 12) {
            Card {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundColor(Theme.muted)
                    TextField("", text: $q, prompt: Text("Rechercher un fichier…").foregroundColor(Theme.muted))
                        .font(Theme.font(15, .medium))
                        .foregroundColor(Theme.text)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    if !q.isEmpty {
                        Button { q = "" } label: {
                            Image(systemName: "xmark.circle.fill").foregroundColor(Theme.muted)
                        }
                        .accessibilityLabel("Effacer la recherche")
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
            }
            if !q.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                resultsList
            } else {
                crumbsBar
                if isLocked(path) {
                    HintCard(icon: "lock.fill", text: "Ce dossier est protégé : tu peux le regarder, mais pas le modifier depuis l’appli.")
                }
                let list = entries
                Card {
                    if list.isEmpty {
                        fieldHelp("Dossier vide.")
                    } else {
                        VStack(spacing: 2) {
                            ForEach(Array(list.enumerated()), id: \.offset) { idx, e in
                                if idx > 0 { RowSep() }
                                entryRow(e)
                            }
                        }
                    }
                }
                actionsBar
                if scopedMode {
                    HintCard(icon: "lock.shield", text: "Tu vois seulement les dossiers de bots qu’un owner t’a confiés. Les dossiers entiers, les copies et l’historique sont réservés aux owners.")
                } else {
                    fieldHelp("Branche \(branch.isEmpty ? "principale" : branch). Chaque enregistrement devient un commit GitHub ; les bots le prennent avec /sync.")
                }
            }
        }
    }

    private var resultsList: some View {
        let list = searchResults
        return Card {
            if list.isEmpty {
                fieldHelp("Aucun fichier ne correspond à « \(q.trimmingCharacters(in: .whitespacesAndNewlines)) ».")
            } else {
                VStack(spacing: 2) {
                    ForEach(Array(list.enumerated()), id: \.offset) { idx, e in
                        if idx > 0 { RowSep() }
                        entryRow(e)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func entryRow(_ e: FileEntry) -> some View {
        HStack(spacing: 8) {
            Button {
                if e.isDir {
                    goFolder(e.path)
                } else {
                    Task { await openFile(e.path) }
                }
            } label: {
                HStack(spacing: 11) {
                    Image(systemName: e.isDir ? "folder.fill" : fileIcon(e.name))
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(e.isDir ? Theme.accent : Theme.muted)
                        .frame(width: 24)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(e.name)
                            .font(Theme.font(14.5, .semibold))
                            .foregroundColor(Theme.text)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        if e.isDir {
                            Text(scopedMode && path.isEmpty ? "Dossier de bots" : "\(e.count) fichier\(e.count > 1 ? "s" : "")")
                                .font(Theme.font(12, .medium))
                                .foregroundColor(Theme.muted)
                        } else {
                            Text(sizeText(Double(e.size)))
                                .font(Theme.font(12, .medium))
                                .foregroundColor(Theme.muted)
                        }
                    }
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if !e.isDir {
                Menu {
                    if !isLocked(e.path) {
                        Button("Renommer") { askRename(e.path) }
                        Button("Copier") { askCopy(e.path) }
                        Button("Supprimer", role: .destructive) { askDelete(e.path, isDir: false) }
                    }
                    Button("Télécharger") { Task { await download(e.path) } }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(Theme.muted)
                        .frame(width: 34, height: 34)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Actions sur \(e.name)")
            }
        }
        .padding(.vertical, 5)
    }

    private var canEditHere: Bool {
        if isLocked(path) { return false }
        if scopedMode && path.isEmpty { return false }
        return true
    }

    private var folderActions: Bool {
        !path.isEmpty && !isLocked(path) && !scopedMode
    }

    private var actionsBar: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                if canEditHere {
                    Button("Nouveau fichier") { askNewFile() }
                        .buttonStyle(SoftButtonStyle())
                    Button("Envoyer des fichiers") { importing = true }
                        .buttonStyle(SoftButtonStyle())
                }
                if !scopedMode {
                    Button("Derniers changements") { Task { await openChanges() } }
                        .buttonStyle(SoftButtonStyle())
                }
            }
            if folderActions {
                HStack(spacing: 8) {
                    Button("Renommer le dossier") { askRename(path) }
                        .buttonStyle(SoftButtonStyle())
                    Button("Supprimer le dossier") { askDelete(path, isDir: true) }
                        .buttonStyle(DangerButtonStyle())
                }
            }
        }
    }

    private func fileIcon(_ name: String) -> String {
        let ext = name.lowercased().split(separator: ".").last.map(String.init) ?? ""
        if ["png", "jpg", "jpeg", "gif", "webp"].contains(ext) { return "photo" }
        if ext == "js" { return "curlybraces" }
        if ext == "json" { return "curlybraces.square" }
        if ext == "md" { return "text.alignleft" }
        return "doc.text"
    }

    // MARK: Un fichier ouvert

    @ViewBuilder
    private func fileView(_ f: OpenFileData) -> some View {
        let dirty = f.kind == "text" && !f.locked && f.text != f.original
        VStack(alignment: .leading, spacing: 12) {
            Card {
                VStack(alignment: .leading, spacing: 9) {
                    Button {
                        file = nil
                        actionError = nil
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "chevron.left").font(.system(size: 13, weight: .bold))
                            Text("Retour").font(Theme.font(14.5, .semibold))
                        }
                        .foregroundColor(Theme.text)
                    }
                    .buttonStyle(.plain)
                    Text(f.path)
                        .font(.system(size: 13, weight: .semibold, design: .monospaced))
                        .foregroundColor(Theme.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                    HStack(spacing: 7) {
                        Pill(text: sizeText(Double(f.size)), tone: .muted)
                        Pill(text: f.kind == "text" ? "Texte" : (f.kind == "image" ? "Image" : "Fichier"), tone: .accent)
                        if f.locked || isLocked(f.path) { Pill(text: "Protégé", tone: .warn) }
                    }
                    HStack(spacing: 8) {
                        if !isLocked(f.path) {
                            Button("Renommer") { askRename(f.path) }
                                .buttonStyle(SoftButtonStyle())
                            Button("Supprimer") { askDelete(f.path, isDir: false) }
                                .buttonStyle(DangerButtonStyle())
                        }
                        Button("Télécharger") { Task { await download(f.path) } }
                            .buttonStyle(SoftButtonStyle())
                    }
                    if let u = githubURL(path: f.path) {
                        Link(destination: u) {
                            Text("Ouvrir sur GitHub")
                                .font(Theme.font(13.5, .semibold))
                                .foregroundColor(Theme.accent)
                        }
                    }
                }
            }
            if f.kind == "text" {
                if f.locked || isLocked(f.path) {
                    Card {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Ce fichier est protégé : tu peux le lire, pas le modifier ici.")
                                .font(Theme.font(13, .medium))
                                .foregroundColor(Theme.warn)
                                .fixedSize(horizontal: false, vertical: true)
                            Text(f.text)
                                .font(.system(size: 12.5, design: .monospaced))
                                .foregroundColor(Theme.text2)
                                .textSelection(.enabled)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                } else {
                    Card {
                        VStack(alignment: .leading, spacing: 10) {
                            TextEditor(text: Binding(
                                get: { file?.text ?? "" },
                                set: { newValue in
                                    if var cur = file {
                                        cur.text = newValue
                                        file = cur
                                    }
                                }
                            ))
                            .font(.system(size: 12.5, design: .monospaced))
                            .foregroundColor(Theme.text)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 300)
                            .padding(8)
                            .background(Color.black.opacity(0.28), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            VStack(alignment: .leading, spacing: 5) {
                                fieldLabel("Note pour GitHub (facultatif)")
                                TextField("", text: $note, prompt: Text("Exemple : corrige le texte d’accueil").foregroundColor(Theme.muted))
                                    .darkField()
                            }
                            HStack(spacing: 8) {
                                Button(busy ? "Enregistrement…" : (dirty ? "Enregistrer sur GitHub" : "Rien à enregistrer")) {
                                    Task { await saveFile() }
                                }
                                .buttonStyle(PrimaryButtonStyle())
                                .disabled(busy || !dirty)
                                .opacity(busy || !dirty ? 0.5 : 1)
                                if dirty {
                                    Button("Annuler mes modifications") {
                                        if var cur = file { cur.text = cur.original; file = cur }
                                    }
                                    .buttonStyle(SoftButtonStyle())
                                }
                            }
                            fieldHelp("Après l’enregistrement, fais /sync pour que les bots prennent le nouveau code.")
                        }
                    }
                }
            } else if f.kind == "image" {
                Card {
                    if let img = decodeImageData(f.image) {
                        Image(uiImage: img)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: .infinity)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    } else {
                        fieldHelp("Impossible d’afficher cette image.")
                    }
                }
            } else {
                HintCard(icon: "doc.questionmark", text: "Pas d’aperçu pour ce fichier (trop lourd, ou ce n’est pas du texte). Tu peux le télécharger ou l’ouvrir sur GitHub.")
            }
        }
    }

    private func githubURL(path p: String) -> URL? {
        guard !repoUrl.isEmpty else { return nil }
        let b = branch.isEmpty ? "main" : branch
        let enc = p.split(separator: "/").map { encPath(String($0)) }.joined(separator: "/")
        return URL(string: "\(repoUrl)/blob/\(encPath(b))/\(enc)")
    }

    private func commitURL(_ sha: String) -> URL? {
        guard !repoUrl.isEmpty, !sha.isEmpty else { return nil }
        return URL(string: "\(repoUrl)/commit/\(sha)")
    }

    // MARK: Derniers changements

    private var changesView: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Button {
                    showChanges = false
                    actionError = nil
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "chevron.left").font(.system(size: 13, weight: .bold))
                        Text("Retour aux fichiers").font(Theme.font(14.5, .semibold))
                    }
                    .foregroundColor(Theme.text)
                }
                .buttonStyle(.plain)
                Spacer()
                Button("Actualiser") { Task { await openChanges() } }
                    .buttonStyle(SoftButtonStyle())
            }
            if changesLoading {
                LoadingCard()
            } else {
                Card {
                    if commits.isEmpty {
                        fieldHelp("Aucun changement enregistré pour l’instant.")
                    } else {
                        VStack(alignment: .leading, spacing: 10) {
                            ForEach(Array(commits.enumerated()), id: \.offset) { idx, c in
                                if idx > 0 { RowSep() }
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(jstr(c["title"]))
                                        .font(Theme.font(14.5, .semibold))
                                        .foregroundColor(Theme.text)
                                        .fixedSize(horizontal: false, vertical: true)
                                    fieldHelp("\(jstr(c["by"]).isEmpty ? "GitHub" : jstr(c["by"])) · \(dateTimeStr(jdbl(c["at"])))")
                                    HStack(spacing: 8) {
                                        if let u = commitURL(jstr(c["sha"])) {
                                            Link(destination: u) {
                                                Text("Voir sur GitHub")
                                                    .font(Theme.font(14, .semibold))
                                                    .foregroundColor(Theme.text)
                                                    .padding(.horizontal, 13)
                                                    .padding(.vertical, 9)
                                                    .frame(minHeight: 40)
                                                    .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 13, style: .continuous))
                                                    .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                                            }
                                        }
                                        if jbool(c["undo"]) && !scopedMode {
                                            Button("Annuler") { confirmUndo(c) }
                                                .buttonStyle(DangerButtonStyle())
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                fieldHelp("Chaque enregistrement est un commit GitHub. « Annuler » remet le dépôt comme juste avant ce changement.")
            }
        }
    }

    private func openChanges() async {
        actionError = nil
        changesLoading = true
        showChanges = true
        file = nil
        q = ""
        do {
            let r = try await manager.get("/api/files?history=1")
            commits = jobjs(r["commits"])
            changesLoading = false
        } catch {
            changesLoading = false
            showChanges = false
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func confirmUndo(_ c: JSON) {
        let sha = jstr(c["sha"])
        let title = jstr(c["title"])
        manager.ask("Annuler cet enregistrement ?", "Le dépôt GitHub revient comme juste avant « \(title) ». Un nouveau commit est créé pour l’annulation.", label: "Annuler l’enregistrement", danger: true) {
            Task { await undo(sha) }
        }
    }

    private func undo(_ sha: String) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            let r = try await manager.post("/api/files", ["undo": sha])
            let m = jstr(r["message"])
            manager.toast(m.isEmpty ? "C’est annulé." : m)
            await loadRepo()
            await openChanges()
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    // MARK: Actions sur les fichiers

    private enum AfterCommit {
        case none
        case folder
        case open(String)
    }

    private func commit(_ changes: [JSON], message: String = "", then after: AfterCommit = .none) async {
        busy = true
        actionError = nil
        defer { busy = false }
        do {
            var body: JSON = ["changes": changes]
            if !message.isEmpty { body["message"] = message }
            let r = try await manager.post("/api/files", body)
            let m = jstr(r["message"])
            manager.toast(jbool(r["unchanged"]) ? "Rien n’a changé." : (m.isEmpty ? "Enregistré sur GitHub." : m))
            file = nil
            showChanges = false
            await loadRepo()
            switch after {
            case .none, .folder:
                break
            case .open(let p):
                await openFile(p)
            }
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private var herePrefix: String { path.isEmpty ? "" : path + "/" }

    private func askNewFile() {
        manager.askText(title: "Nouveau fichier",
                        message: "Écris le chemin du fichier (par exemple bots/Gestion/notes.txt). Un fichier .json commence avec {} et un fichier texte est vide.",
                        placeholder: "chemin/fichier.txt", initial: herePrefix, confirm: "Créer") { name in
            Task { await createFile(name) }
        }
    }

    private func createFile(_ raw: String) async {
        let p = cleanRepoPath(raw)
        guard !p.isEmpty, !p.hasSuffix("/") else {
            manager.toast("Écris un chemin de fichier (pas un dossier).", bad: true)
            return
        }
        if files.contains(where: { jstr($0["path"]) == p }) {
            manager.toast("Ce fichier existe déjà : ouvre-le pour le modifier.", bad: true)
            await openFile(p)
            return
        }
        let text = p.lowercased().hasSuffix(".json") ? "{}\n" : ""
        await commit([["op": "write", "path": p, "text": text]], then: .open(p))
    }

    private func askRename(_ p: String) {
        manager.askText(title: "Renommer", message: "Nouveau chemin pour « \(p) ».", placeholder: "chemin/nouveau-nom", initial: p, confirm: "Renommer") { to in
            Task { await renamePath(p, to: to) }
        }
    }

    private func renamePath(_ p: String, to raw: String) async {
        let to = cleanRepoPath(raw)
        guard !to.isEmpty, to != p else { return }
        if files.contains(where: { jstr($0["path"]) == to }) {
            manager.toast("Ce chemin existe déjà.", bad: true)
            return
        }
        await commit([["op": "move", "path": p, "to": to]], then: .folder)
        if path == p || path.hasPrefix(p + "/") { path = parentOf(p) }
    }

    private func askCopy(_ p: String) {
        manager.askText(title: "Copier", message: "Nouveau chemin pour la copie de « \(p) ».", placeholder: "chemin/copie", initial: copyName(p), confirm: "Copier") { to in
            Task { await copyPath(p, to: to) }
        }
    }

    private func copyName(_ p: String) -> String {
        let dir = parentOf(p)
        let name = leaf(p)
        var base = name
        var ext = ""
        if let dot = name.lastIndex(of: "."), dot != name.startIndex {
            base = String(name[..<dot])
            ext = String(name[dot...])
        }
        let copy = base + "-copie" + ext
        return dir.isEmpty ? copy : dir + "/" + copy
    }

    private func copyPath(_ p: String, to raw: String) async {
        let to = cleanRepoPath(raw)
        guard !to.isEmpty, to != p else { return }
        if files.contains(where: { jstr($0["path"]) == to }) {
            manager.toast("Ce chemin existe déjà.", bad: true)
            return
        }
        await commit([["op": "copy", "path": p, "to": to]], then: .folder)
    }

    private func askDelete(_ p: String, isDir: Bool) {
        let what = isDir ? "Le dossier « \(p) » et tout ce qu’il contient seront supprimés sur GitHub." : "« \(p) » sera supprimé sur GitHub."
        manager.ask(isDir ? "Supprimer le dossier ?" : "Supprimer le fichier ?", what + " Fais /sync ensuite pour que les bots prennent le changement.", label: "Supprimer", danger: true) {
            Task { await deletePath(p) }
        }
    }

    private func deletePath(_ p: String) async {
        await commit([["op": "delete", "path": p]], then: .folder)
        if path == p || path.hasPrefix(p + "/") { path = parentOf(p) }
    }

    private func askMoveFolder() {
        askRename(path)
    }

    // MARK: Ouvrir, enregistrer, télécharger, envoyer

    private func loadRepo() async {
        do {
            let r = try await manager.get("/api/files")
            repo = r
            loaded = true
            error = nil
        } catch {
            if !loaded { self.error = errorFull(error) }
        }
    }

    private func goFolder(_ p: String) {
        path = p
        file = nil
        showChanges = false
        actionError = nil
    }

    private func openFile(_ p: String) async {
        actionError = nil
        do {
            let r = try await manager.get("/api/files?path=\(encPath(p))")
            let raw = jstr(r["text"])
            let crlf = raw.contains("\r\n")
            let normalized = raw.replacingOccurrences(of: "\r\n", with: "\n")
            file = OpenFileData(path: jstr(r["path"]).isEmpty ? p : jstr(r["path"]),
                                sha: jstr(r["sha"]), size: jint(r["size"]), locked: jbool(r["locked"]),
                                kind: jstr(r["kind"]).isEmpty ? "other" : jstr(r["kind"]),
                                text: normalized, original: normalized, crlf: crlf, image: jstr(r["image"]))
            note = ""
            q = ""
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func saveFile() async {
        guard let f = file, f.kind == "text", !f.locked, !isLocked(f.path) else { return }
        guard f.text != f.original else { return }
        let text = f.crlf ? f.text.replacingOccurrences(of: "\n", with: "\r\n") : f.text
        var ch: JSON = ["op": "write", "path": f.path, "text": text]
        if !f.sha.isEmpty { ch["sha"] = f.sha }
        let msg = note.trimmingCharacters(in: .whitespacesAndNewlines)
        await commit([ch], message: msg, then: .open(f.path))
        note = ""
    }

    private func download(_ p: String) async {
        actionError = nil
        do {
            let r = try await manager.get("/api/files?path=\(encPath(p))")
            let kind = jstr(r["kind"])
            let name = leaf(p)
            let dir = FileManager.default.temporaryDirectory
            if kind == "text" {
                let url = dir.appendingPathComponent(name)
                try jstr(r["text"]).write(to: url, atomically: true, encoding: .utf8)
                manager.shareFile = SharedFile(url: url)
            } else if kind == "image" {
                let img = jstr(r["image"])
                guard let comma = img.firstIndex(of: ","), let data = Data(base64Encoded: String(img[img.index(after: comma)...])) else {
                    throw APIError("L’image reçue du manager est illisible.")
                }
                let url = dir.appendingPathComponent(name)
                try data.write(to: url, options: .atomic)
                manager.shareFile = SharedFile(url: url)
            } else {
                manager.toast("Ce fichier est trop lourd ou n’a pas d’aperçu : télécharge-le depuis GitHub.", bad: true)
            }
        } catch {
            actionError = errorFull(error)
            manager.toast(errorText(error), bad: true)
        }
    }

    private func handleImport(_ result: Result<[URL], Error>) {
        switch result {
        case .failure(let e):
            let ns = e as NSError
            if ns.code == NSUserCancelledError { return }
            actionError = "Impossible de choisir ces fichiers.\n\n\(ns.domain) \(ns.code) : \(ns.localizedDescription)"
        case .success(let urls):
            guard !urls.isEmpty else { return }
            Task { await uploadFiles(urls) }
        }
    }

    private func uploadFiles(_ urls: [URL]) async {
        let base = scopedMode && path.isEmpty ? "" : herePrefix
        var changes: [JSON] = []
        var total = 0
        let limit = 5 * 1024 * 1024
        var failed: [String] = []
        for url in urls {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { _ = url.stopAccessingSecurityScopedResource() } }
            let name = url.lastPathComponent
            guard !name.isEmpty else { continue }
            do {
                let data = try Data(contentsOf: url)
                total += data.count
                if total > limit || data.count > limit {
                    failed.append("\(name) (plus de 5 Mo)")
                    continue
                }
                let p = base + name
                var ch: JSON = ["op": "write", "path": p, "base64": data.base64EncodedString()]
                if files.contains(where: { jstr($0["path"]) == p }) { ch["replace"] = true }
                changes.append(ch)
            } catch {
                failed.append(name)
            }
        }
        if !failed.isEmpty {
            manager.toast("Fichiers ignorés : \(failed.joined(separator: ", ")).", bad: true)
        }
        guard !changes.isEmpty else { return }
        await commit(changes, then: .folder)
    }
}
