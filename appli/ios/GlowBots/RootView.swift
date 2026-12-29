import SwiftUI
import UIKit

struct RootView: View {
    @EnvironmentObject var manager: Manager

    var body: some View {
        ZStack {
            switch manager.gate {
            case .loading:
                GateLoadingView()
            case .lost(let message, let detail):
                LostView(message: message, detail: detail)
            case .login:
                LoginView()
            case .ready:
                ShellView()
            }
            if let t = manager.toastMessage {
                VStack {
                    Spacer()
                    ToastView(info: t)
                        .padding(.horizontal, 18)
                        .padding(.bottom, 24)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
        }
        .preferredColorScheme(.dark)
        .task { await manager.start() }
        .alert(item: $manager.confirm) { c in
            Alert(
                title: Text(c.title),
                message: c.message.isEmpty ? nil : Text(c.message),
                primaryButton: c.danger ? .destructive(Text(c.label)) { c.run() } : .default(Text(c.label)) { c.run() },
                secondaryButton: .cancel(Text("Annuler"))
            )
        }
        .sheet(item: $manager.prompt) { p in
            PromptSheet(request: p).environmentObject(manager)
        }
    }
}

struct ToastView: View {
    let info: ToastInfo
    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: info.bad ? "exclamationmark.circle.fill" : "checkmark.circle.fill")
                .font(.system(size: 17, weight: .semibold))
                .foregroundColor(info.bad ? Theme.bad : Theme.ok)
            Text(info.text)
                .font(Theme.font(14, .semibold))
                .foregroundColor(Theme.text)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 12)
        .background(Color(red: 0.10, green: 0.09, blue: 0.18).opacity(0.97), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(info.bad ? Theme.bad.opacity(0.5) : Theme.stroke, lineWidth: 1))
        .shadow(color: .black.opacity(0.4), radius: 16, y: 6)
    }
}

struct LogoView: View {
    var size: CGFloat = 86
    var body: some View {
        Image("Logo")
            .resizable()
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: size * 0.26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: size * 0.26, style: .continuous).strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
    }
}

struct GateLoadingView: View {
    var body: some View {
        ZStack {
            AuroraBackground()
            VStack(spacing: 16) {
                LogoView()
                ProgressView().tint(.white)
                Text("Connexion au manager…")
                    .font(Theme.font(15, .medium))
                    .foregroundColor(Theme.text2)
            }
        }
    }
}

struct LoginView: View {
    @EnvironmentObject var manager: Manager

    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollView {
                VStack(spacing: 14) {
                    LogoView(size: 92).padding(.top, 64)
                    Text(manager.brandName)
                        .font(Theme.font(32, .bold))
                        .foregroundColor(Theme.text)
                    Text("Gère tes bots Discord depuis ton iPhone.")
                        .font(Theme.font(15.5, .medium))
                        .foregroundColor(Theme.text2)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                    Card {
                        VStack(alignment: .leading, spacing: 12) {
                            if manager.loginBusy {
                                HStack(spacing: 10) {
                                    ProgressView().tint(.white)
                                    Text("Termine la connexion Discord dans le navigateur, puis reviens ici.")
                                        .font(Theme.font(14, .medium))
                                        .foregroundColor(Theme.text2)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                HStack(spacing: 10) {
                                    Button("Recommencer") { manager.restartLogin() }.buttonStyle(SoftButtonStyle())
                                    Button("Annuler") { manager.cancelLogin() }.buttonStyle(SoftButtonStyle())
                                }
                            } else {
                                Button("Se connecter avec Discord") { manager.beginLogin() }
                                    .buttonStyle(PrimaryButtonStyle())
                                    .frame(maxWidth: .infinity)
                                    .disabled(!manager.canLogin)
                                    .opacity(manager.canLogin ? 1 : 0.5)
                                if manager.canLogin {
                                    Text("Discord s’ouvre directement dans le navigateur, sans passer par l’adresse IP du manager. Après « Autoriser », la page GitHub du manager renvoie vers l’appli, qui se connecte toute seule.")
                                        .font(Theme.font(13, .regular))
                                        .foregroundColor(Theme.muted)
                                        .fixedSize(horizontal: false, vertical: true)
                                } else {
                                    Text("La connexion Discord n’est pas disponible sur ce manager (identifiant d’application introuvable).")
                                        .font(Theme.font(13, .regular))
                                        .foregroundColor(Theme.muted)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            if !manager.loginError.isEmpty {
                                Text(manager.loginError)
                                    .font(Theme.font(13.5, .medium))
                                    .foregroundColor(Theme.danger)
                                    .fixedSize(horizontal: false, vertical: true)
                                if !manager.loginDetail.isEmpty {
                                    DetailsPanel(title: "Voir les détails", detail: manager.loginError + "\n\n" + manager.loginDetail)
                                }
                            }
                            RowSep()
                            DiagPanel()
                        }
                    }
                    .padding(.horizontal, 22)
                    .padding(.top, 10)
                    Text(manager.panelDisplay)
                        .font(Theme.font(12.5, .medium))
                        .foregroundColor(Color.white.opacity(0.38))
                        .padding(.top, 4)
                }
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
                .padding(.bottom, 30)
            }
        }
    }
}

struct LostView: View {
    @EnvironmentObject var manager: Manager
    let message: String
    let detail: String
    @State private var showAddress = false
    @State private var address = ""
    @State private var error = ""
    @State private var busy = false

    private var report: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        f.dateFormat = "dd/MM/yyyy HH:mm:ss"
        var lines = ["Glow Bots \(AppInfo.version) · iOS \(UIDevice.current.systemVersion) · \(UIDevice.current.model)",
                     "Heure : \(f.string(from: Date()))",
                     "Adresse du manager : \(manager.panelDisplay)",
                     "Erreur : \(message)"]
        if !detail.isEmpty { lines.append(detail) }
        if let d = manager.diag {
            lines.append("— Test de connexion —")
            lines.append(d.text)
        }
        return lines.joined(separator: "\n")
    }

    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollView {
                VStack(spacing: 14) {
                    Image(systemName: "wifi.exclamationmark")
                        .font(.system(size: 40, weight: .regular))
                        .foregroundColor(Theme.muted)
                        .padding(.top, 46)
                    Text("Le manager ne répond pas")
                        .font(Theme.font(22, .bold))
                        .foregroundColor(Theme.text)
                        .multilineTextAlignment(.center)
                    Text(message)
                        .font(Theme.font(14.5, .regular))
                        .foregroundColor(Theme.text2)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Réessayer") {
                        Task {
                            busy = true
                            await manager.retryBoot()
                            busy = false
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(busy)
                    Text(manager.panelDisplay)
                        .font(Theme.font(12.5, .medium))
                        .foregroundColor(Color.white.opacity(0.38))
                    Card {
                        VStack(alignment: .leading, spacing: 11) {
                            Text("Qu’est-ce qui bloque ?")
                                .font(Theme.font(15, .bold))
                                .foregroundColor(Theme.text)
                            Text("Teste la connexion, puis copie le rapport complet et envoie-le moi.")
                                .font(Theme.font(13, .regular))
                                .foregroundColor(Theme.muted)
                                .fixedSize(horizontal: false, vertical: true)
                            DiagPanel()
                            if !detail.isEmpty {
                                DetailsPanel(title: "Voir les détails de l’erreur", detail: detail)
                            }
                            Button("Copier le rapport complet") { manager.copy(report) }
                                .buttonStyle(SoftButtonStyle())
                        }
                    }
                    Button(showAddress ? "Fermer" : "Changer d’adresse") {
                        address = PanelAddress.display(manager.panel)
                        error = ""
                        showAddress.toggle()
                    }
                    .buttonStyle(SoftButtonStyle())
                    if showAddress {
                        Card {
                            VStack(alignment: .leading, spacing: 10) {
                                fieldLabel("Adresse du manager")
                                TextField("", text: $address, prompt: Text("1.2.3.4:3000").foregroundColor(Theme.muted))
                                    .darkField()
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                    .keyboardType(.URL)
                                if !error.isEmpty {
                                    Text(error)
                                        .font(Theme.font(13, .medium))
                                        .foregroundColor(Theme.danger)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                Button(busy ? "Vérification…" : "Ouvrir ce manager") {
                                    Task {
                                        busy = true
                                        error = await manager.changePanel(address) ?? ""
                                        busy = false
                                    }
                                }
                                .buttonStyle(PrimaryButtonStyle())
                                .disabled(busy)
                            }
                        }
                    }
                }
                .padding(.horizontal, 22)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
                .padding(.bottom, 30)
            }
        }
    }
}

struct PromptSheet: View {
    let request: PromptRequest
    @EnvironmentObject var manager: Manager
    @Environment(\.dismiss) private var dismiss
    @State private var text: String

    init(request: PromptRequest) {
        self.request = request
        _text = State(initialValue: request.initial)
    }

    private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ZStack {
            AuroraBackground()
            VStack(alignment: .leading, spacing: 14) {
                Text(request.title)
                    .font(Theme.font(21, .bold))
                    .foregroundColor(Theme.text)
                if !request.message.isEmpty {
                    Text(request.message)
                        .font(Theme.font(14, .regular))
                        .foregroundColor(Theme.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Group {
                    if request.secure {
                        SecureField("", text: $text, prompt: Text(request.placeholder).foregroundColor(Theme.muted))
                    } else {
                        TextField("", text: $text, prompt: Text(request.placeholder).foregroundColor(Theme.muted))
                    }
                }
                .darkField()
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                HStack(spacing: 10) {
                    Button("Annuler") { dismiss() }.buttonStyle(SoftButtonStyle())
                    Button(request.confirmLabel) {
                        let value = trimmed
                        dismiss()
                        request.run(value)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(trimmed.isEmpty)
                    .opacity(trimmed.isEmpty ? 0.5 : 1)
                }
            }
            .padding(22)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
        }
        .presentationDetents([.medium])
        .presentationDragIndicator(.visible)
    }
}

/// Détails techniques d'une erreur, à ouvrir ou à copier.
struct DetailsPanel: View {
    let title: String
    let detail: String
    @EnvironmentObject var manager: Manager
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Button(open ? "Masquer les détails" : title) { open.toggle() }
                    .buttonStyle(SoftButtonStyle())
                Button("Copier") { manager.copy(detail) }
                    .buttonStyle(SoftButtonStyle())
            }
            if open { detailText(detail) }
        }
    }
}

/// Teste la connexion au manager et montre un rapport lisible (bouton « Tester la connexion »).
struct DiagPanel: View {
    @EnvironmentObject var manager: Manager

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Button(manager.diagBusy ? "Test en cours…" : "Tester la connexion") {
                Task { await manager.diagnose() }
            }
            .buttonStyle(SoftButtonStyle())
            .disabled(manager.diagBusy)
            if let d = manager.diag {
                Text(d.ok ? "Le manager répond correctement." : "Le test a échoué.")
                    .font(Theme.font(13.5, .semibold))
                    .foregroundColor(d.ok ? Theme.ok : Theme.danger)
                detailText(d.text)
                Button("Copier le rapport") { manager.copy(d.text) }
                    .buttonStyle(SoftButtonStyle())
            }
        }
    }
}

struct ActivityView: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

// MARK: - Coquille : la pile d'écrans et le menu

struct ShellView: View {
    @EnvironmentObject var manager: Manager

    var body: some View {
        NavigationStack(path: $manager.path) {
            HomePage()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .page(let id):
                        PageHost(id: id)
                    case .bot(let id):
                        BotPage(id: id)
                    }
                }
        }
        .tint(Theme.text)
    }
}

struct PageHost: View {
    let id: String

    var body: some View {
        switch id {
        case "bots": BotsPage()
        case "servers": ServersPage()
        case "messages": MessagesPage()
        case "live": LivePage()
        case "monitor": MonitorPage()
        case "errors": ErrorsPage()
        case "audit": AuditPage()
        case "sales": SalesPage()
        case "manager": ManagerPage()
        case "blacklist": BlacklistPage()
        case "tickets": TicketsPage()
        case "files": FilesPage()
        case "team": TeamPage()
        case "account": AccountPage()
        case "app": AppSettingsPage()
        default: HomePage()
        }
    }
}

struct AppToolbar: ViewModifier {
    let title: String
    @EnvironmentObject var manager: Manager
    @State private var menu = false

    func body(content: Content) -> some View {
        content
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Color(red: 0.055, green: 0.051, blue: 0.102), for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button { menu = true } label: {
                        Image(systemName: "line.3.horizontal")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundColor(Theme.text)
                    }
                    .accessibilityLabel("Menu")
                }
            }
            .sheet(isPresented: $menu) {
                MenuSheet().environmentObject(manager)
            }
    }
}

extension View {
    func appToolbar(_ title: String) -> some View { modifier(AppToolbar(title: title)) }
}

struct MenuSheet: View {
    @EnvironmentObject var manager: Manager
    @Environment(\.dismiss) private var dismiss

    private var manage: [PageInfo] {
        [allPages[0], PageInfo(id: "bots", title: manager.isOwner ? (manager.isClientMode ? "Mes bots" : "Tous les bots") : "Mes bots", icon: "cpu"),
         PageInfo(id: "servers", title: "Serveurs", icon: "server.rack"),
         PageInfo(id: "messages", title: "Messages", icon: "square.and.pencil")]
    }
    private var watch: [PageInfo] {
        allPages.filter { $0.id == "live" || $0.id == "monitor" || $0.id == "errors" || $0.id == "audit" }
            .filter { $0.id != "live" || manager.isOwner }
    }
    private var owner: [PageInfo] {
        allPages.filter { $0.id == "sales" || $0.id == "manager" || $0.id == "blacklist" || $0.id == "tickets" || $0.id == "files" || $0.id == "team" }
            .filter { item in
                switch item.id {
                case "sales": return manager.can("sales")
                case "blacklist": return manager.can("blacklist")
                case "tickets": return manager.can("tickets")
                case "files": return manager.can("files")
                case "manager", "team": return manager.isOwner
                default: return false
                }
            }
    }
    private var mine: [PageInfo] {
        allPages.filter { $0.id == "account" || $0.id == "app" }
    }

    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 12) {
                        CircleAvatar(name: manager.userName, avatar: manager.userAvatar, size: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(manager.userName)
                                .font(Theme.font(18, .bold))
                                .foregroundColor(Theme.text)
                            HStack(spacing: 6) {
                                Text(manager.roleLabel)
                                    .font(Theme.font(12.5, .semibold))
                                    .foregroundColor(Theme.text2)
                                if let ms = manager.pingMs {
                                    Text("· \(ms) ms")
                                        .font(Theme.font(12.5, .medium))
                                        .foregroundColor(Theme.muted)
                                }
                            }
                        }
                        Spacer()
                        Button { dismiss() } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundColor(Theme.text2)
                                .frame(width: 34, height: 34)
                                .background(Color.white.opacity(0.08), in: Circle())
                        }
                        .accessibilityLabel("Fermer")
                    }
                    .padding(.top, 8)
                    group("Gérer", items: manage)
                    group("Surveiller", items: watch)
                    if !owner.isEmpty { group(manager.isOwner ? "Owner" : "Gestion", items: owner) }
                    group("Moi", items: mine)
                }
                .padding(18)
                .frame(maxWidth: 620)
                .frame(maxWidth: .infinity)
            }
        }
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder
    private func group(_ title: String, items: [PageInfo]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle(text: title)
                Card {
                    VStack(spacing: 4) {
                        ForEach(items) { item in
                            Button {
                                dismiss()
                                Task {
                                    try? await Task.sleep(nanoseconds: 220_000_000)
                                    manager.go(.page(item.id))
                                }
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: item.icon)
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundColor(.white)
                                        .frame(width: 34, height: 34)
                                        .background(productColor(item.id).opacity(0.55), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                                    Text(item.title)
                                        .font(Theme.font(15.5, .semibold))
                                        .foregroundColor(Theme.text)
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundColor(Theme.muted)
                                }
                                .padding(.vertical, 7)
                                .padding(.horizontal, 4)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }
}
