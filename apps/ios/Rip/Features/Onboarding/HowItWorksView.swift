import SwiftUI

/// Step 4: what Wildcard is, in five swipeable pages (system page view and dots).
/// The last onboarding step; the same view opens from Profile ("How it works").
/// The art is the app's own pieces: pack faces, the rip stage, the proof row.
struct HowItWorksView: View {
    enum Presentation { case onboarding, sheet }

    var presentation: Presentation = .onboarding
    /// Onboarding: mark it complete and enter the app. Sheet: dismiss.
    var onFinish: () async -> Void

    @Environment(AppModel.self) private var app
    @State private var page = Demo.explainerPage.map { min(max($0, 0), HowItWorksView.pageCount - 1) } ?? 0
    @State private var finishing = false
    @State private var showFairness = false

    struct Page: Identifiable {
        let id: Int
        let title: String
        let body: String
        let art: Art
    }
    enum Art { case packs, rip, verified, choices, fair }

    /// The explainer's pages, worded for what the packs hold ("bottle", "watch", or "item" across several categories).
    static func pages(_ noun: Noun) -> [Page] {
        [
            Page(id: 0, title: "Pick a pack", body: "Rip a pack. Keep the hit. Ship it home.", art: .packs),
            Page(id: 1, title: "Rip it open", body: "Each rip pulls one \(noun.one) by the pack's odds.", art: .rip),
            Page(id: 2, title: "Keep, sell back, or ship", body: "Keep it, sell it back for instant credit, or ship it home.", art: .choices),
            Page(id: 3, title: "Brand new", body: "Every \(noun.one) is new, from a US retailer.", art: .verified),
            Page(id: 4, title: "Provable Odds", body: "Every pull is locked before you pay. Check it yourself.", art: .fair),
        ]
    }
    static let pageCount = 5
    private var pages: [Page] { Self.pages(app.noun) }

    private var isLast: Bool { page == Self.pageCount - 1 }

    var body: some View {
        TabView(selection: $page) {
            ForEach(pages) { p in
                PageView(page: p, isCurrent: page == p.id, onFairness: { showFairness = true })
                    .tag(p.id)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .always))
        .indexViewStyle(.page(backgroundDisplayMode: .never))
        .background(Theme.background)
        .brandNavigationTitle("How it works")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if presentation == .sheet {
                SheetDismissItem(role: .info) { Task { await onFinish() } }
            }
        }
        .onboardingFooter {
            HStack(spacing: 12) {
                if presentation == .onboarding && !isLast {
                    Button("Skip") { Task { await finish() } }
                        .buttonStyle(.secondary)
                        .disabled(finishing)
                }
                Button(isLast ? (presentation == .onboarding ? "Start ripping" : "Got it") : "Next") {
                    if isLast { Task { await finish() } } else { withAnimation(Motion.standard) { page += 1 } }
                }
                .buttonStyle(.primary(loading: finishing))
                .disabled(finishing)
            }
        }
        .hapticFeedback(.selection, trigger: page)
        .sheet(isPresented: $showFairness) { FairnessInfoSheet(fairness: app.fairness) }
    }

    private func finish() async {
        guard !finishing else { return }
        finishing = true
        await onFinish()
        finishing = false
    }
}

// MARK: - Page

private struct PageView: View {
    let page: HowItWorksView.Page
    /// The page on screen. The rip art only plays while it is.
    let isCurrent: Bool
    let onFairness: () -> Void

    var body: some View {
        GeometryReader { geo in
            // Art takes what the words leave; at the largest text sizes it shrinks, never the words.
            let side = min(geo.size.width - 48, geo.size.height * 0.48)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    art
                        // An illustration, hidden from VoiceOver; the page text carries the words.
                        .dynamicTypeSize(.large)
                        .frame(width: side, height: side)
                        .frame(maxWidth: .infinity)
                        .accessibilityHidden(true)
                    Text(page.title)
                        .brandDisplay(30, relativeTo: .largeTitle)
                        .foregroundStyle(Theme.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 24)
                        .accessibilityAddTraits(.isHeader)
                    Text(page.body)
                        .font(.ripBody)
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 10)
                    if page.art == .fair {
                        Button("Details", systemImage: "checkmark.shield", action: onFairness)
                            .buttonStyle(.secondaryCompact)
                            .padding(.top, 14)
                    }
                }
                .padding(.horizontal, Theme.margin)
                .padding(.top, 8)
                .padding(.bottom, 56) // room for the page dots
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    @ViewBuilder private var art: some View {
        switch page.art {
        case .packs: PacksArt()
        case .rip: RipArt(playing: isCurrent)
        case .verified: ReceiptArt()
        case .choices: ChoicesArt()
        case .fair: FairArt()
        }
    }
}

// MARK: - Art (existing pieces, arranged)

/// Three packs standing together, the best one in front, with well-known bottles on them.
private struct PacksArt: View {
    var body: some View {
        GeometryReader { geo in
            let w = min(geo.size.width * 0.37, geo.size.height * 0.66)
            ZStack(alignment: .bottom) {
                PackArt(name: "Jack", tier: "starter", best: [ModelNamed("dior-sauvage-edt-100")])
                    .frame(width: w * 0.86).offset(x: -w * 0.86)
                PackArt(name: "King", tier: "core", best: [ModelNamed("parfums-de-marly-layton-edp-75")])
                    .frame(width: w * 0.86).offset(x: w * 0.86)
                PackArt(name: "Ace", tier: "elite", best: [ModelNamed("creed-absolu-aventus-edp-100")], sheen: .idle(delay: 0))
                    .frame(width: w).offset(y: geo.size.height * 0.03)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }
}

/// The real vault opening, small and on a loop: mines, blast, the bottle inside. Quicker than
/// the real thing and silent (no haptics). It starts over each time the page comes into view.
private struct RipArt: View {
    let playing: Bool

    /// The same bottle as the web's (VaultLoop.tsx), built here from its model's name.
    private static let bottle = ItemCard(
        id: "how-it-works-aventus", categoryId: "fragrances", title: "Creed Absolu Aventus EDP 100 ml",
        subtitle: "Eau de Parfum · 100 ml", badges: [],
        facts: [
            ItemFact(label: "Brand", value: "Creed"), ItemFact(label: "Fragrance", value: "Absolu Aventus"),
            ItemFact(label: "Concentration", value: "Eau de Parfum"), ItemFact(label: "Size", value: "100 ml"),
            ItemFact(label: "Family", value: "Woody"),
        ],
        imageUrl: ModelNamed("creed-absolu-aventus-edp-100").imageUrl, fmvCents: Cents(49_500),
        displayInfo: ItemDisplay(brand: "Creed", name: "Absolu Aventus", detail: "Eau de Parfum · 100 ml", highlight: nil, scale: 0.9, heightCm: 13,
                                 art: ItemArt(kind: ItemArt.bottle, hints: ["seed": .string("Creed|Absolu Aventus"), "family": .string("woody"), "fill": .number(1), "travel": .flag(false)]))
    )

    var body: some View {
        GeometryReader { geo in
            let s = geo.size.width
            ZStack {
                Theme.stage
                if playing {
                    VaultOpeningView(item: Self.bottle, rarity: .legendary, standalone: false, haptics: false, pace: 0.7, loops: true, caption: false)
                        .transition(.opacity)
                }
            }
            .frame(width: s, height: s)
            .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.stageHairline) }
        }
    }
}

/// What a bottle is, on the guilloche used for certificates. No authenticity claim: we don't
/// inspect bottles (web: HowItWorks.tsx ReceiptArt).
private struct ReceiptArt: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label {
                Text("Every pull").foregroundStyle(Theme.textPrimary)
            } icon: {
                Image(systemName: "shippingbox.fill").foregroundStyle(Theme.textPrimary)
            }
            .font(.ripHeadline)
            Hairline()
            LabeledContent("Condition", value: "New")
            LabeledContent("Ships from", value: "US retailer")
        }
        .font(.ripSubheadline)
        .foregroundStyle(Theme.textSecondary)
        .padding(20)
        .background {
            GuillocheRosette(loops: 11, layers: 9, inner: 0.3, amplitude: 0.16)
                .stroke(Theme.hairlineStrong, lineWidth: 0.6)
                .padding(-40)
        }
        .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .background(Theme.surface, in: .rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.hairline) }
        .frame(maxHeight: .infinity)
    }
}

/// The three things you can do with a pull.
private struct ChoicesArt: View {
    /// One icon column for all three rows (the symbols differ in width), scaling with the text.
    @ScaledMetric(relativeTo: .subheadline) private var iconWidth: CGFloat = 28

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            // Plain white icons (minimal; web: HowItWorks.tsx).
            choice("Keep", "Stored in your collection", "cabinet.fill", Theme.textPrimary)
            Hairline()
            choice("Sell back", "Instant credit", "arrow.uturn.backward.circle.fill", Theme.textPrimary)
            Hairline()
            choice("Ship it", "Sent to your door", "shippingbox.fill", Theme.textPrimary)
        }
        .padding(20)
        .background(Theme.surface, in: .rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.hairline) }
        .frame(maxHeight: .infinity)
    }

    private func choice(_ title: String, _ detail: String, _ icon: String, _ tint: Color) -> some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                Text(detail).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            }
        } icon: {
            Image(systemName: icon).font(.system(size: 22)).foregroundStyle(tint)
                .frame(width: iconWidth)
        }
    }
}

/// The commitment you see before every pull, as the pack page shows it.
private struct FairArt: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label {
                Text("Locked before you pay").foregroundStyle(Theme.textPrimary)
            } icon: {
                Image(systemName: "checkmark.shield.fill").foregroundStyle(Theme.positive)
            }
            .font(.ripHeadline)
            // Signed in: the real commitment for their next pull. Signed out: an example.
            if let f = app.fairness {
                ProofRow(label: "Your next pull hash", value: f.serverSeedHash)
            } else {
                ProofRow(label: "Example hash", value: FairnessVerifier.sha256Hex("wildcard-how-it-works"))
            }
        }
        .padding(20)
        .background(Theme.surface, in: .rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.hairline) }
        .frame(maxHeight: .infinity)
    }
}
