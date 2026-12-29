import UIKit
import SwiftUI

@MainActor
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let root = RootView().environmentObject(Manager.shared)
        let host = UIHostingController(rootView: root)
        host.view.backgroundColor = UIColor(red: 0.055, green: 0.051, blue: 0.102, alpha: 1)
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.rootViewController = host
        w.makeKeyAndVisible()
        window = w
        return true
    }
}
