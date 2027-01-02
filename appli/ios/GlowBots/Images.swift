import SwiftUI
import UIKit
import PhotosUI

// MARK: - Préparation des photos et bannières (comme l'appli PC : appli/source/src/ui/images.rs)

/// Prépare une image choisie dans Photos pour le manager.
/// - GIF de 2 Mo ou moins (hors bannière) : envoyé tel quel.
/// - Bannière : redimensionnée pour tenir dans 1360 px, JPEG qualité 90.
/// - Photo : recadrée en carré au centre, 512 px maximum, PNG.
enum ImagePrepResult {
    case success(String)
    case failure(String)
}

func prepareImageData(_ data: Data, banner: Bool) -> ImagePrepResult {
    let mb = 1024 * 1024
    let isGif = data.count >= 6 && data.prefix(4) == Data([0x47, 0x49, 0x46, 0x38])
    if isGif && !banner {
        if data.count <= 2 * mb { return .success("data:image/gif;base64," + data.base64EncodedString()) }
        return .failure("Ce GIF est trop lourd : 2 Mo maximum.")
    }
    guard let source = UIImage(data: data) else {
        return .failure("Choisis une photo au format PNG, JPG, GIF ou WebP.")
    }
    let image = uprightImage(source)
    let w = image.size.width
    let h = image.size.height
    guard w >= 1, h >= 1 else { return .failure("Impossible de lire cette image.") }
    let maxRaw = 3 * mb
    let fmt = UIGraphicsImageRendererFormat()
    fmt.scale = 1
    fmt.opaque = false
    if banner {
        let k = min(1, 1360 / max(w, h))
        let size = CGSize(width: max(1, (w * k).rounded()), height: max(1, (h * k).rounded()))
        let out = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let jpg = out.jpegData(compressionQuality: 0.9), jpg.count <= maxRaw else {
            return .failure("Cette bannière est trop lourde après préparation. Choisis-en une autre.")
        }
        return .success("data:image/jpeg;base64," + jpg.base64EncodedString())
    }
    let side = min(w, h)
    let target = min(512, side)
    let square = CGRect(x: (w - side) / 2, y: (h - side) / 2, width: side, height: side)
    let size = CGSize(width: target, height: target)
    let out = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in
        image.draw(in: CGRect(x: -square.origin.x, y: -square.origin.y, width: w, height: h))
    }
    if let png = out.pngData(), png.count <= maxRaw {
        return .success("data:image/png;base64," + png.base64EncodedString())
    }
    guard let jpg = out.jpegData(compressionQuality: 0.88), jpg.count <= maxRaw else {
        return .failure("Cette photo est trop lourde après préparation. Choisis-en une autre.")
    }
    return .success("data:image/jpeg;base64," + jpg.base64EncodedString())
}

/// Redessine l'image à l'endroit, en pixels (échelle 1), pour retirer l'orientation de l'appareil photo.
private func uprightImage(_ image: UIImage) -> UIImage {
    let pxW = (image.size.width * image.scale).rounded()
    let pxH = (image.size.height * image.scale).rounded()
    if image.imageOrientation == .up && image.scale == 1 && image.size.width == pxW && image.size.height == pxH {
        return image
    }
    let fmt = UIGraphicsImageRendererFormat()
    fmt.scale = 1
    fmt.opaque = false
    let size = CGSize(width: max(1, pxW), height: max(1, pxH))
    return UIGraphicsImageRenderer(size: size, format: fmt).image { _ in
        image.draw(in: CGRect(origin: .zero, size: size))
    }
}

// MARK: - Champ image (photo de profil, bannière)

struct ImageField: View {
    let field: JSON
    @Binding var value: Any
    @EnvironmentObject var manager: Manager
    @State private var item: PhotosPickerItem?
    @State private var loading = false

    private var banner: Bool { jstr(field["shape"]) == "banner" }
    private var readOnly: Bool { jbool(field["readOnly"]) }
    private var current: String { jstr(value) }
    private var help: String {
        if readOnly {
            let l = jstr(field["lockHint"])
            return l.isEmpty ? "Réservé aux owners." : l
        }
        let h = jstr(field["hint"])
        if banner { return h.isEmpty ? "Bannière : l’image est redimensionnée pour tenir (1360 px maximum)." : h }
        return h.isEmpty ? "Photo : l’image est recadrée en carré au centre (512 px maximum)." : h
    }

    private var dataImage: UIImage? {
        guard current.hasPrefix("data:image/"), let comma = current.firstIndex(of: ",") else { return nil }
        let b64 = String(current[current.index(after: comma)...])
        guard let d = Data(base64Encoded: b64) else { return nil }
        return UIImage(data: d)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            fieldLabel(jstr(field["label"]))
            HStack(alignment: .center, spacing: 12) {
                preview
                if !readOnly {
                    PhotosPicker(selection: $item, matching: .images, photoLibrary: .shared()) {
                        HStack(spacing: 7) {
                            if loading {
                                ProgressView().tint(Theme.text)
                            } else {
                                Image(systemName: "photo.on.rectangle")
                                    .font(.system(size: 15, weight: .semibold))
                            }
                            Text(loading ? "Préparation…" : (current.isEmpty ? "Choisir une image" : "Changer l’image"))
                        }
                        .font(Theme.font(14.5, .semibold))
                        .foregroundColor(Theme.text)
                        .padding(.horizontal, 13)
                        .padding(.vertical, 9)
                        .frame(minHeight: 40)
                        .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 13, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                    }
                    .disabled(loading)
                }
            }
            fieldHelp(help)
        }
        .onChange(of: item) { newItem in
            guard let newItem = newItem else { return }
            Task { await pick(newItem) }
        }
    }

    @ViewBuilder
    private var preview: some View {
        if banner {
            previewImage
                .frame(maxWidth: 210)
                .frame(height: 78)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
        } else {
            previewImage
                .frame(width: 78, height: 78)
                .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.stroke, lineWidth: 1))
        }
    }

    @ViewBuilder
    private var previewImage: some View {
        if let img = dataImage {
            Image(uiImage: img).resizable().scaledToFill()
        } else if current.hasPrefix("http"), let url = URL(string: current) {
            AsyncImage(url: url) { phase in
                if let img = phase.image { img.resizable().scaledToFill() } else { placeholder }
            }
        } else {
            placeholder
        }
    }

    private var placeholder: some View {
        ZStack {
            Color.white.opacity(0.07)
            VStack(spacing: 5) {
                Image(systemName: banner ? "photo" : "person.crop.circle")
                    .font(.system(size: 21, weight: .regular))
                    .foregroundColor(Theme.muted)
                if banner {
                    Text("Aucune image")
                        .font(Theme.font(11, .medium))
                        .foregroundColor(Theme.muted)
                }
            }
        }
    }

    private func pick(_ picked: PhotosPickerItem) async {
        loading = true
        defer { loading = false }
        do {
            guard let data = try await picked.loadTransferable(type: Data.self) else {
                manager.toast("Impossible de lire cette photo. Réessaie.", bad: true)
                item = nil
                return
            }
            switch prepareImageData(data, banner: banner) {
            case .success(let url):
                value = url
                item = nil
                manager.toast("Image prête : enregistre les réglages.")
            case .failure(let message):
                item = nil
                manager.toast(message, bad: true)
            }
        } catch {
            item = nil
            let ns = error as NSError
            manager.toast("Impossible de lire cette photo (\(ns.code)). Réessaie.", bad: true)
        }
    }
}
