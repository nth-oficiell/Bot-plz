import SafariServices
import UIKit
import WebKit

/// Le panneau Glow Bots dans une fenêtre d'app : même adresse et même session que sur le site.
final class PanelViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let panel: String
    private let onAddress: () -> Void
    private var webView: WKWebView!
    private var header: UIView!
    private var errorView: UIView!
    private var gearButton: UIButton!

    init(panel: String, onAddress: @escaping () -> Void) {
        self.panel = panel
        self.onAddress = onAddress
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) n'est pas utilisé") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.background
        buildHeader()
        buildWebView()
        buildErrorView()
        loadPanel()
    }

    // MARK: - Barre du haut

    private func buildHeader() {
        header = UIView()
        header.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(header)

        let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
        blur.translatesAutoresizingMaskIntoConstraints = false
        header.addSubview(blur)

        let line = UIView()
        line.translatesAutoresizingMaskIntoConstraints = false
        line.backgroundColor = UIColor(white: 1, alpha: 0.09)
        header.addSubview(line)

        let logo = UIImageView(image: UIImage(named: "Logo"))
        logo.translatesAutoresizingMaskIntoConstraints = false
        logo.contentMode = .scaleAspectFit
        logo.layer.cornerRadius = 7
        logo.layer.cornerCurve = .continuous
        logo.clipsToBounds = true
        header.addSubview(logo)

        let title = UILabel()
        title.translatesAutoresizingMaskIntoConstraints = false
        title.text = "Glow Bots"
        title.font = Theme.font(20, .bold)
        title.textColor = Theme.text
        header.addSubview(title)

        gearButton = UIButton(type: .system)
        gearButton.translatesAutoresizingMaskIntoConstraints = false
        gearButton.setImage(UIImage(systemName: "gearshape", withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold)), for: .normal)
        gearButton.tintColor = Theme.text
        gearButton.accessibilityLabel = "Menu"
        gearButton.showsMenuAsPrimaryAction = true
        gearButton.menu = makeMenu()
        header.addSubview(gearButton)

        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo: view.topAnchor),
            header.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            header.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            header.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 46),

            blur.topAnchor.constraint(equalTo: header.topAnchor),
            blur.leadingAnchor.constraint(equalTo: header.leadingAnchor),
            blur.trailingAnchor.constraint(equalTo: header.trailingAnchor),
            blur.bottomAnchor.constraint(equalTo: header.bottomAnchor),

            line.leadingAnchor.constraint(equalTo: header.leadingAnchor),
            line.trailingAnchor.constraint(equalTo: header.trailingAnchor),
            line.bottomAnchor.constraint(equalTo: header.bottomAnchor),
            line.heightAnchor.constraint(equalToConstant: 0.5),

            gearButton.trailingAnchor.constraint(equalTo: header.trailingAnchor, constant: -6),
            gearButton.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            gearButton.widthAnchor.constraint(equalToConstant: 46),
            gearButton.heightAnchor.constraint(equalToConstant: 46),

            logo.leadingAnchor.constraint(equalTo: header.leadingAnchor, constant: 16),
            logo.widthAnchor.constraint(equalToConstant: 27),
            logo.heightAnchor.constraint(equalToConstant: 27),
            logo.centerYAnchor.constraint(equalTo: gearButton.centerYAnchor),

            title.leadingAnchor.constraint(equalTo: logo.trailingAnchor, constant: 9),
            title.centerYAnchor.constraint(equalTo: gearButton.centerYAnchor),
            title.trailingAnchor.constraint(lessThanOrEqualTo: gearButton.leadingAnchor, constant: -8),
        ])
    }

    private func makeMenu() -> UIMenu {
        let refresh = UIAction(title: "Actualiser", image: UIImage(systemName: "arrow.clockwise")) { [weak self] _ in
            self?.actualiser()
        }
        let home = UIAction(title: "Accueil du panneau", image: UIImage(systemName: "house")) { [weak self] _ in
            self?.loadPanel()
        }
        let address = UIAction(title: "Adresse du manager", image: UIImage(systemName: "network")) { [weak self] _ in
            self?.onAddress()
        }
        let logout = UIAction(title: "Se déconnecter", image: UIImage(systemName: "square.and.arrow.right"), attributes: .destructive) { [weak self] _ in
            self?.askLogout()
        }
        return UIMenu(children: [refresh, home, address, UIMenu(options: .displayInline, children: [logout])])
    }

    // MARK: - Le panneau

    private func buildWebView() {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.backgroundColor = Theme.background
        webView.backgroundColor = Theme.background
        webView.isOpaque = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: header.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
        ])
    }

    private func buildErrorView() {
        errorView = UIView()
        errorView.translatesAutoresizingMaskIntoConstraints = false
        errorView.backgroundColor = Theme.background
        errorView.isHidden = true
        view.addSubview(errorView)
        NSLayoutConstraint.activate([
            errorView.topAnchor.constraint(equalTo: webView.topAnchor),
            errorView.leadingAnchor.constraint(equalTo: webView.leadingAnchor),
            errorView.trailingAnchor.constraint(equalTo: webView.trailingAnchor),
            errorView.bottomAnchor.constraint(equalTo: webView.bottomAnchor),
        ])

        let icon = UIImageView(image: UIImage(systemName: "wifi.exclamationmark", withConfiguration: UIImage.SymbolConfiguration(pointSize: 38, weight: .regular)))
        icon.translatesAutoresizingMaskIntoConstraints = false
        icon.tintColor = Theme.muted
        icon.contentMode = .scaleAspectFit

        let title = UILabel()
        title.translatesAutoresizingMaskIntoConstraints = false
        title.text = "Le manager ne répond pas"
        title.font = Theme.font(22, .bold)
        title.textColor = Theme.text
        title.textAlignment = .center
        title.numberOfLines = 0

        let text = UILabel()
        text.translatesAutoresizingMaskIntoConstraints = false
        text.text = "Vérifie ta connexion, ou l’adresse du manager."
        text.font = Theme.font(15, .regular)
        text.textColor = Theme.text2
        text.textAlignment = .center
        text.numberOfLines = 0

        let retry = GradientButton()
        retry.translatesAutoresizingMaskIntoConstraints = false
        retry.setTitle("Réessayer", for: .normal)
        retry.addTarget(self, action: #selector(retryTapped), for: .touchUpInside)

        let change = UIButton(type: .system)
        change.translatesAutoresizingMaskIntoConstraints = false
        change.setTitle("Changer d’adresse", for: .normal)
        change.setTitleColor(Theme.text, for: .normal)
        change.titleLabel?.font = Theme.font(16, .semibold)
        change.addTarget(self, action: #selector(changeTapped), for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [icon, title, text, retry, change])
        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 12
        stack.setCustomSpacing(16, after: text)
        stack.setCustomSpacing(6, after: retry)
        errorView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: errorView.centerYAnchor, constant: -16),
            stack.centerXAnchor.constraint(equalTo: errorView.centerXAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: errorView.leadingAnchor, constant: 28),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: errorView.trailingAnchor, constant: -28),
            icon.heightAnchor.constraint(equalToConstant: 46),
            retry.widthAnchor.constraint(equalToConstant: 230),
            change.heightAnchor.constraint(equalToConstant: 44),
        ])
    }

    private func loadPanel() {
        hideError()
        guard let url = URL(string: panel + "/") else { return }
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadRevalidatingCacheData
        webView.load(request)
    }

    private func actualiser() {
        if errorView.isHidden, webView.url != nil {
            webView.reload()
        } else {
            loadPanel()
        }
    }

    private func askLogout() {
        let alert = UIAlertController(title: "Se déconnecter", message: "Fermer la session Discord dans le panneau ?", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Annuler", style: .cancel))
        alert.addAction(UIAlertAction(title: "Se déconnecter", style: .destructive) { [weak self] _ in
            guard let self = self, let url = URL(string: self.panel + "/auth/logout") else { return }
            self.hideError()
            self.webView.load(URLRequest(url: url))
        })
        present(alert, animated: true)
    }

    @objc private func retryTapped() {
        loadPanel()
    }

    @objc private func changeTapped() {
        onAddress()
    }

    private func showError() {
        errorView.isHidden = false
    }

    private func hideError() {
        errorView.isHidden = true
    }

    private func handle(_ error: Error) {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && (ns.code == 102 || ns.code == 101) { return }
        // Un lien externe refusé (mailto:, discord:, etc.) n'est pas une panne du manager.
        if let url = ns.userInfo[NSURLErrorFailingURLErrorKey] as? URL,
           let scheme = url.scheme?.lowercased(), scheme != "http" && scheme != "https" { return }
        showError()
    }

    private func openExternally(_ url: URL) {
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "http" || scheme == "https" {
            present(SFSafariViewController(url: url), animated: true)
        } else if UIApplication.shared.canOpenURL(url) {
            UIApplication.shared.open(url)
        }
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        hideError()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        hideError()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handle(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handle(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loadPanel()
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url {
            let scheme = url.scheme?.lowercased() ?? ""
            if !["http", "https", "about", "data", "blob", "javascript"].contains(scheme) {
                openExternally(url)
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    // MARK: - WKUIDelegate

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            openExternally(url)
        }
        return nil
    }
}
