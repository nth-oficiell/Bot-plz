import Foundation
import SwiftUI
import CryptoKit
import SafariServices
import UIKit

struct APIError: LocalizedError {
    let message: String
    var detail: String = ""
    var errorDescription: String? { message }
    init(_ message: String, detail: String = "") { self.message = message; self.detail = detail }
}

struct ConfirmRequest: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    let label: String
    let danger: Bool
    let run: () -> Void
}

struct PromptRequest: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    let placeholder: String
    var initial: String = ""
    let secure: Bool
    let confirmLabel: String
    let run: (String) -> Void
}

struct SharedFile: Identifiable {
    let id = UUID()
    let url: URL
}

struct UpdateOffer: Equatable {
    let version: String
    let sha256: String
    /// Lien d'installation directe (itms-services) présent quand l'IPA est déjà signé.
    let install: String?
}

struct ToastInfo: Identifiable, Equatable {
    let id = UUID()
    let text: String
    let bad: Bool
}

enum Gate: Equatable {
    case loading
    case login
    case lost(message: String, detail: String)
    case ready
}

/// Résultat du test de connexion au manager (bouton « Tester la connexion »).
struct DiagResult: Identifiable {
    let id = UUID()
    let ok: Bool
    let text: String
}

/// Toute la vie de l'appli : l'adresse du manager, la connexion Discord, l'API et les mises à jour.
@MainActor
final class Manager: ObservableObject {
    static let shared = Manager()

    @Published var gate: Gate = .loading
    @Published var state: JSON?
    @Published var me: JSON?
    @Published var path: [Route] = []
    @Published var confirm: ConfirmRequest?
    @Published var prompt: PromptRequest?
    @Published var shareFile: SharedFile?
    @Published var toastMessage: ToastInfo?
    @Published var updateOffer: UpdateOffer?
    @Published var updateFile: URL?
    @Published var updateNote = ""
    @Published var downloading = false
    @Published var downloadingText = ""
    @Published var pingMs: Int?
    @Published var loginBusy = false
    @Published var loginError = ""
    @Published var loginDetail = ""
    @Published var diag: DiagResult?
    @Published var diagBusy = false

    private(set) var panel: String
    private(set) var token: String
    private let session: URLSession
    private let pageId = randomBase64URL(9)
    private var started = false
    private var autoTried = false
    private var loginFlow: AppLogin?
    private var loginSeq = 0
    private var ticker: Task<Void, Never>?
    private var updateTicker: Task<Void, Never>?
    private var currentView = "overview"
    private var currentBot: Int?
    private var currentTab: String?
    private var checkingUpdate = false

    private init() {
        // L'adresse du manager est fixe : elle ne se change pas dans l'appli.
        panel = PanelAddress.parDefaut
        token = Keychain.read("token") ?? ""
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 20
        cfg.timeoutIntervalForResource = 150
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        cfg.urlCache = nil
        cfg.httpShouldSetCookies = false
        cfg.httpCookieStorage = nil
        cfg.waitsForConnectivity = false
        session = URLSession(configuration: cfg)
    }

    // MARK: Infos sur la session

    var brandName: String {
        let b = jstr(state?["brand"])
        return b.isEmpty ? "Glow Bots" : b
    }
    var panelDisplay: String { PanelAddress.display(panel) }
    var canLogin: Bool {
        guard let s = state else { return false }
        return jbool(s["configured"]) && jint(s["app"]) > 0
    }
    var isOwner: Bool { jbool(me?["isOwner"]) }
    var isRealOwner: Bool { jbool(me?["realOwner"]) }
    var isClientMode: Bool { jbool(me?["clientMode"]) }
    var teamRights: [String] { jarr(me?["team"]).map(jstr) }
    func can(_ right: String) -> Bool { isOwner || teamRights.contains(right) }
    var userName: String {
        let n = jstr(me?["globalName"])
        if !n.isEmpty { return n }
        let u = jstr(me?["username"])
        return u.isEmpty ? "Moi" : u
    }
    var userTag: String {
        let u = jstr(me?["username"])
        return u.isEmpty ? "" : "@\(u)"
    }
    var userAvatar: String { jstr(me?["avatar"]) }
    var roleLabel: String {
        if isOwner { return "Owner" }
        if isRealOwner { return "Owner · mode client" }
        if !teamRights.isEmpty { return "Équipe" }
        return "Client"
    }

    // MARK: Démarrage

    func start() async {
        if started { return }
        started = true
        await boot()
    }

    func retryBoot() async {
        await boot()
    }

    func boot() async {
        if state == nil { gate = .loading }
        do {
            let v = try await send("GET", "/api/state", auth: true)
            guard v["brand"] is String else {
                state = nil
                me = nil
                let keys = v.keys.sorted().joined(separator: ", ")
                gate = .lost(message: "Cette adresse répond, mais ce n’est pas le manager Glow Bots.",
                             detail: "GET \(panel)/api/state\nRéponse sans « brand » (clés : \(keys.isEmpty ? "aucune" : keys)).")
                return
            }
            state = v
            if let u = v["user"] as? JSON, !(u["id"] is NSNull) {
                me = u
                loginError = ""
                loginDetail = ""
                gate = .ready
                startTicker()
                startUpdateTicker()
                Task { await self.checkUpdate(silent: true) }
            } else {
                me = nil
                gate = .login
                firstLoginIfNeeded()
            }
        } catch {
            state = nil
            me = nil
            let e = error as? APIError
            gate = .lost(message: errorText(error), detail: e?.detail ?? "")
        }
    }

    private func firstLoginIfNeeded() {
        guard !autoTried else { return }
        autoTried = true
        if canLogin { beginLogin() }
    }

    // MARK: Connexion Discord (comme sur PC)

    func beginLogin() {
        guard loginFlow == nil, canLogin else { return }
        loginSeq += 1
        let n = loginSeq
        loginError = ""
        loginDetail = ""
        loginBusy = true
        let info = jdict(state?["info"])
        let relayMode = jstr(info["mode"]) == "relay"
        let clientId = jstr(info["appId"])
        let redirectUri = jstr(info["redirectUri"])
        if relayMode && (clientId.isEmpty || !redirectUri.lowercased().hasPrefix("https://")) {
            loginBusy = false
            loginError = "La connexion Discord n’est pas réglée sur ce manager."
            loginDetail = "GET \(panel)/api/state\ninfo.mode : \(jstr(info["mode"]))\ninfo.appId : \(clientId.isEmpty ? "(vide)" : clientId)\ninfo.redirectUri : \(redirectUri.isEmpty ? "(vide)" : redirectUri)\nLa redirection Discord doit être une adresse https (page GitHub glow-oauth/oauth.html)."
            return
        }
        let flow = AppLogin.start(panel: panel, clientId: clientId, redirectUri: redirectUri, relayMode: relayMode) { [weak self] result in
            guard let self = self, self.loginSeq == n else { return }
            self.loginFlow = nil
            self.loginBusy = false
            switch result {
            case .success(let newToken):
                self.token = newToken
                Keychain.write("token", newToken)
                self.autoTried = true
                Task { await self.boot() }
            case .failure(let err):
                if err.message == "Connexion annulée." {
                    self.loginError = ""
                    self.loginDetail = ""
                } else {
                    self.loginError = err.message
                    self.loginDetail = err.detail
                }
            }
        }
        loginFlow = flow
        if flow == nil {
            loginBusy = false
            loginError = "Connexion impossible : l’appli n’a pas pu ouvrir son écouteur local."
            loginDetail = "Aucun port libre sur 127.0.0.1 entre 1024 et 65535, ou socket refusé par iOS.\nAdresse du manager : \(panel)"
        }
    }

    func cancelLogin() {
        loginSeq += 1
        loginFlow?.cancel()
        loginFlow = nil
        loginBusy = false
        loginError = ""
        loginDetail = ""
    }

    func restartLogin() {
        cancelLogin()
        beginLogin()
    }

    func logout() async {
        cancelLogin()
        stopTicker()
        token = ""
        Keychain.write("token", "")
        me = nil
        state = nil
        updateOffer = nil
        updateFile = nil
        updateNote = ""
        gate = .loading
        autoTried = true
        path = []
        await boot()
    }

    func logoutAll() async {
        do {
            let r = try await post("/api/logout-all")
            let m = jstr(r["message"])
            if !m.isEmpty { toast(m) }
            await logout()
        } catch {
            toast(errorText(error), bad: true)
        }
    }

    private func expireSession() {
        stopTicker()
        token = ""
        Keychain.write("token", "")
        me = nil
        gate = .login
        loginError = "Ta session a expiré. Reconnecte-toi."
        loginDetail = ""
        path = []
        loginFlow?.cancel()
        loginFlow = nil
        loginBusy = false
    }

    // MARK: Diagnostic

    /// Teste la connexion au manager et garde un rapport lisible à copier.
    func diagnose() async {
        diagBusy = true
        diag = nil
        defer { diagBusy = false }
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        f.dateFormat = "dd/MM/yyyy HH:mm:ss"
        var lines: [String] = []
        lines.append("Glow Bots \(AppInfo.version) · iOS \(UIDevice.current.systemVersion) · \(UIDevice.current.model)")
        lines.append("Heure : \(f.string(from: Date()))")
        lines.append("Adresse du manager : \(panel)")
        guard let url = URL(string: panel + "/api/state") else {
            diag = DiagResult(ok: false, text: lines.joined(separator: "\n") + "\nAdresse invalide.")
            return
        }
        lines.append("Test : GET \(url.absoluteString)")
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 12
        cfg.timeoutIntervalForResource = 20
        cfg.requestCachePolicy = URLRequest.CachePolicy.reloadIgnoringLocalCacheData
        cfg.waitsForConnectivity = false
        let s = URLSession(configuration: cfg)
        var req = URLRequest(url: url)
        req.timeoutInterval = 12
        req.cachePolicy = URLRequest.CachePolicy.reloadIgnoringLocalCacheData
        let start = Date()
        var ok = false
        do {
            let (data, resp) = try await s.data(for: req)
            let ms = Int(Date().timeIntervalSince(start) * 1000)
            let http = resp as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            let ctype = http?.value(forHTTPHeaderField: "Content-Type") ?? "?"
            let json = (try? JSONSerialization.jsonObject(with: data)) as? JSON ?? [:]
            lines.append("Résultat : le serveur a répondu en \(ms) ms")
            lines.append("Code HTTP : \(status)")
            lines.append("Type de contenu : \(ctype)")
            lines.append("Début de la réponse : \(snippet(data))")
            if let brand = json["brand"] as? String {
                ok = (200..<300).contains(status)
                let conf = jbool(json["configured"]) ? "oui" : "non"
                let app = jint(json["app"])
                lines.append("Manager : \(brand) · configuré : \(conf) · connexion Discord : \(app > 0 ? "disponible" : "indisponible")")
                let session = me == nil ? "pas connecté" : "connecté (" + userName + ")"
                lines.append("Session : " + session)
            } else {
                lines.append("Ce n’est pas la réponse d’un manager Glow Bots.")
            }
        } catch {
            let ns = error as NSError
            let ms = Int(Date().timeIntervalSince(start) * 1000)
            lines.append("Résultat : échec après \(ms) ms")
            lines.append("Erreur : \(ns.localizedDescription)")
            lines.append("Code : \(ns.domain) \(ns.code)")
            if let u = ns.userInfo[NSUnderlyingErrorKey] as? NSError {
                lines.append("Cause : \(u.domain) \(u.code) : \(u.localizedDescription)")
            }
            switch ns.code {
            case -1022: lines.append("Cause probable : iOS bloque le http non sécurisé (ATS).")
            case NSURLErrorTimedOut: lines.append("Cause probable : le serveur ne répond pas (manager arrêté, pare-feu ou hébergeur).")
            case NSURLErrorCannotConnectToHost: lines.append("Cause probable : port fermé ou manager arrêté.")
            case NSURLErrorCannotFindHost: lines.append("Cause probable : adresse introuvable.")
            case NSURLErrorNotConnectedToInternet: lines.append("Cause probable : pas de connexion Internet sur l’iPhone.")
            default: break
            }
        }
        s.invalidateAndCancel()
        diag = DiagResult(ok: ok, text: lines.joined(separator: "\n"))
    }

    // MARK: API

    func get(_ path: String) async throws -> JSON {
        try await send("GET", path, nil, auth: true)
    }

    func post(_ path: String, _ body: JSON = [:]) async throws -> JSON {
        try await send("POST", path, body, auth: true)
    }

    func send(_ method: String, _ path: String, _ body: JSON? = nil, auth: Bool = true, timeout: TimeInterval? = nil) async throws -> JSON {
        let full = path.hasPrefix("http") ? path : panel + path
        guard let url = URL(string: full) else { throw APIError("Adresse invalide.", detail: "URL refusée : \(full)") }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = timeout ?? 20
        req.cachePolicy = URLRequest.CachePolicy.reloadIgnoringLocalCacheData
        if auth, !token.isEmpty { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body = body {
            guard JSONSerialization.isValidJSONObject(body), let data = try? JSONSerialization.data(withJSONObject: body) else {
                throw APIError("Données invalides.", detail: "\(method) \(full)\nLe formulaire envoyé n’est pas du JSON valide.")
            }
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = data
        }
        let start = Date()
        let data: Data
        let resp: URLResponse
        do {
            (data, resp) = try await session.data(for: req)
        } catch {
            let ns = error as NSError
            let ms = Int(Date().timeIntervalSince(start) * 1000)
            let detail = networkDetail(method, full, error, ms: ms)
            var msg = "Le manager ne répond pas. Vérifie ta connexion, ou l’adresse du manager si elle a changé."
            switch ns.code {
            case -1022: msg = "iOS a bloqué la connexion http vers le manager (règle de sécurité ATS)."
            case NSURLErrorTimedOut: msg = "Le manager met trop de temps à répondre. Vérifie qu’il est allumé sur l’hébergeur."
            case NSURLErrorCannotConnectToHost: msg = "Impossible de joindre le manager à cette adresse. Vérifie qu’il est allumé et que le port est ouvert."
            case NSURLErrorNotConnectedToInternet: msg = "Ton iPhone n’a pas de connexion Internet."
            case NSURLErrorCancelled: msg = "La connexion a été interrompue."
            default: break
            }
            throw APIError(msg, detail: detail)
        }
        let ms = Int(Date().timeIntervalSince(start) * 1000)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let parsed = (try? JSONSerialization.jsonObject(with: data)) as? JSON
        let json = parsed ?? [:]
        let trace = "\(method) \(full)\nCode HTTP : \(status) en \(ms) ms\nRéponse : \(snippet(data))"
        if status == 401 && auth && !token.isEmpty {
            expireSession()
            let msg = jstr(json["error"])
            throw APIError(msg.isEmpty ? "Connexion requise." : msg, detail: trace)
        }
        if (200..<300).contains(status) {
            if parsed == nil && !data.isEmpty {
                throw APIError("Le manager a répondu, mais pas comme prévu (réponse illisible).", detail: trace)
            }
            return json
        }
        let msg = jstr(json["error"])
        throw APIError(msg.isEmpty ? "Le manager a refusé la demande (code \(status))." : msg, detail: trace)
    }

    /// Début de la réponse du serveur, sur une seule ligne, pour les messages d'erreur et le rapport.
    private func snippet(_ data: Data, _ max: Int = 500) -> String {
        if data.isEmpty { return "(vide)" }
        let raw = String(decoding: data.prefix(1500), as: UTF8.self)
        let one = raw.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
        return one.count > max ? String(one.prefix(max)) + "…" : one
    }

    private func networkDetail(_ method: String, _ full: String, _ error: Error, ms: Int) -> String {
        let ns = error as NSError
        var lines = ["\(method) \(full)", "Échec après \(ms) ms", "\(ns.domain) \(ns.code) : \(ns.localizedDescription)"]
        if let u = ns.userInfo[NSUnderlyingErrorKey] as? NSError {
            lines.append("Cause : \(u.domain) \(u.code) : \(u.localizedDescription)")
        }
        return lines.joined(separator: "\n")
    }

    /// Une action sur un bot : prévient en cas d'erreur, renvoie true si c'est fait.
    func act(_ id: Int, _ what: String, _ body: JSON = [:]) async -> Bool {
        do {
            let r = try await post("/api/bots/\(id)/\(what)", body)
            let m = jstr(r["message"])
            toast(m.isEmpty ? "C’est fait." : m, bad: jint(r["failed"]) > 0)
            return true
        } catch {
            toast(errorText(error), bad: true)
            return false
        }
    }

    func actBulk(_ action: String) async {
        do {
            let r = try await post("/api/bulk", ["action": action])
            let m = jstr(r["message"])
            toast(m.isEmpty ? "C’est fait." : m, bad: jint(r["failed"]) > 0)
        } catch {
            toast(errorText(error), bad: true)
        }
    }

    // MARK: Navigation, messages, confirmations

    func go(_ route: Route?) {
        if let route = route, route != .page("overview") {
            path = [route]
        } else {
            path = []
        }
    }

    func toast(_ text: String, bad: Bool = false) {
        let t = ToastInfo(text: text, bad: bad)
        withAnimation(.easeOut(duration: 0.2)) { toastMessage = t }
        Task {
            try? await Task.sleep(nanoseconds: 3_800_000_000)
            if self.toastMessage?.id == t.id {
                withAnimation(.easeIn(duration: 0.2)) { self.toastMessage = nil }
            }
        }
    }

    func ask(_ title: String, _ message: String, label: String, danger: Bool = false, run: @escaping () -> Void) {
        confirm = ConfirmRequest(title: title, message: message, label: label, danger: danger, run: run)
    }

    func askText(title: String, message: String, placeholder: String, initial: String = "", secure: Bool = false, confirm: String = "Valider", run: @escaping (String) -> Void) {
        prompt = PromptRequest(title: title, message: message, placeholder: placeholder, initial: initial, secure: secure, confirmLabel: confirm, run: run)
    }

    func copy(_ text: String) {
        UIPasteboard.general.string = text
        toast("Copié.")
    }

    // MARK: Présence (page « En direct »)

    func touch(view: String, bot: Int? = nil, tab: String? = nil) {
        currentView = view
        currentBot = bot
        currentTab = tab
        Task { await self.pingNow() }
    }

    private func startTicker() {
        guard ticker == nil else { return }
        ticker = Task { [weak self] in
            while !Task.isCancelled {
                await self?.pingNow()
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    // Vérifie toutes les 30 minutes s'il y a une version plus récente (comme l'appli PC).
    private func startUpdateTicker() {
        guard updateTicker == nil else { return }
        updateTicker = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 30 * 60 * 1_000_000_000)
                guard !Task.isCancelled, let self = self else { return }
                await self.checkUpdate(silent: true)
            }
        }
    }

    private func stopTicker() {
        ticker?.cancel()
        ticker = nil
        updateTicker?.cancel()
        updateTicker = nil
    }

    private func pingNow() async {
        guard me != nil, !token.isEmpty else { return }
        var body: JSON = ["id": pageId, "view": currentView, "bye": false]
        if currentView == "bot" {
            if let b = currentBot { body["bot"] = b }
            if let t = currentTab { body["tab"] = t }
        }
        let start = Date()
        do {
            _ = try await send("POST", "/api/ping", body, auth: true, timeout: 8)
            pingMs = max(1, Int(Date().timeIntervalSince(start) * 1000))
        } catch {}
    }

    // MARK: Mises à jour de l'appli iOS

    func isNewer(_ a: String, than b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }
        let y = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(x.count, y.count) {
            let p = i < x.count ? x[i] : 0
            let q = i < y.count ? y[i] : 0
            if p != q { return p > q }
        }
        return false
    }

    /// Cherche une version plus récente sur le manager et la télécharge toute seule.
    func checkUpdate(silent: Bool) async {
        if checkingUpdate { return }
        checkingUpdate = true
        defer { checkingUpdate = false }
        do {
            let v = try await send("GET", "/api/app/ios/version", nil, auth: false, timeout: 20)
            let ver = jstr(v["version"])
            let sha = jstr(v["sha256"])
            let link = jstr(v["install"])
            if !ver.isEmpty, sha.count == 64, isNewer(ver, than: AppInfo.version) {
                let offer = UpdateOffer(version: ver, sha256: sha, install: link.isEmpty ? nil : link)
                if updateOffer != offer {
                    updateOffer = offer
                    updateFile = nil
                    updateNote = ""
                }
                if !silent { toast("La version \(ver) est disponible.") }
                // Avec un lien d'installation signé, iOS installe directement : inutile de télécharger l'IPA.
                if offer.install == nil { await prepareUpdate(offer) }
            } else {
                updateOffer = nil
                updateFile = nil
                updateNote = ""
                if !silent { toast("Tu as déjà la dernière version.") }
            }
        } catch {
            if !silent { toast(errorText(error), bad: true) }
        }
    }

    /// Télécharge l'IPA de la version proposée et vérifie son empreinte, sans rien demander.
    /// Le fichier est gardé dans Documents ; s'il est déjà là et intact, il n'est pas retéléchargé.
    func prepareUpdate(_ offer: UpdateOffer) async {
        if downloading { return }
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let file = dir.appendingPathComponent("GlowBots-\(offer.version).ipa")
        if let data = try? Data(contentsOf: file), sha256Hex(data) == offer.sha256 {
            updateFile = file
            return
        }
        downloading = true
        downloadingText = "Téléchargement…"
        updateNote = ""
        defer {
            downloading = false
            downloadingText = ""
        }
        do {
            guard let url = URL(string: panel + "/api/app/ios/ipa") else { throw APIError("Adresse invalide.") }
            var req = URLRequest(url: url)
            req.timeoutInterval = 150
            req.cachePolicy = URLRequest.CachePolicy.reloadIgnoringLocalCacheData
            let (data, resp) = try await session.data(for: req)
            guard (resp as? HTTPURLResponse)?.statusCode == 200, !data.isEmpty else {
                throw APIError("Le téléchargement de la mise à jour a échoué.")
            }
            downloadingText = "Vérification…"
            guard sha256Hex(data) == offer.sha256 else {
                throw APIError("Le fichier téléchargé est abîmé. Réessaie.")
            }
            try data.write(to: file, options: .atomic)
            updateFile = file
        } catch {
            updateNote = errorText(error)
        }
    }

    private func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// Télécharge la mise à jour puis ouvre le partage iOS pour la signer et l'installer.
    func downloadUpdate() async {
        guard let offer = updateOffer else { return }
        await prepareUpdate(offer)
        if let f = updateFile {
            shareFile = SharedFile(url: f)
        } else if !updateNote.isEmpty {
            toast(updateNote, bad: true)
        }
    }

    /// Toucher le bandeau de mise à jour : ouvre l'installation iOS si le lien signé est prêt,
    /// sinon partage le fichier téléchargé, sinon (re)télécharge.
    func openUpdate() {
        if let offer = updateOffer, let link = offer.install, let url = URL(string: link) {
            UIApplication.shared.open(url) { ok in
                if !ok {
                    Task { @MainActor in self.toast("Impossible d’ouvrir l’installation sur cet iPhone.", bad: true) }
                }
            }
            return
        }
        if let f = updateFile {
            shareFile = SharedFile(url: f)
            return
        }
        if updateOffer != nil, !downloading {
            Task { await downloadUpdate() }
        }
    }
}

// MARK: - Connexion Discord

/// Ouvre Discord dans le navigateur et écoute le retour sur 127.0.0.1.
/// En mode relais (par défaut), le navigateur va directement sur Discord puis revient par la page GitHub
/// de relais (glow-oauth/oauth.html) : la page du manager en http n'est jamais ouverte.
/// Sinon (manager avec sa propre adresse de redirection), il passe par la page de connexion du manager.
final class AppLogin {
    private let panel: String
    private let state: String
    private let nonce: String
    private let verifier: String
    private let relayMode: Bool
    private let finish: @MainActor (Result<String, APIError>) -> Void
    private var fd: Int32 = -1
    private let queue = DispatchQueue(label: "fr.glowbots.login")
    private let lock = NSLock()
    private var cancelled = false
    private var done = false
    private weak var safari: SFSafariViewController?
    private var timeoutItem: DispatchWorkItem?
    private var navigationLine = ""

    private init(panel: String, state: String, nonce: String, verifier: String, relayMode: Bool, finish: @escaping @MainActor (Result<String, APIError>) -> Void) {
        self.panel = panel
        self.state = state
        self.nonce = nonce
        self.verifier = verifier
        self.relayMode = relayMode
        self.finish = finish
    }

    static func start(panel: String, clientId: String = "", redirectUri: String = "", relayMode: Bool = false, finish: @escaping @MainActor (Result<String, APIError>) -> Void) -> AppLogin? {
        guard let (fd, port) = openListener() else { return nil }
        let nonce = randomBase64URL(24)
        let verifier = randomBase64URL(32)
        let challenge = base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        let expectedState: String
        let url: URL
        if relayMode {
            // La page GitHub de relais lit { u, n } dans state et renvoie code + state à u (127.0.0.1).
            let payload: JSON = ["u": "http://127.0.0.1:\(port)/", "n": nonce]
            guard !clientId.isEmpty,
                  let redirect = URL(string: redirectUri),
                  redirect.scheme?.lowercased() == "https",
                  let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]),
                  var comps = URLComponents(string: "https://discord.com/oauth2/authorize") else {
                close(fd)
                return nil
            }
            expectedState = base64URL(data)
            comps.queryItems = [
                URLQueryItem(name: "client_id", value: clientId),
                URLQueryItem(name: "response_type", value: "code"),
                URLQueryItem(name: "redirect_uri", value: redirectUri),
                URLQueryItem(name: "scope", value: "identify"),
                URLQueryItem(name: "state", value: expectedState),
                URLQueryItem(name: "code_challenge", value: challenge),
                URLQueryItem(name: "code_challenge_method", value: "S256"),
            ]
            guard let built = comps.url else {
                close(fd)
                return nil
            }
            url = built
        } else {
            expectedState = nonce
            guard let built = URL(string: "\(panel)/auth/login?app=\(port)&state=\(nonce)&challenge=\(challenge)") else {
                close(fd)
                return nil
            }
            url = built
        }
        let flow = AppLogin(panel: panel, state: expectedState, nonce: nonce, verifier: verifier, relayMode: relayMode, finish: finish)
        flow.fd = fd
        let item = DispatchWorkItem { flow.cancel(message: "La connexion a pris trop de temps (5 minutes). Recommence.", detail: "Aucun retour reçu sur 127.0.0.1.\nAdresse du manager : \(panel)") }
        flow.timeoutItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 300, execute: item)
        let safari = SFSafariViewController(url: url)
        flow.safari = safari
        DispatchQueue.main.async {
            guard let top = topController() else {
                flow.cancel(message: "Connexion impossible : réessaie.")
                return
            }
            top.present(safari, animated: true)
        }
        flow.listen()
        return flow
    }

    private static func openListener() -> (Int32, UInt16)? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
        let bound = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
        }
        guard bound == 0, Darwin.listen(fd, 8) == 0 else {
            close(fd)
            return nil
        }
        var actual = sockaddr_in()
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let got = withUnsafeMutablePointer(to: &actual) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &len) }
        }
        guard got == 0 else {
            close(fd)
            return nil
        }
        let port = UInt16(bigEndian: actual.sin_port)
        guard port >= 1024 else {
            close(fd)
            return nil
        }
        let flags = fcntl(fd, F_GETFL, 0)
        _ = fcntl(fd, F_SETFL, flags | O_NONBLOCK)
        return (fd, port)
    }

    private var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    private func listen() {
        queue.async { [weak self] in
            guard let self = self else { return }
            defer {
                if self.fd >= 0 {
                    close(self.fd)
                    self.fd = -1
                }
            }
            while !self.isCancelled {
                var pfd = pollfd(fd: self.fd, events: Int16(POLLIN), revents: 0)
                let r = poll(&pfd, 1, 200)
                if r <= 0 { continue }
                let client = accept(self.fd, nil, nil)
                if client < 0 { continue }
                let line = Self.readRequest(client)
                let finished = self.handleRequest(line, client: client)
                close(client)
                if finished { return }
            }
        }
    }

    // Traite une requête reçue sur 127.0.0.1. Rend true quand la connexion est finie (code reçu ou erreur).
    private func handleRequest(_ line: String, client: Int32) -> Bool {
        let params = Self.query(from: line)
        let path = Self.path(from: line)
        let failed = params["error"] != nil
        let hasCode = params["code"] != nil
        if path == "/__glow" {
            // Retour envoyé par la page du navigateur : elle relit location.search, donc le code arrive
            // même si la requête d’arrivée ne contenait pas les paramètres (proxy, découpage…).
            let shown = line.isEmpty ? "(vide)" : String(line.prefix(300))
            let initial = navigationLine.isEmpty ? "(aucune)" : String(navigationLine.prefix(300))
            let detail = "Requête de la page : \(shown)\nRequête d’arrivée : \(initial)\nState attendu : \(state)\nAdresse du manager : \(panel)"
            if let code = failed ? nil : Self.code(from: line, state: state, nonce: nonce) {
                Self.reply(client, html: Self.okPage)
                take(code: code)
                return true
            }
            if failed {
                Self.reply(client, html: Self.failPage)
                takeError("La connexion Discord a échoué ou a été refusée dans le navigateur.", detail: detail)
                return true
            }
            Self.reply(client, html: Self.badPage)
            takeError("Le retour de Discord est arrivé sans code valide. Recommence.", detail: detail)
            return true
        }
        if failed || hasCode || path == "/" {
            if let code = failed ? nil : Self.code(from: line, state: state, nonce: nonce) {
                Self.reply(client, html: Self.okPage)
                take(code: code)
                return true
            }
            if failed {
                Self.reply(client, html: Self.failPage)
                takeError("La connexion Discord a échoué ou a été refusée dans le navigateur.", line: line)
                return true
            }
            if hasCode {
                Self.reply(client, html: Self.badPage)
                takeError("Le retour de Discord n’a pas pu être vérifié. Recommence.", line: line)
                return true
            }
            // Requête vers « / » sans code lisible : on rend une page qui renvoie l’adresse complète
            // affichée par le navigateur (location.search) sur /__glow, puis on traite ce retour.
            navigationLine = line
            Self.reply(client, html: Self.forwardPage)
            return false
        }
        // Autre chemin (favicon, icônes…) : ce n’est pas le retour de connexion.
        Self.reply(client, html: Self.idlePage)
        return false
    }

    // Lit la requête HTTP jusqu’à la fin de sa première ligne, même si elle arrive en plusieurs morceaux.
    private static func readRequest(_ client: Int32) -> String {
        var tv = timeval(tv_sec: 3, tv_usec: 0)
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        var all: [UInt8] = []
        var buf = [UInt8](repeating: 0, count: 2048)
        let limit = Date().addingTimeInterval(2.5)
        while all.count < 16384 && Date() < limit {
            let n = buf.withUnsafeMutableBytes { recv(client, $0.baseAddress, $0.count, 0) }
            if n <= 0 { break }
            all.append(contentsOf: buf[0..<n])
            if let end = firstLineEnd(all) {
                return String(decoding: all[0..<end], as: UTF8.self)
            }
        }
        return String(decoding: all, as: UTF8.self)
    }

    private static func firstLineEnd(_ bytes: [UInt8]) -> Int? {
        var i = 0
        while i < bytes.count {
            if bytes[i] == 10 { return i > 0 && bytes[i - 1] == 13 ? i - 1 : i }
            i += 1
        }
        return nil
    }

    private static func reply(_ client: Int32, html: String) {
        let body = Array(html.utf8)
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        let data = Array(head.utf8) + body
        data.withUnsafeBytes { _ = send(client, $0.baseAddress, $0.count, 0) }
    }

    // Paramètres de la requête (« GET /?code=…&state=… HTTP/1.1 »), y compris si le téléphone
    // passe par un proxy et envoie la forme absolue (« GET http://127.0.0.1:port/?… »).
    static func query(from line: String) -> [String: String] {
        let first = line.components(separatedBy: CharacterSet.newlines).first ?? line
        let parts = first.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true)
        guard parts.count >= 2, parts[0].uppercased() == "GET" else { return [:] }
        let target = String(parts[1])
        guard let q = target.firstIndex(of: "?") else { return [:] }
        let query = target[target.index(after: q)...]
        var params: [String: String] = [:]
        for part in query.split(separator: "&") {
            guard let eq = part.firstIndex(of: "=") else { continue }
            let key = String(part[..<eq])
            let raw = String(part[part.index(after: eq)...])
            params[key] = raw.removingPercentEncoding ?? raw
        }
        return params
    }

    static func path(from line: String) -> String {
        let first = line.components(separatedBy: CharacterSet.newlines).first ?? line
        let parts = first.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true)
        guard parts.count >= 2 else { return "" }
        var target = String(parts[1])
        if let q = target.firstIndex(of: "?") { target = String(target[..<q]) }
        if let r = target.range(of: "://") { target = String(target[r.upperBound...]) }
        if let slash = target.firstIndex(of: "/") { return String(target[slash...]) }
        return "/"
    }

    // Le state attendu est soit la chaîne complète, soit le JSON {n, u} : on accepte aussi si le nonce n est le nôtre.
    static func stateMatches(_ received: String, expected: String, nonce: String) -> Bool {
        if received == expected || received == nonce { return true }
        var b = received.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        guard let data = Data(base64Encoded: b),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let n = obj["n"] as? String else { return false }
        return n == nonce
    }

    static func code(from line: String, state: String, nonce: String) -> String? {
        let params = query(from: line)
        guard let code = params["code"], let got = params["state"], stateMatches(got, expected: state, nonce: nonce), !code.isEmpty, code.count <= 200 else { return nil }
        let ok = code.unicodeScalars.allSatisfy { s in
            s.isASCII && (CharacterSet.alphanumerics.contains(s) || s == "-" || s == "_" || s == ".")
        }
        return ok ? code : nil
    }

    private func take(code: String) {
        DispatchQueue.main.async {
            guard !self.done else { return }
            self.done = true
            self.timeoutItem?.cancel()
            self.safari?.dismiss(animated: true)
            self.exchange(code: code)
        }
    }

    private func takeError(_ message: String, line: String) {
        let shown = line.isEmpty ? "(vide)" : String(line.prefix(300))
        takeError(message, detail: "Réponse reçue sur 127.0.0.1 : \(shown)\nState attendu : \(self.state)\nAdresse du manager : \(self.panel)")
    }

    private func takeError(_ message: String, detail: String) {
        DispatchQueue.main.async {
            guard !self.done else { return }
            self.done = true
            self.timeoutItem?.cancel()
            self.safari?.dismiss(animated: true)
            self.deliver(.failure(APIError(message, detail: detail)))
        }
    }

    private func exchange(code: String) {
        let route = relayMode ? "/api/app/discord" : "/api/app/session"
        guard let url = URL(string: panel + route) else {
            deliver(.failure(APIError("Adresse invalide.")))
            return
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 20
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["code": code, "verifier": verifier])
        URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
            guard let self = self else { return }
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let raw = data ?? Data()
            let json = data.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? JSON } ?? [:]
            let newToken = jstr(json["token"])
            let body = String(decoding: raw.prefix(600), as: UTF8.self)
                .components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
            DispatchQueue.main.async {
                if status == 200, !newToken.isEmpty {
                    self.deliver(.success(newToken))
                } else if let e = err {
                    let ns = e as NSError
                    let detail = "POST \(url.absoluteString)\n\(ns.domain) \(ns.code) : \(ns.localizedDescription)"
                    self.deliver(.failure(APIError("Impossible de joindre le manager pour finir la connexion Discord.", detail: detail)))
                } else {
                    let serverMsg = jstr(json["error"])
                    let fallback = self.relayMode ? "La connexion Discord a échoué. Recommence." : "La connexion Discord a expiré. Recommence."
                    let detail = "POST \(url.absoluteString)\nCode HTTP : \(status)\nRéponse : \(body.isEmpty ? "(vide)" : String(body.prefix(400)))"
                    self.deliver(.failure(APIError(serverMsg.isEmpty ? fallback : serverMsg, detail: detail)))
                }
            }
        }.resume()
    }

    private func deliver(_ result: Result<String, APIError>) {
        let done = self.finish
        Task { @MainActor in done(result) }
    }

    func cancel(message: String = "Connexion annulée.", detail: String = "") {
        lock.lock()
        let already = cancelled
        cancelled = true
        lock.unlock()
        _ = already
        DispatchQueue.main.async {
            guard !self.done else { return }
            self.done = true
            self.timeoutItem?.cancel()
            self.safari?.dismiss(animated: true)
            self.deliver(.failure(APIError(message, detail: detail)))
        }
    }

    private static func topController() -> UIViewController? {
        var windows: [UIWindow] = []
        for scene in UIApplication.shared.connectedScenes {
            if let ws = scene as? UIWindowScene { windows.append(contentsOf: ws.windows) }
        }
        if windows.isEmpty, let w = (UIApplication.shared.delegate as? AppDelegate)?.window { windows = [w] }
        var top = (windows.first(where: { $0.isKeyWindow }) ?? windows.first)?.rootViewController
        while let p = top?.presentedViewController { top = p }
        return top
    }

    private static let pageStyle = "margin:0;background:#0e0d1a;color:#f5f5f7;font:16px -apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px"

    static let okPage = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Glow Bots</title><body style=\"\(pageStyle)\"><div><div style=\"font-size:44px\">✅</div><h1 style=\"font-size:22px\">Connexion réussie</h1><p style=\"color:#a3a3b0\">Tu peux fermer cette page et revenir dans l’appli Glow Bots.</p></div></body></html>"

    static let failPage = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Glow Bots</title><body style=\"\(pageStyle)\"><div><div style=\"font-size:44px\">⚠️</div><h1 style=\"font-size:22px\">La connexion n’a pas marché</h1><p style=\"color:#a3a3b0\">Reviens dans l’appli Glow Bots et réessaie.</p></div></body></html>"

    static let idlePage = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>Glow Bots</title><body style=\"\(pageStyle)\"><p style=\"color:#a3a3b0\">Rien ici.</p></body></html>"

    // Page de retour : elle relit l’adresse complète du navigateur et l’envoie à l’appli sur /__glow.
    static let forwardPage = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Glow Bots</title><body style=\"\(pageStyle)\"><div><h1 style=\"font-size:22px\">Retour de Discord</h1><p id=\"m\" style=\"color:#a3a3b0\">Vérification de la connexion…</p></div><script>(function(){var q=location.search||'';var m=document.getElementById('m');function say(t){m.textContent=t;}function ko(){say('Retour incomplet. Reviens dans l’appli Glow Bots et relance la connexion.');}try{fetch('/__glow'+q,{cache:'no-store'}).then(function(r){return r.text();}).then(function(t){if(t.indexOf('Connexion réussie')>=0)say('Connexion réussie. Tu peux revenir dans l’appli Glow Bots.');else if(t.indexOf('n’a pas marché')>=0)say('La connexion n’a pas marché. Reviens dans l’appli Glow Bots et réessaie.');else ko();}).catch(ko);}catch(e){ko();}})();</script></body></html>"

    static let badPage = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Glow Bots</title><body style=\"\(pageStyle)\"><div><div style=\"font-size:44px\">⚠️</div><h1 style=\"font-size:22px\">Retour incomplet</h1><p style=\"color:#a3a3b0\">Retourne dans l’appli Glow Bots et relance la connexion.</p></div></body></html>"
}
