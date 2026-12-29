import UIKit
import WebKit

/// L'écran d'entrée (adresse du manager) ou le panneau, selon ce qui est enregistré.
final class RootViewController: UIViewController {
    private let defaults = UserDefaults.standard
    private static let panelKey = "panel"
    private var current: UIViewController?
    private var currentPanel: String?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.background
        if let text = defaults.string(forKey: RootViewController.panelKey), let saved = PanelAddress.clean(text) {
            currentPanel = saved
            showPanel(saved)
        } else {
            showSetup(initial: PanelAddress.parDefaut, canCancel: false)
        }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    private func swap(to vc: UIViewController) {
        if let old = current {
            old.willMove(toParent: nil)
            old.view.removeFromSuperview()
            old.removeFromParent()
        }
        addChild(vc)
        vc.view.frame = view.bounds
        vc.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(vc.view)
        vc.didMove(toParent: self)
        current = vc
        setNeedsStatusBarAppearanceUpdate()
    }

    private func showPanel(_ panel: String) {
        currentPanel = panel
        let vc = PanelViewController(panel: panel) { [weak self] in
            guard let self = self else { return }
            self.showSetup(initial: panel, canCancel: true)
        }
        swap(to: vc)
    }

    private func showSetup(initial: String, canCancel: Bool) {
        let vc = SetupViewController(initial: initial, canCancel: canCancel, onDone: { [weak self] panel in
            self?.save(panel)
        }, onCancel: { [weak self] in
            guard let self = self, let panel = self.currentPanel else { return }
            self.showPanel(panel)
        })
        swap(to: vc)
    }

    private func save(_ panel: String) {
        let old = currentPanel
        defaults.set(panel, forKey: RootViewController.panelKey)
        if let old = old, old != panel {
            // Autre manager : la session de l'ancien n'y part pas.
            URLCache.shared.removeAllCachedResponses()
            if let cookies = HTTPCookieStorage.shared.cookies {
                for cookie in cookies { HTTPCookieStorage.shared.deleteCookie(cookie) }
            }
            let store = WKWebsiteDataStore.default()
            store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { [weak self] in
                DispatchQueue.main.async { self?.showPanel(panel) }
            }
        } else {
            showPanel(panel)
        }
    }
}
