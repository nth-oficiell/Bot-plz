import SwiftUI
import UIKit
import CryptoKit
import Security

/// Un objet JSON tel que le renvoie le manager (dictionnaires, tableaux, textes, nombres, booléens).
typealias JSON = [String: Any]

/// Les écrans de l'appli : la page d'accueil est toujours à la racine de la pile.
enum Route: Hashable {
    case page(String)
    case bot(Int)
}

// MARK: - Lecture du JSON

func jstr(_ v: Any?) -> String {
    guard let v = v, !(v is NSNull) else { return "" }
    if let s = v as? String { return s }
    if let n = v as? NSNumber {
        if CFGetTypeID(n) == CFBooleanGetTypeID() { return n.boolValue ? "true" : "false" }
        let d = n.doubleValue
        if d == d.rounded() && abs(d) < 9e15 { return String(n.int64Value) }
        return String(d)
    }
    return ""
}

func jbool(_ v: Any?) -> Bool {
    guard let v = v, !(v is NSNull) else { return false }
    if let n = v as? NSNumber { return n.boolValue }
    if let s = v as? String { return s == "true" || s == "1" }
    return false
}

func jint(_ v: Any?) -> Int {
    guard let v = v, !(v is NSNull) else { return 0 }
    if let n = v as? NSNumber { return n.intValue }
    if let s = v as? String { return Int(s) ?? Int(Double(s) ?? 0) }
    return 0
}

func jdbl(_ v: Any?) -> Double {
    guard let v = v, !(v is NSNull) else { return 0 }
    if let n = v as? NSNumber { return n.doubleValue }
    if let s = v as? String { return Double(s.replacingOccurrences(of: ",", with: ".")) ?? 0 }
    return 0
}

func jarr(_ v: Any?) -> [Any] { v as? [Any] ?? [] }
func jobjs(_ v: Any?) -> [JSON] { jarr(v).compactMap { $0 as? JSON } }
func jdict(_ v: Any?) -> JSON { v as? JSON ?? [:] }

/// Compare deux valeurs JSON (nombres, textes, booléens, listes) sans se soucier de l'ordre des clés.
func jsonEqual(_ a: Any, _ b: Any) -> Bool {
    let oa = try? JSONSerialization.data(withJSONObject: ["v": a], options: [.sortedKeys])
    let ob = try? JSONSerialization.data(withJSONObject: ["v": b], options: [.sortedKeys])
    return oa != nil && oa == ob
}

// MARK: - Nombres, durées, dates

private func frNumber(_ n: Double, _ frac: Int) -> String {
    let f = NumberFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.numberStyle = .decimal
    f.minimumFractionDigits = 0
    f.maximumFractionDigits = frac
    return f.string(from: NSNumber(value: n)) ?? String(format: "%.\(frac)f", n)
}

func thousands(_ n: Int) -> String { frNumber(Double(n), 0) }
func euros(_ v: Double) -> String { frNumber(v, 2) + " €" }
func mo(_ v: Double) -> String { v >= 1024 ? frNumber(v / 1024, 1) + " Go" : frNumber(v, 0) + " Mo" }
func sizeText(_ bytes: Double) -> String {
    if bytes < 1024 { return "\(Int(bytes)) o" }
    if bytes < 1024 * 1024 { return "\(Int((bytes / 1024).rounded())) Ko" }
    return frNumber(bytes / 1_048_576, 1) + " Mo"
}
func numberText(_ v: Double, _ frac: Int = 1) -> String { frNumber(v, frac) }

func duree(_ ms: Double) -> String {
    let total = Int(max(0, ms) / 1000)
    if total < 60 { return "\(total) s" }
    let min = total / 60
    if min < 60 { return "\(min) min" }
    let h = min / 60
    if h < 24 { return "\(h) h" + (min % 60 > 0 ? " \(min % 60) min" : "") }
    let j = h / 24
    return "\(j) jour\(j > 1 ? "s" : "")" + (h % 24 > 0 ? " \(h % 24) h" : "")
}

func ago(_ atMs: Double) -> String {
    let diff = max(0, Date().timeIntervalSince1970 * 1000 - atMs)
    if diff < 60_000 { return "à l’instant" }
    let min = Int(diff / 60_000)
    if min < 60 { return "il y a \(min) min" }
    let h = min / 60
    if h < 24 { return "il y a \(h) h" }
    return "il y a \(h / 24) j"
}

func dateStr(_ ms: Double) -> String {
    guard ms > 0 else { return "—" }
    let f = DateFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.dateFormat = "dd/MM/yyyy"
    return f.string(from: Date(timeIntervalSince1970: ms / 1000))
}

func dateTimeStr(_ ms: Double) -> String {
    guard ms > 0 else { return "—" }
    let f = DateFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.dateFormat = "dd/MM HH:mm"
    return f.string(from: Date(timeIntervalSince1970: ms / 1000))
}

func dayLabel(_ ymd: String) -> String {
    let p = ymd.split(separator: "-")
    guard p.count == 3 else { return ymd }
    return "\(p[2])/\(p[1])"
}

func monthLabel(_ ym: String) -> String {
    let p = ym.split(separator: "-")
    guard p.count == 2 else { return ym }
    let names = ["", "janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
    let m = max(1, min(12, Int(p[1]) ?? 1))
    return "\(names[m]) \(p[0])"
}

func errorText(_ error: Error) -> String {
    if let e = error as? APIError { return e.message }
    return "Une erreur est arrivée. Réessaie."
}

/// Le message d'erreur suivi de ses détails techniques (adresse appelée, code, réponse du serveur).
func errorFull(_ error: Error) -> String {
    if let e = error as? APIError {
        return e.detail.isEmpty ? e.message : "\(e.message)\n\n\(e.detail)"
    }
    let ns = error as NSError
    return "Une erreur est arrivée. Réessaie.\n\n\(ns.domain) \(ns.code) : \(ns.localizedDescription)"
}

/// Sépare un message d'erreur complet : le texte lisible, puis les détails techniques.
func splitError(_ text: String) -> (String, String) {
    if let r = text.range(of: "\n\n") {
        return (String(text[..<r.lowerBound]), String(text[r.upperBound...]))
    }
    return (text, "")
}

func stateInfo(_ state: String) -> (String, Tone) {
    switch state {
    case "online": return ("En ligne", .ok)
    case "starting": return ("Démarrage…", .warn)
    case "stopped": return ("Arrêté", .muted)
    case "offline": return ("Hors ligne", .bad)
    case "no_token": return ("Sans token", .warn)
    case "suspended": return ("Suspendu", .bad)
    case "expired": return ("Expiré", .bad)
    default: return (state.isEmpty ? "Inconnu" : state, .muted)
    }
}

func actionInfo(_ action: String) -> (String, Tone) {
    switch action {
    case "start": return ("Démarrage", .ok)
    case "stop": return ("Arrêt", .muted)
    case "restart": return ("Redémarrage", .warn)
    case "rename": return ("Renommage", .accent)
    case "status": return ("Statut", .accent)
    case "extend": return ("Prolongation", .ok)
    case "suspend": return ("Suspension", .bad)
    case "unsuspend": return ("Réactivation", .ok)
    case "delete": return ("Suppression", .bad)
    case "token": return ("Token", .warn)
    case "share": return ("Partage", .accent)
    case "send": return ("Message", .accent)
    case "bot_settings": return ("Réglages", .accent)
    case "blacklist", "bl_add", "bl_remove": return ("Blacklist", .bad)
    case "maintenance": return ("Maintenance", .warn)
    case "errors_clear": return ("Erreurs", .warn)
    case "ticket_reply", "ticket_close": return ("Ticket", .accent)
    case "logout_all": return ("Compte", .muted)
    case "buy", "refund": return ("Vente", .ok)
    default: return (action.isEmpty ? "Action" : action, .muted)
    }
}

func greetings() -> String {
    let h = Calendar.current.component(.hour, from: Date())
    if h < 6 { return "Bonne nuit" }
    if h < 18 { return "Bonjour" }
    return "Bonsoir"
}

// MARK: - Couleurs et polices

enum Theme {
    static let bg = Color(red: 0.055, green: 0.051, blue: 0.102)
    static let text = Color(red: 0.961, green: 0.961, blue: 0.969)
    static let text2 = Color(red: 0.839, green: 0.839, blue: 0.878)
    static let muted = Color(red: 0.639, green: 0.640, blue: 0.690)
    static let accent = Color(red: 0.345, green: 0.396, blue: 0.949)
    static let accent2 = Color(red: 0.545, green: 0.361, blue: 0.965)
    static let ok = Color(red: 0.35, green: 0.86, blue: 0.55)
    static let warn = Color(red: 1.0, green: 0.72, blue: 0.30)
    static let bad = Color(red: 1.0, green: 0.42, blue: 0.47)
    static let danger = Color(red: 1.0, green: 0.42, blue: 0.47)
    static let card = Color.white.opacity(0.06)
    static let cardInner = Color.white.opacity(0.045)
    static let stroke = Color.white.opacity(0.12)

    static func font(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .system(size: size, weight: weight, design: .rounded)
    }
}

extension Color {
    init(hex: String) {
        let h = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var v: UInt64 = 0
        Scanner(string: h).scanHexInt64(&v)
        if h.count == 6 {
            self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
        } else {
            self.init(red: 0.545, green: 0.486, blue: 1)
        }
    }
}

let productColors: [String: Color] = [
    "Gestion": Color(red: 0.35, green: 0.42, blue: 0.96),
    "Rank": Color(red: 0.38, green: 0.80, blue: 0.72),
    "Coin": Color(red: 0.55, green: 0.42, blue: 0.95),
    "Dmall": Color(red: 0.95, green: 0.45, blue: 0.62),
    "Sanction": Color(red: 0.94, green: 0.38, blue: 0.38),
    "Rappel": Color(red: 0.92, green: 0.64, blue: 0.30),
    "Cadeau": Color(red: 0.92, green: 0.50, blue: 0.30),
    "Tickets": Color(red: 0.35, green: 0.70, blue: 0.88),
    "TempVoice": Color(red: 0.32, green: 0.74, blue: 0.56),
    "Soutien": Color(red: 0.62, green: 0.45, blue: 0.90),
    "Secure": Color(red: 0.45, green: 0.56, blue: 0.92),
    "IA": Color(red: 0.62, green: 0.40, blue: 0.90),
    "messages": Color(red: 0.345, green: 0.396, blue: 0.949),
    "manager": Color(red: 0.604, green: 0.294, blue: 0.863),
    "files": Color(red: 0.043, green: 0.518, blue: 0.776),
    "team": Color(red: 0.443, green: 0.443, blue: 0.478),
]

func productColor(_ p: String) -> Color {
    productColors[p] ?? Color(red: 0.45, green: 0.41, blue: 0.93)
}

// MARK: - Petits éléments d'interface

enum Tone {
    case ok, warn, bad, muted, accent

    var color: Color {
        switch self {
        case .ok: return Theme.ok
        case .warn: return Theme.warn
        case .bad: return Theme.bad
        case .muted: return Theme.muted
        case .accent: return Theme.accent
        }
    }
}

struct AuroraBackground: View {
    var body: some View {
        ZStack {
            Theme.bg
            RadialGradient(colors: [Color(red: 0.29, green: 0.22, blue: 0.72).opacity(0.55), .clear],
                           center: UnitPoint(x: 0.12, y: 0.08), startRadius: 0, endRadius: 460)
            RadialGradient(colors: [Color(red: 0.14, green: 0.44, blue: 0.55).opacity(0.50), .clear],
                           center: UnitPoint(x: 0.92, y: 0.88), startRadius: 0, endRadius: 460)
        }
        .ignoresSafeArea()
    }
}

struct Card<Content: View>: View {
    let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        content
            .padding(15)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
    }
}

struct PageScroll<Content: View>: View {
    let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) { content }
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .padding(.bottom, 36)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
    }
}

struct Pill: View {
    let text: String
    var tone: Tone = .muted
    var body: some View {
        Text(text)
            .font(Theme.font(11.5, .bold))
            .foregroundColor(tone.color)
            .lineLimit(1)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(tone.color.opacity(0.16), in: Capsule())
            .overlay(Capsule().strokeBorder(tone.color.opacity(0.45), lineWidth: 1))
    }
}

struct StatePill: View {
    let state: String
    var body: some View {
        let info = stateInfo(state)
        Pill(text: info.0, tone: info.1)
    }
}

struct SectionTitle: View {
    let text: String
    var body: some View {
        Text(text)
            .font(Theme.font(13, .bold))
            .foregroundColor(Theme.text2)
            .textCase(.uppercase)
            .kerning(0.6)
            .padding(.horizontal, 4)
            .padding(.top, 6)
    }
}

struct RowSep: View {
    var body: some View {
        Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1).padding(.vertical, 2)
    }
}

struct BotBadge: View {
    let product: String
    var avatar: String? = nil
    var size: CGFloat = 40
    var dim: Bool = false

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).fill(color.opacity(0.30))
            if let u = avatar, u.hasPrefix("http"), let link = URL(string: u) {
                AsyncImage(url: link) { phase in
                    if let img = phase.image { img.resizable().scaledToFill() } else { letter }
                }
            } else {
                letter
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).strokeBorder(color.opacity(0.65), lineWidth: 1))
        .opacity(dim ? 0.55 : 1)
    }

    private var letter: some View {
        Text(String(product.first ?? "?").uppercased())
            .font(.system(size: size * 0.42, weight: .bold, design: .rounded))
            .foregroundColor(.white)
    }

    private var color: Color { productColor(product) }
}

struct CircleAvatar: View {
    let name: String
    var avatar: String? = nil
    var size: CGFloat = 36
    var tint: Color = Theme.accent

    var body: some View {
        ZStack {
            Circle().fill(tint.opacity(0.30))
            if let u = avatar, u.hasPrefix("http"), let link = URL(string: u) {
                AsyncImage(url: link) { phase in
                    if let img = phase.image { img.resizable().scaledToFill() } else { letter }
                }
            } else {
                letter
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(tint.opacity(0.6), lineWidth: 1))
    }

    private var letter: some View {
        Text(String(name.first ?? "?").uppercased())
            .font(.system(size: size * 0.42, weight: .bold, design: .rounded))
            .foregroundColor(.white)
    }
}

struct StatTile: View {
    let title: String
    let value: String
    var sub: String = ""
    var tone: Tone = .accent

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(Theme.font(12.5, .semibold))
                .foregroundColor(Theme.muted)
                .lineLimit(1)
            Text(value)
                .font(Theme.font(21, .bold))
                .foregroundColor(Theme.text)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if !sub.isEmpty {
                Text(sub)
                    .font(Theme.font(12, .medium))
                    .foregroundColor(tone.color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
    }
}

struct LoadingCard: View {
    var body: some View {
        HStack {
            Spacer()
            ProgressView().tint(Theme.text)
            Spacer()
        }
        .padding(.vertical, 28)
    }
}

struct HintCard: View {
    let icon: String
    let text: String
    var body: some View {
        Card {
            HStack(spacing: 11) {
                Image(systemName: icon)
                    .font(.system(size: 17, weight: .medium))
                    .foregroundColor(Theme.muted)
                    .frame(width: 24)
                Text(text)
                    .font(Theme.font(14, .medium))
                    .foregroundColor(Theme.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

struct ErrorBox: View {
    let message: String
    let retry: () -> Void
    @EnvironmentObject var manager: Manager
    @State private var open = false
    var body: some View {
        let parts = splitError(message)
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text(parts.0)
                    .font(Theme.font(14, .medium))
                    .foregroundColor(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                if !parts.1.isEmpty {
                    HStack(spacing: 8) {
                        Button(open ? "Masquer les détails" : "Voir les détails") { open.toggle() }.buttonStyle(SoftButtonStyle())
                        Button("Copier") { manager.copy(message) }.buttonStyle(SoftButtonStyle())
                    }
                    if open { detailText(parts.1) }
                }
                Button("Réessayer") { retry() }.buttonStyle(SoftButtonStyle())
            }
        }
    }
}

/// Un message d'erreur qui ne bloque rien : texte lisible, détails techniques et bouton Copier.
struct ErrorNotice: View {
    let text: String
    @EnvironmentObject var manager: Manager
    @State private var open = false
    var body: some View {
        let parts = splitError(text)
        Card {
            VStack(alignment: .leading, spacing: 9) {
                Text(parts.0)
                    .font(Theme.font(14, .medium))
                    .foregroundColor(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                if !parts.1.isEmpty {
                    HStack(spacing: 8) {
                        Button(open ? "Masquer les détails" : "Voir les détails") { open.toggle() }.buttonStyle(SoftButtonStyle())
                        Button("Copier") { manager.copy(text) }.buttonStyle(SoftButtonStyle())
                    }
                    if open { detailText(parts.1) }
                }
            }
        }
    }
}

/// Le bloc monospace des détails techniques d'une erreur.
func detailText(_ detail: String) -> some View {
    Text(detail)
        .font(.system(size: 11.5, weight: .regular, design: .monospaced))
        .foregroundColor(Theme.text2)
        .fixedSize(horizontal: false, vertical: true)
        .textSelection(.enabled)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
}

struct KeyValue: View {
    let key: String
    let value: String
    var tone: Tone = .muted
    var body: some View {
        HStack(alignment: .top) {
            Text(key).font(Theme.font(13, .medium)).foregroundColor(Theme.muted)
            Spacer(minLength: 10)
            Text(value)
                .font(Theme.font(13.5, .semibold))
                .foregroundColor(tone == .muted ? Theme.text : tone.color)
                .multilineTextAlignment(.trailing)
        }
    }
}

// MARK: - Boutons et champs

struct PrimaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(15, .semibold))
            .foregroundColor(.white)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(minHeight: 42)
            .background(
                LinearGradient(colors: [Theme.accent, Theme.accent2], startPoint: .topLeading, endPoint: .bottomTrailing),
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}

struct SoftButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(14.5, .semibold))
            .foregroundColor(Theme.text)
            .padding(.horizontal, 13)
            .padding(.vertical, 9)
            .frame(minHeight: 40)
            .background(Color.white.opacity(configuration.isPressed ? 0.15 : 0.08), in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
    }
}

struct DangerButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(14.5, .semibold))
            .foregroundColor(Theme.danger)
            .padding(.horizontal, 13)
            .padding(.vertical, 9)
            .frame(minHeight: 40)
            .background(Theme.danger.opacity(configuration.isPressed ? 0.28 : 0.16), in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Theme.danger.opacity(0.45), lineWidth: 1))
    }
}

struct DarkFieldModifier: ViewModifier {
    var disabled: Bool = false
    func body(content: Content) -> some View {
        content
            .font(Theme.font(15.5, .medium))
            .foregroundColor(Theme.text)
            .padding(.horizontal, 12)
            .padding(.vertical, 11)
            .background(Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
            .opacity(disabled ? 0.55 : 1)
    }
}

extension View {
    func darkField(disabled: Bool = false) -> some View { modifier(DarkFieldModifier(disabled: disabled)) }
}

func fieldLabel(_ text: String) -> some View {
    Text(text)
        .font(Theme.font(13.5, .semibold))
        .foregroundColor(Theme.text2)
        .fixedSize(horizontal: false, vertical: true)
}

func fieldHelp(_ text: String) -> some View {
    Group {
        if !text.isEmpty {
            Text(text)
                .font(Theme.font(12, .regular))
                .foregroundColor(Theme.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Réglages de l'appli, stockage

enum AppInfo {
    static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    }
}

enum Keychain {
    private static let service = "fr.glowbots.app"

    static func read(_ account: String) -> String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        let st = SecItemCopyMatching(q as CFDictionary, &out)
        guard st == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func write(_ account: String, _ value: String) {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(q as CFDictionary)
        guard !value.isEmpty, let d = value.data(using: .utf8) else { return }
        var add = q
        add[kSecValueData as String] = d
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }
}

func randomBase64URL(_ bytes: Int) -> String {
    var data = Data(count: bytes)
    let ok = data.withUnsafeMutableBytes { buf -> Int32 in
        guard let p = buf.baseAddress else { return -1 }
        return SecRandomCopyBytes(kSecRandomDefault, bytes, p)
    }
    if ok != 0 { data = Data((0..<bytes).map { _ in UInt8.random(in: 0...255) }) }
    return base64URL(data)
}

func base64URL(_ data: Data) -> String {
    data.base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
}

// MARK: - Pages (menu)

struct PageInfo: Identifiable {
    let id: String
    let title: String
    let icon: String
}

let allPages: [PageInfo] = [
    PageInfo(id: "overview", title: "Accueil", icon: "house.fill"),
    PageInfo(id: "bots", title: "Bots", icon: "cpu"),
    PageInfo(id: "servers", title: "Serveurs", icon: "server.rack"),
    PageInfo(id: "messages", title: "Messages", icon: "square.and.pencil"),
    PageInfo(id: "live", title: "En direct", icon: "dot.radiowaves.left.and.right"),
    PageInfo(id: "monitor", title: "Performances", icon: "waveform.path.ecg"),
    PageInfo(id: "errors", title: "Erreurs", icon: "exclamationmark.triangle.fill"),
    PageInfo(id: "audit", title: "Historique", icon: "clock.fill"),
    PageInfo(id: "sales", title: "Ventes", icon: "eurosign.circle.fill"),
    PageInfo(id: "manager", title: "Manager", icon: "shippingbox.fill"),
    PageInfo(id: "blacklist", title: "Blacklist", icon: "nosign"),
    PageInfo(id: "tickets", title: "Tickets", icon: "ticket.fill"),
    PageInfo(id: "files", title: "Fichiers", icon: "folder.fill"),
    PageInfo(id: "team", title: "Équipe", icon: "person.2.fill"),
    PageInfo(id: "account", title: "Mon compte", icon: "person.crop.circle.fill"),
    PageInfo(id: "app", title: "Réglages de l'appli", icon: "gearshape.fill"),
]

func pageTitle(_ id: String) -> String {
    allPages.first(where: { $0.id == id })?.title ?? "Accueil"
}
