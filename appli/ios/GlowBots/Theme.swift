import UIKit

/// Les couleurs et la police de l'appli, dans l'esprit du panneau et de l'appli Windows.
enum Theme {
    static let background = UIColor(red: 0.055, green: 0.051, blue: 0.102, alpha: 1)
    static let text = UIColor(red: 0.961, green: 0.961, blue: 0.969, alpha: 1)
    static let text2 = UIColor(red: 0.839, green: 0.839, blue: 0.878, alpha: 1)
    static let muted = UIColor(red: 0.639, green: 0.640, blue: 0.690, alpha: 1)
    static let danger = UIColor(red: 1.0, green: 0.42, blue: 0.47, alpha: 1)
    static let accent = UIColor(red: 0.345, green: 0.396, blue: 0.949, alpha: 1)
    static let accent2 = UIColor(red: 0.545, green: 0.361, blue: 0.965, alpha: 1)
    static let fill = UIColor(white: 1, alpha: 0.08)
    static let stroke = UIColor(white: 1, alpha: 0.14)

    /// Police arrondie du système (SF Rounded), pour le même esprit que le site.
    static func font(_ size: CGFloat, _ weight: UIFont.Weight = .regular) -> UIFont {
        let base = UIFont.systemFont(ofSize: size, weight: weight)
        guard let rounded = base.fontDescriptor.withDesign(.rounded) else { return base }
        return UIFont(descriptor: rounded, size: size)
    }
}

/// Le fond « aurore » : violet en haut à gauche, bleu-vert en bas à droite, sur un fond nuit.
final class AuroraBackgroundView: UIView {
    private let violet = CAGradientLayer()
    private let teal = CAGradientLayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = Theme.background
        for layer in [violet, teal] {
            layer.type = .radial
            layer.startPoint = CGPoint(x: 0.5, y: 0.5)
            layer.endPoint = CGPoint(x: 1, y: 1)
            self.layer.addSublayer(layer)
        }
        violet.colors = [
            UIColor(red: 0.29, green: 0.22, blue: 0.72, alpha: 0.85).cgColor,
            UIColor(red: 0.29, green: 0.22, blue: 0.72, alpha: 0.30).cgColor,
            UIColor.clear.cgColor,
        ]
        violet.locations = [0, 0.5, 1]
        teal.colors = [
            UIColor(red: 0.14, green: 0.44, blue: 0.55, alpha: 0.80).cgColor,
            UIColor(red: 0.14, green: 0.44, blue: 0.55, alpha: 0.28).cgColor,
            UIColor.clear.cgColor,
        ]
        teal.locations = [0, 0.5, 1]
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) n'est pas utilisé") }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width
        let h = bounds.height
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        violet.frame = CGRect(x: -w * 0.35, y: -h * 0.20, width: w * 1.15, height: h * 0.95)
        teal.frame = CGRect(x: w * 0.15, y: h * 0.30, width: w * 1.20, height: h * 0.95)
        CATransaction.commit()
    }
}

/// Le bouton principal : dégradé bleu-violet, comme les boutons du site.
final class GradientButton: UIButton {
    private let gradient = CAGradientLayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        gradient.colors = [Theme.accent.cgColor, Theme.accent2.cgColor]
        gradient.startPoint = CGPoint(x: 0, y: 0)
        gradient.endPoint = CGPoint(x: 1, y: 1)
        layer.insertSublayer(gradient, at: 0)
        layer.cornerRadius = 16
        layer.cornerCurve = .continuous
        layer.masksToBounds = true
        setTitleColor(.white, for: .normal)
        titleLabel?.font = Theme.font(17, .semibold)
        heightAnchor.constraint(equalToConstant: 52).isActive = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) n'est pas utilisé") }

    override func layoutSubviews() {
        super.layoutSubviews()
        gradient.frame = bounds
        gradient.cornerRadius = layer.cornerRadius
    }

    override var isHighlighted: Bool {
        didSet { alpha = isHighlighted ? 0.82 : (isEnabled ? 1 : 0.55) }
    }

    override var isEnabled: Bool {
        didSet { alpha = isEnabled ? 1 : 0.55 }
    }
}
