import Foundation

/// L'adresse du manager est intégrée à l'appli et ne se change pas.
enum PanelAddress {
    static let parDefaut = "http://195.123.189.238:25646"

    /// L'adresse à montrer dans l'interface (sans « http:// »).
    static func display(_ panel: String) -> String {
        if panel.hasPrefix("http://") { return String(panel.dropFirst("http://".count)) }
        return panel
    }
}
