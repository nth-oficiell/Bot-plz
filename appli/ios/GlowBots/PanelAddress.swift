import Foundation

/// L'adresse du manager, nettoyée comme dans l'appli Windows :
/// « 1.2.3.4:3000 », « http://… » ou « https://… », sans chemin.
enum PanelAddress {
    static let parDefaut = "http://195.123.189.238:25646"

    static func clean(_ text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return nil }
        var scheme = "http"
        var rest = t
        if let range = t.range(of: "://") {
            let s = t[..<range.lowerBound].lowercased()
            guard s == "http" || s == "https" else { return nil }
            scheme = s
            rest = String(t[range.upperBound...])
        }
        let hostPart = rest.split(whereSeparator: { $0 == "/" || $0 == "?" || $0 == "#" }).first.map(String.init) ?? ""
        guard !hostPart.isEmpty else { return nil }
        var name = hostPart
        var port: Int?
        if let colon = hostPart.lastIndex(of: ":") {
            name = String(hostPart[..<colon])
            let p = String(hostPart[hostPart.index(after: colon)...])
            guard let n = Int(p), n > 0, n <= 65535 else { return nil }
            port = n
        }
        guard !name.isEmpty, name.count <= 253 else { return nil }
        let allowed = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-")
        guard name.allSatisfy({ allowed.contains($0) }) else { return nil }
        guard name.contains(".") || name.lowercased() == "localhost" else { return nil }
        let lower = name.lowercased()
        if let port = port { return "\(scheme)://\(lower):\(port)" }
        return "\(scheme)://\(lower)"
    }

    /// L'adresse à montrer dans le champ (sans « http:// »).
    static func display(_ panel: String) -> String {
        if panel.hasPrefix("http://") { return String(panel.dropFirst("http://".count)) }
        return panel
    }
}
