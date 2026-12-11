import SwiftUI

/// "Share a pull": a card made on the phone (the bottle, its name, rarity and value, the Wildcard
/// mark) handed to the system share sheet, with a link. The link opens the sharer's shelves when
/// they're public, else the packs. Nothing private (no balance, no seed) goes on the card.
struct SharePullButton: View {
    let pull: PullView
    var style: Style = .secondary
    @Environment(AppModel.self) private var app
    @State private var card: SharedCard?
    @State private var making = false

    enum Style { case secondary, onStage }

    var body: some View {
        Group {
            if let card {
                ShareLink(item: card.image, subject: Text(card.title), message: Text(card.message), preview: SharePreview(card.title, image: card.image)) {
                    label
                }
            } else {
                Button { Task { await make() } } label: { label }
                    .disabled(making)
            }
        }
        .modifier(SharePullStyle(style: style))
        .task(id: pull.id) { await make() }
        .accessibilityLabel("Share this pull")
    }

    private var label: some View {
        Label("Share", systemImage: "square.and.arrow.up")
    }

    private func make() async {
        guard card == nil, !making else { return }
        making = true
        defer { making = false }
        let photo: UIImage? = if let url = pull.item.imageUrl { await ImagePipeline.shared.image(for: url) } else { nil }
        let link = SharePullLink.url(for: app.user)
        let view = SharePullCard(pull: pull, photo: photo, link: link)
        let renderer = ImageRenderer(content: view)
        renderer.scale = 3
        guard let ui = renderer.uiImage else { return }
        let name = [pull.item.display.brand, pull.item.display.name].compactMap { $0 }.joined(separator: " ")
        card = SharedCard(
            image: Image(uiImage: ui),
            title: name,
            message: "I pulled \(name) (\(pull.rarity.label)) on Wildcard. \(link.absoluteString)"
        )
    }
}

private struct SharedCard {
    let image: Image
    let title: String
    let message: String
}

private struct SharePullStyle: ViewModifier {
    let style: SharePullButton.Style
    func body(content: Content) -> some View {
        switch style {
        case .secondary:
            content.buttonStyle(.secondary)
        case .onStage:
            content
                .font(.ripSubheadline.weight(.semibold))
                .foregroundStyle(Theme.stageText)
                .frame(minHeight: 44)
                .buttonStyle(.plain)
        }
    }
}

enum SharePullLink {
    /// The sharer's public shelves when they have them; otherwise the packs.
    static func url(for user: User?) -> URL {
        if let user, let name = user.username, user.isCollectionPublic { return Links.collector(name) }
        return Links.app.appending(path: "packs")
    }
}

/// The card itself: 1080 x 1350 at 3x (a 4:5 post). Always the dark stage, whatever the look.
struct SharePullCard: View {
    let pull: PullView
    let photo: UIImage?
    let link: URL

    var body: some View {
        let tint = pull.rarity.color
        VStack(spacing: 0) {
            HStack {
                Image("Wordmark")
                    .resizable()
                    .scaledToFit()
                    .frame(height: 22)
                Spacer()
                Text(pull.rarity.label)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(tint)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(tint.opacity(0.16), in: .capsule)
            }
            .padding(.horizontal, 24)
            .padding(.top, 24)

            ZStack {
                if let photo {
                    Image(uiImage: photo)
                        .resizable()
                        .scaledToFit()
                        .padding(.vertical, 18)
                        .shadow(color: tint.opacity(0.5), radius: 24)
                } else {
                    Image(systemName: "sparkles").font(.system(size: 64)).foregroundStyle(tint)
                }
            }
            .frame(maxHeight: .infinity)

            VStack(spacing: 6) {
                if let brand = pull.item.display.brand {
                    Text(brand.uppercased())
                        .font(.system(size: 12, weight: .semibold))
                        .tracking(1.6)
                        .foregroundStyle(Theme.stageSecondary)
                }
                Text(pull.item.display.name)
                    .font(.system(size: 26, weight: .medium))
                    .foregroundStyle(Theme.stageText)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.7)
                Text("\(pull.item.fmvCents.formatted) market value · from a \(pull.packName) pack")
                    .font(.system(size: 13, weight: .medium).monospacedDigit())
                    .foregroundStyle(Theme.stageSecondary)
            }
            .padding(.horizontal, 24)

            Text(link.host() ?? "ripwildcard.com")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(Theme.stageSecondary.opacity(0.7))
                .padding(.top, 18)
                .padding(.bottom, 22)
        }
        .frame(width: 360, height: 450)
        .background {
            ZStack {
                Theme.stage
                // The rarity's light behind the bottle, fading out well before the edges.
                RadialGradient(colors: [tint.opacity(0.42), tint.opacity(0.08), .clear], center: UnitPoint(x: 0.5, y: 0.42), startRadius: 0, endRadius: 200)
                // A neutral light under the item, so a black bottle doesn't sink into the card.
                RadialGradient(colors: [Color.white.opacity(0.14), Color.white.opacity(0)], center: UnitPoint(x: 0.5, y: 0.42), startRadius: 0, endRadius: 150)
            }
        }
        .environment(\.colorScheme, .dark)
    }
}
