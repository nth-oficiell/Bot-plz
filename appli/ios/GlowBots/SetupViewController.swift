import UIKit

/// L'écran d'entrée : l'adresse du manager, vérifiée comme dans l'appli Windows.
final class SetupViewController: UIViewController, UITextFieldDelegate {
    private let initial: String
    private let canCancel: Bool
    private let onDone: (String) -> Void
    private let onCancel: () -> Void

    private let scrollView = UIScrollView()
    private let field = UITextField()
    private let fieldBox = UIView()
    private let errorLabel = UILabel()
    private let button = GradientButton()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var session: URLSession?
    private var checking = false

    init(initial: String, canCancel: Bool, onDone: @escaping (String) -> Void, onCancel: @escaping () -> Void) {
        self.initial = initial
        self.canCancel = canCancel
        self.onDone = onDone
        self.onCancel = onCancel
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) n'est pas utilisé") }

    deinit {
        session?.invalidateAndCancel()
        NotificationCenter.default.removeObserver(self)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.background
        let aurora = AuroraBackgroundView()
        aurora.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(aurora)
        NSLayoutConstraint.activate([
            aurora.topAnchor.constraint(equalTo: view.topAnchor),
            aurora.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            aurora.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            aurora.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        buildBackButton()
        buildForm()
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    }

    private func buildBackButton() {
        guard canCancel else { return }
        var config = UIButton.Configuration.plain()
        config.title = "Retour"
        config.image = UIImage(systemName: "chevron.left", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold))
        config.imagePadding = 2
        config.baseForegroundColor = Theme.text
        config.contentInsets = NSDirectionalEdgeInsets(top: 10, leading: 10, bottom: 10, trailing: 12)
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
            var out = incoming
            out.font = Theme.font(16, .semibold)
            return out
        }
        let back = UIButton(configuration: config)
        back.translatesAutoresizingMaskIntoConstraints = false
        back.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        view.addSubview(back)
        NSLayoutConstraint.activate([
            back.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 2),
            back.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 8),
        ])
    }

    private func buildForm() {
        scrollView.translatesAutoresizingMaskIntoConstraints = false
        scrollView.alwaysBounceVertical = true
        scrollView.keyboardDismissMode = .interactive
        scrollView.showsVerticalScrollIndicator = false
        view.addSubview(scrollView)

        let content = UIView()
        content.translatesAutoresizingMaskIntoConstraints = false
        scrollView.addSubview(content)

        let stack = UIStackView()
        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .vertical
        stack.alignment = .fill
        stack.spacing = 0
        content.addSubview(stack)

        NSLayoutConstraint.activate([
            scrollView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scrollView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scrollView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scrollView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            content.topAnchor.constraint(equalTo: scrollView.contentLayoutGuide.topAnchor),
            content.leadingAnchor.constraint(equalTo: scrollView.contentLayoutGuide.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: scrollView.contentLayoutGuide.trailingAnchor),
            content.bottomAnchor.constraint(equalTo: scrollView.contentLayoutGuide.bottomAnchor),
            content.widthAnchor.constraint(equalTo: scrollView.frameLayoutGuide.widthAnchor),
            content.heightAnchor.constraint(greaterThanOrEqualTo: scrollView.frameLayoutGuide.heightAnchor),
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 22),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -22),
            stack.topAnchor.constraint(greaterThanOrEqualTo: content.topAnchor, constant: canCancel ? 56 : 24),
            stack.bottomAnchor.constraint(lessThanOrEqualTo: content.bottomAnchor, constant: -24),
        ])
        let center = stack.centerYAnchor.constraint(equalTo: content.centerYAnchor, constant: -12)
        center.priority = UILayoutPriority(750)
        center.isActive = true

        // Logo
        let logo = UIImageView(image: UIImage(named: "Logo"))
        logo.translatesAutoresizingMaskIntoConstraints = false
        logo.contentMode = .scaleAspectFit
        logo.layer.cornerRadius = 22
        logo.layer.cornerCurve = .continuous
        logo.clipsToBounds = true
        logo.layer.borderWidth = 1
        logo.layer.borderColor = UIColor(white: 1, alpha: 0.16).cgColor
        let logoWrap = UIView()
        logoWrap.translatesAutoresizingMaskIntoConstraints = false
        logoWrap.addSubview(logo)
        NSLayoutConstraint.activate([
            logo.widthAnchor.constraint(equalToConstant: 88),
            logo.heightAnchor.constraint(equalToConstant: 88),
            logo.centerXAnchor.constraint(equalTo: logoWrap.centerXAnchor),
            logo.topAnchor.constraint(equalTo: logoWrap.topAnchor),
            logo.bottomAnchor.constraint(equalTo: logoWrap.bottomAnchor),
        ])

        let title = UILabel()
        title.translatesAutoresizingMaskIntoConstraints = false
        title.text = "Glow Bots"
        title.font = Theme.font(34, .bold)
        title.textColor = Theme.text
        title.textAlignment = .center

        let subtitle = UILabel()
        subtitle.translatesAutoresizingMaskIntoConstraints = false
        subtitle.text = "Gère tes bots Discord depuis ton iPhone."
        subtitle.font = Theme.font(16, .medium)
        subtitle.textColor = Theme.text2
        subtitle.textAlignment = .center
        subtitle.numberOfLines = 0

        // Carte en verre
        let card = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
        card.translatesAutoresizingMaskIntoConstraints = false
        card.layer.cornerRadius = 22
        card.layer.cornerCurve = .continuous
        card.layer.borderWidth = 1
        card.layer.borderColor = Theme.stroke.cgColor
        card.clipsToBounds = true

        let cardStack = UIStackView()
        cardStack.translatesAutoresizingMaskIntoConstraints = false
        cardStack.axis = .vertical
        cardStack.alignment = .fill
        cardStack.spacing = 10
        card.contentView.addSubview(cardStack)
        NSLayoutConstraint.activate([
            cardStack.topAnchor.constraint(equalTo: card.contentView.topAnchor, constant: 18),
            cardStack.leadingAnchor.constraint(equalTo: card.contentView.leadingAnchor, constant: 18),
            cardStack.trailingAnchor.constraint(equalTo: card.contentView.trailingAnchor, constant: -18),
            cardStack.bottomAnchor.constraint(equalTo: card.contentView.bottomAnchor, constant: -18),
        ])

        let label = UILabel()
        label.translatesAutoresizingMaskIntoConstraints = false
        label.text = "Adresse du manager"
        label.font = Theme.font(13, .semibold)
        label.textColor = Theme.text2

        fieldBox.translatesAutoresizingMaskIntoConstraints = false
        fieldBox.backgroundColor = Theme.fill
        fieldBox.layer.cornerRadius = 14
        fieldBox.layer.cornerCurve = .continuous
        fieldBox.layer.borderWidth = 1
        fieldBox.layer.borderColor = Theme.stroke.cgColor
        fieldBox.heightAnchor.constraint(equalToConstant: 52).isActive = true

        field.translatesAutoresizingMaskIntoConstraints = false
        field.text = PanelAddress.display(initial)
        field.textColor = Theme.text
        field.tintColor = Theme.accent
        field.font = Theme.font(17, .medium)
        field.keyboardType = .URL
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.spellCheckingType = .no
        field.smartQuotesType = .no
        field.smartDashesType = .no
        field.returnKeyType = .go
        field.clearButtonMode = .whileEditing
        field.textContentType = .URL
        field.attributedPlaceholder = NSAttributedString(string: "1.2.3.4:3000", attributes: [.foregroundColor: Theme.muted])
        field.delegate = self
        field.addTarget(self, action: #selector(editingChanged), for: .editingChanged)
        fieldBox.addSubview(field)
        NSLayoutConstraint.activate([
            field.leadingAnchor.constraint(equalTo: fieldBox.leadingAnchor, constant: 14),
            field.trailingAnchor.constraint(equalTo: fieldBox.trailingAnchor, constant: -10),
            field.topAnchor.constraint(equalTo: fieldBox.topAnchor),
            field.bottomAnchor.constraint(equalTo: fieldBox.bottomAnchor),
        ])

        errorLabel.translatesAutoresizingMaskIntoConstraints = false
        errorLabel.font = Theme.font(13.5, .medium)
        errorLabel.textColor = Theme.danger
        errorLabel.numberOfLines = 0
        errorLabel.isHidden = true

        button.translatesAutoresizingMaskIntoConstraints = false
        button.setTitle("Ouvrir le panneau", for: .normal)
        button.addTarget(self, action: #selector(submit), for: .touchUpInside)

        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.color = .white
        spinner.hidesWhenStopped = true
        button.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: button.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: button.centerYAnchor),
        ])

        let hint = UILabel()
        hint.translatesAutoresizingMaskIntoConstraints = false
        hint.text = "Ensuite, connecte-toi avec Discord dans le panneau."
        hint.font = Theme.font(13, .regular)
        hint.textColor = Theme.muted
        hint.textAlignment = .center
        hint.numberOfLines = 0

        cardStack.addArrangedSubview(label)
        cardStack.addArrangedSubview(fieldBox)
        cardStack.addArrangedSubview(errorLabel)
        cardStack.addArrangedSubview(button)
        cardStack.addArrangedSubview(hint)
        cardStack.setCustomSpacing(8, after: label)
        cardStack.setCustomSpacing(12, after: button)

        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let foot = UILabel()
        foot.translatesAutoresizingMaskIntoConstraints = false
        foot.text = version.isEmpty ? "Glow Bots" : "Glow Bots \(version)"
        foot.font = Theme.font(12.5, .medium)
        foot.textColor = UIColor(white: 1, alpha: 0.38)
        foot.textAlignment = .center

        stack.addArrangedSubview(logoWrap)
        stack.setCustomSpacing(16, after: logoWrap)
        stack.addArrangedSubview(title)
        stack.setCustomSpacing(6, after: title)
        stack.addArrangedSubview(subtitle)
        stack.setCustomSpacing(26, after: subtitle)
        stack.addArrangedSubview(card)
        stack.setCustomSpacing(20, after: card)
        stack.addArrangedSubview(foot)

        let tap = UITapGestureRecognizer(target: self, action: #selector(dismissKeyboard))
        tap.cancelsTouchesInView = false
        scrollView.addGestureRecognizer(tap)
    }

    @objc private func dismissKeyboard() {
        view.endEditing(true)
    }

    @objc private func cancelTapped() {
        session?.invalidateAndCancel()
        session = nil
        onCancel()
    }

    @objc private func editingChanged() {
        if !errorLabel.isHidden { errorLabel.isHidden = true }
    }

    @objc private func submit() {
        guard !checking else { return }
        view.endEditing(true)
        let raw = field.text ?? ""
        guard let panel = PanelAddress.clean(raw), let url = URL(string: panel + "/api/state") else {
            showError("Cette adresse n’est pas bonne. Exemple : 1.2.3.4:3000")
            return
        }
        errorLabel.isHidden = true
        setChecking(true)

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 12
        config.timeoutIntervalForResource = 15
        config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        let session = URLSession(configuration: config)
        self.session = session
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("GlowBots-iOS", forHTTPHeaderField: "User-Agent")
        session.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.session?.finishTasksAndInvalidate()
                self.session = nil
                self.setChecking(false)
                guard self.view.window != nil else { return }
                if error == nil,
                   let http = response as? HTTPURLResponse, http.statusCode == 200,
                   let data = data,
                   let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   json["brand"] is String {
                    self.onDone(panel)
                } else {
                    self.showError("Le manager Glow Bots ne répond pas à cette adresse.")
                }
            }
        }.resume()
    }

    private func setChecking(_ on: Bool) {
        checking = on
        field.isEnabled = !on
        button.isEnabled = !on
        if on {
            button.setTitle("", for: .normal)
            spinner.startAnimating()
        } else {
            spinner.stopAnimating()
            button.setTitle("Ouvrir le panneau", for: .normal)
        }
    }

    private func showError(_ text: String) {
        errorLabel.text = text
        errorLabel.isHidden = false
        UINotificationFeedbackGenerator().notificationOccurred(.error)
    }

    @objc private func keyboardChanged(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let inView = view.convert(frame, from: nil)
        let overlap = max(0, view.bounds.maxY - inView.minY)
        scrollView.contentInset.bottom = overlap
        scrollView.verticalScrollIndicatorInsets.bottom = overlap
    }

    // MARK: - UITextFieldDelegate

    func textFieldDidBeginEditing(_ textField: UITextField) {
        fieldBox.layer.borderColor = Theme.accent.withAlphaComponent(0.85).cgColor
    }

    func textFieldDidEndEditing(_ textField: UITextField) {
        fieldBox.layer.borderColor = Theme.stroke.cgColor
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        submit()
        return true
    }
}
