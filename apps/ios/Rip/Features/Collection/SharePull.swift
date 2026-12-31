import SwiftUI

/// "Share a pull": a card made on the phone (the bottle, its name, rarity and value, the Wildcard
/// mark) handed to the system share sheet, with a link. The link opens the sharer's shelves when
/// they're public, else the packs. Nothing private (no balance, no seed) goes on the card.
struct SharePullButton: View {
    let pull: PullView
    var style: Style = .secondary
    @Environment(AppModel.self) private var app
    @State private var maker = ShareCardMaker()

    enum Style { case secondary, onStage }

    var body: some View {
        Group {
            if let card = maker.card(for: pull) {
                ShareLink(item: card.image, subject: Text(card.title), message: Text(card.message), preview: SharePreview(card.title, image: card.image)) {
                    label
                }
            } else {
                Button {} label: { label }
                    .disabled(true)
            }
        }
        .modifier(SharePullStyle(style: style))
        .task(id: Key(pull: pull.id, still: ItemStills.shared.url(pull.item), offline: Connectivity.shared.offline)) {
            await maker.make(pull, link: SharePullLink.url(for: app.user))
        }
        .accessibilityLabel("Share this pull")
    }

    private struct Key: Equatable {
        let pull: String
        let still: URL?
        let offline: Bool
    }

    private var label: some View {
        Label("Share", systemImage: "square.and.arrow.up")
    }

}

/// Makes the card, and makes it again when the item's still arrives after a gift box had to stand in.
@Observable @MainActor
final class ShareCardMaker {
    struct Card {
        let pullId: String
        let image: Image
        let isGift: Bool
        let title: String
        let message: String
    }

    private var card: Card?

    /// This pull's card, never the last one's.
    func card(for pull: PullView) -> Card? { card?.pullId == pull.id ? card : nil }

    /// Returns when the card is final: the item's still, or the gift box for an item with no model.
    func make(_ pull: PullView, link: URL, stills: ItemStills = .shared, retry: Duration = .seconds(5)) async {
        await stills.settle(pull.item, retry: retry) { picture in
            // Nothing new to draw, and never back from the still to the gift box.
            if card(for: pull) != nil, picture.isGift { return }
            let renderer = ImageRenderer(content: SharePullCard(pull: pull, picture: picture, link: link))
            renderer.scale = 3
            guard let ui = renderer.uiImage else { return }
            let name = [pull.item.display.brand, pull.item.display.name].compactMap { $0 }.joined(separator: " ")
            card = Card(pullId: pull.id, image: Image(uiImage: ui), isGift: picture.isGift, title: name,
                        message: "I pulled \(name) (\(pull.rarity.label)) on Wildcard. \(link.absoluteString)")
        }
    }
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
    let picture: ItemPicture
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

            Image(uiImage: picture.image)
                .resizable()
                .scaledToFit()
                .padding(.vertical, 18)
                .padding(.horizontal, 24)
                .shadow(color: tint.opacity(0.5), radius: 24)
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
                Text("\(pull.item.fmvCents.formatted) retail value · from a \(pull.packName) pack")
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
