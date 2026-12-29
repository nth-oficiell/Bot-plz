import Foundation
import SwiftUI
import CryptoKit
import SafariServices
import UIKit

struct APIError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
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
}

struct ToastInfo: Identifiable, Equatable {
    let id = UUID()
    let text: String
    let bad: Bool
}

enum Gate: Equatable {
    case loading
    case login
    case lost(String)
    case ready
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
    @Published var downloading = false
    @Published var downloadingText = ""
    @Published var pingMs: Int?
    @Published var loginBusy = false
    @Published var loginError = ""

    private(set) var panel: String
    private(set) var token: String
    private let session: URLSession
    private let pageId = randomBase64URL(9)
    private var started = false
    private var autoTried = false
    private var loginFlow: AppLogin?
    private var loginSeq = 0
    private var ticker: Task<Void, Never>?
    private var currentView = "overview"
    private var currentBot: Int?
    private var currentTab: String?
    private var checkingUpdate = false

    private init() {
        if let saved = UserDefaults.standard.string(forKey: "panel"), let clean = PanelAddress.clean(saved) {
            panel = clean
        } else {
            panel = PanelAddress.parDefaut
        }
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
                gate = .lost("Cette adresse répond, mais ce n’est pas le manager Glow Bots.")
                return
            }
            state = v
            if let u = v["user"] as? JSON, !(u["id"] is NSNull) {
                me = u
                loginError = ""
                gate = .ready
                startTicker()
                Task { await self.checkUpdate(silent: true) }
            } else {
                me = nil
                gate = .login
                firstLoginIfNeeded()
            }
        } catch {
            state = nil
            me = nil
            gate = .lost(errorText(error))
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
        loginBusy = true
        let flow = AppLogin.start(panel: panel) { [weak self] result in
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
                self.loginError = err.message == "Connexion annulée." ? "" : err.message
            }
        }
        loginFlow = flow
        if flow == nil {
            loginBusy = false
            loginError = "Connexion impossible : réessaie."
        }
    }

    func cancelLogin() {
        loginSeq += 1
        loginFlow?.cancel()
        loginFlow = nil
        loginBusy = false
        loginError = ""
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
        path = []
        loginFlow?.cancel()
        loginFlow = nil
        loginBusy = false
    }

    // MARK: Adresse du manager

    /// Change l'adresse du manager. Renvoie le message d'erreur, ou nil si c'est bon.
    func changePanel(_ text: String) async -> String? {
        guard let clean = PanelAddress.clean(text) else {
            return "Cette adresse n’est pas bonne. Exemple : 1.2.3.4:3000"
        }
        if clean == panel { return nil }
        guard let url = URL(string: clean + "/api/state") else {
            return "Cette adresse n’est pas bonne. Exemple : 1.2.3.4:3000"
        }
        var req = URLRequest(url: url)
        req.timeoutInterval = 12
        req.cachePolicy = URLRequest.CachePolicy.reloadIgnoringLocalCacheData
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let json = (try? JSONSerialization.jsonObject(with: data)) as? JSON ?? [:]
            guard (resp as? HTTPURLResponse)?.statusCode == 200, json["brand"] is String else {
                return "Le manager Glow Bots ne répond pas à cette adresse."
            }
        } catch {
            return "Le manager Glow Bots ne répond pas à cette adresse."
        }
        cancelLogin()
        stopTicker()
        panel = clean
        UserDefaults.standard.set(clean, forKey: "panel")
        token = ""
        Keychain.write("token", "")
        me = nil
        state = nil
        updateOffer = nil
        loginError = ""
        gate = .loading
        autoTried = false
        path = []
        await boot()
        return nil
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
        guard let url = URL(string: full) else { throw APIError("Adresse invalide.") }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = timeout ?? 20
        req.cachePolicy = URLRequest.CachePolicy.reloadIgnoringLocalCacheData
        if auth, !token.isEmpty { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body = body {
            guard JSONSerialization.isValidJSONObject(body), let data = try? JSONSerialization.data(withJSONObject: body) else {
                throw APIError("Données invalides.")
            }
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = data
        }
        let data: Data
        let resp: URLResponse
        do {
            (data, resp) = try await session.data(for: req)
        } catch {
            throw APIError("Le manager ne répond pas. Vérifie ta connexion, ou l’adresse du manager si elle a changé.")
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? JSON ?? [:]
        if status == 401 && auth && !token.isEmpty {
            expireSession()
            let msg = jstr(json["error"])
            throw APIError(msg.isEmpty ? "Connexion requise." : msg)
        }
        if (200..<300).contains(status) { return json }
        let msg = jstr(json["error"])
        throw APIError(msg.isEmpty ? "Erreur \(status)" : msg)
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

    func askText(title: String, message: String, placeholder: String, secure: Bool = false, confirm: String = "Valider", run: @escaping (String) -> Void) {
        prompt = PromptRequest(title: title, message: message, placeholder: placeholder, secure: secure, confirmLabel: confirm, run: run)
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

    private func stopTicker() {
        ticker?.cancel()
        ticker = nil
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

    func checkUpdate(silent: Bool) async {
        if checkingUpdate { return }
        checkingUpdate = true
        defer { checkingUpdate = false }
        do {
            let v = try await send("GET", "/api/app/ios/version", nil, auth: false, timeout: 20)
            let ver = jstr(v["version"])
            let sha = jstr(v["sha256"])
            if !ver.isEmpty, sha.count == 64, isNewer(ver, than: AppInfo.version) {
                updateOffer = UpdateOffer(version: ver, sha256: sha)
                if !silent { toast("La version \(ver) est disponible.") }
            } else {
                updateOffer = nil
                if !silent { toast("Tu as déjà la dernière version.") }
            }
        } catch {
            if !silent { toast(errorText(error), bad: true) }
        }
    }

    func downloadUpdate() async {
        guard let offer = updateOffer, !downloading else { return }
        downloading = true
        downloadingText = "Téléchargement…"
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
            let sha = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            guard sha == offer.sha256 else {
                throw APIError("Le fichier téléchargé est abîmé. Réessaie.")
            }
            let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let file = dir.appendingPathComponent("GlowBots-\(offer.version).ipa")
            try data.write(to: file, options: .atomic)
            shareFile = SharedFile(url: file)
        } catch {
            toast(errorText(error), bad: true)
        }
    }
}

// MARK: - Connexion Discord

/// Ouvre la page de connexion Discord du manager et écoute le retour sur 127.0.0.1, comme l'appli PC.
final class AppLogin {
    private let panel: String
    private let state: String
    private let verifier: String
    private let finish: @MainActor (Result<String, APIError>) -> Void
    private var fd: Int32 = -1
    private let queue = DispatchQueue(label: "fr.glowbots.login")
    private let lock = NSLock()
    private var cancelled = false
    private var done = false
    private weak var safari: SFSafariViewController?
    private var timeoutItem: DispatchWorkItem?

    private init(panel: String, state: String, verifier: String, finish: @escaping @MainActor (Result<String, APIError>) -> Void) {
        self.panel = panel
        self.state = state
        self.verifier = verifier
        self.finish = finish
    }

    static func start(panel: String, finish: @escaping @MainActor (Result<String, APIError>) -> Void) -> AppLogin? {
        guard let (fd, port) = openListener() else { return nil }
        let state = randomBase64URL(32)
        let verifier = randomBase64URL(32)
        let challenge = base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        let flow = AppLogin(panel: panel, state: state, verifier: verifier, finish: finish)
        flow.fd = fd
        let urlString = "\(panel)/auth/login?app=\(port)&state=\(state)&challenge=\(challenge)"
        guard let url = URL(string: urlString) else {
            close(fd)
            flow.fd = -1
            return nil
        }
        let item = DispatchWorkItem { flow.cancel(message: "La connexion a pris trop de temps. Recommence.") }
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
                let line = Self.readLine(client)
                let code = Self.code(from: line, state: self.state)
                let failed = line.contains("error=")
                let html: String
                if code != nil {
                    html = Self.okPage
                } else if failed {
                    html = Self.failPage
                } else {
                    html = Self.idlePage
                }
                Self.reply(client, html: html)
                close(client)
                if let code = code {
                    self.take(code: code)
                    return
                }
                if failed {
                    self.take(code: nil)
                    return
                }
            }
        }
    }

    private static func readLine(_ client: Int32) -> String {
        var tv = timeval(tv_sec: 3, tv_usec: 0)
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        var buffer = [UInt8](repeating: 0, count: 4096)
        let n = buffer.withUnsafeMutableBytes { recv(client, $0.baseAddress, $0.count, 0) }
        guard n > 0 else { return "" }
        let text = String(bytes: buffer[0..<Int(n)], encoding: .utf8) ?? ""
        return text.components(separatedBy: "\r\n").first ?? ""
    }

    private static func reply(_ client: Int32, html: String) {
        let body = Array(html.utf8)
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        let data = Array(head.utf8) + body
        data.withUnsafeBytes { _ = send(client, $0.baseAddress, $0.count, 0) }
    }

    static func code(from line: String, state: String) -> String? {
        guard line.hasPrefix("GET /?") else { return nil }
        let rest = line.dropFirst("GET /?".count)
        let query = String(rest.prefix { $0 != " " })
        var params: [String: String] = [:]
        for part in query.split(separator: "&") {
            guard let eq = part.firstIndex(of: "=") else { continue }
            params[String(part[..<eq])] = String(part[part.index(after: eq)...])
        }
        guard let code = params["code"], params["state"] == state, !code.isEmpty, code.count <= 200 else { return nil }
        let ok = code.unicodeScalars.allSatisfy { s in
            s.isASCII && (CharacterSet.alphanumerics.contains(s) || s == "-" || s == "_")
        }
        return ok ? code : nil
    }

    private func take(code: String?) {
        DispatchQueue.main.async {
            guard !self.done else { return }
            self.done = true
            self.timeoutItem?.cancel()
            self.safari?.dismiss(animated: true)
            if let code = code {
                self.exchange(code: code)
            } else {
                self.deliver(.failure(APIError("La connexion n’a pas marché. Réessaie.")))
            }
        }
    }

    private func exchange(code: String) {
        guard let url = URL(string: panel + "/api/app/session") else {
            deliver(.failure(APIError("Adresse invalide.")))
            return
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 20
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["code": code, "verifier": verifier])
        URLSession.shared.dataTask(with: req) { [weak self] data, resp, _ in
            guard let self = self else { return }
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let json = data.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? JSON } ?? [:]
            let newToken = jstr(json["token"])
            DispatchQueue.main.async {
                if status == 200, !newToken.isEmpty {
                    self.deliver(.success(newToken))
                } else {
                    self.deliver(.failure(APIError("La connexion a expiré. Recommence.")))
                }
            }
        }.resume()
    }

    private func deliver(_ result: Result<String, APIError>) {
        let done = self.finish
        Task { @MainActor in done(result) }
    }

    func cancel(message: String = "Connexion annulée.") {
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
            self.deliver(.failure(APIError(message)))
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
}
