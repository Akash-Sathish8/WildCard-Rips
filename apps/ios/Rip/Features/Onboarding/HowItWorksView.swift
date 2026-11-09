import SwiftUI

/// Step 4: what WildCard is, in five swipeable pages (system page view and dots).
/// The last onboarding step; the same view opens from Profile ("How WildCard works").
/// The art is the app's own pieces: pack faces, the rip stage, the proof row.
struct HowItWorksView: View {
    enum Presentation { case onboarding, sheet }

    var presentation: Presentation = .onboarding
    /// Onboarding: mark it complete and enter the app. Sheet: dismiss.
    var onFinish: () async -> Void

    @Environment(AppModel.self) private var app
    @State private var page = Demo.explainerPage.map { min(max($0, 0), HowItWorksView.pages.count - 1) } ?? 0
    @State private var finishing = false
    @State private var showFairness = false

    struct Page: Identifiable {
        let id: Int
        let title: String
        let body: String
        let art: Art
    }
    enum Art { case packs, rip, verified, choices, fair }

    static let pages: [Page] = [
        Page(id: 0, title: "Pick a pack", body: "Real bottles, already in our vault. The odds are shown before you buy.", art: .packs),
        Page(id: 1, title: "Rip it open", body: "Each rip pulls one bottle by those odds. Rarer pulls are worth more.", art: .rip),
        Page(id: 2, title: "Verified real", body: "All perfume is real and authenticated.", art: .verified),
        Page(id: 3, title: "Keep, sell, or ship", body: "Vault it, sell it back for instant credit, or ship it home.", art: .choices),
        Page(id: 4, title: "Provably fair", body: "Every pull is locked before you pay. Check it yourself.", art: .fair),
    ]

    private var isLast: Bool { page == Self.pages.count - 1 }

    var body: some View {
        TabView(selection: $page) {
            ForEach(Self.pages) { p in
                PageView(page: p, onFairness: { showFairness = true })
                    .tag(p.id)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .always))
        .indexViewStyle(.page(backgroundDisplayMode: .never))
        .background(Theme.background)
        .navigationTitle("How it works")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if presentation == .sheet {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { Task { await onFinish() } } }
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
        .sensoryFeedback(.selection, trigger: page)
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
                        .font(.ripProductDisplay)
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
                .padding(.horizontal, 24)
                .padding(.top, 8)
                .padding(.bottom, 56) // room for the page dots
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }

    @ViewBuilder private var art: some View {
        switch page.art {
        case .packs: PacksArt()
        case .rip: RipArt()
        case .verified: ReceiptArt()
        case .choices: ChoicesArt()
        case .fair: FairArt()
        }
    }
}

// MARK: - Art (existing pieces, arranged)

/// Three pack faces, fanned.
private struct PacksArt: View {
    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width * 0.36
            ZStack {
                PackArt(name: "Daily Wear", tier: "starter", price: Cents(2_500))
                    .frame(width: w).rotationEffect(.degrees(-12), anchor: .bottom).offset(x: -geo.size.width * 0.25)
                PackArt(name: "Designer Edit", tier: "core", price: Cents(10_000))
                    .frame(width: w).rotationEffect(.degrees(12), anchor: .bottom).offset(x: geo.size.width * 0.25)
                PackArt(name: "Niche Reserve", tier: "elite", price: Cents(50_000))
                    .frame(width: w).offset(y: -geo.size.height * 0.04)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }
}

/// The rip stage (always dark, like the real one): light rays, a bottle, its rarity.
private struct RipArt: View {
    var body: some View {
        GeometryReader { geo in
            let s = geo.size.width
            ZStack {
                Theme.stage
                LightRays(color: Rarity.legendary.color, intensity: 0.9)
                CatalogBottle(key: "creed-aventus-edp-100", fallback: BottleSpec(silhouette: .orb, cap: .gold, juice: BottleSpec.juice(forFamily: "amber"), smoked: false, fill: 1))
                    .frame(height: s * 0.52)
                    .offset(y: -s * 0.03)
                RarityChip(rarity: .legendary, onStage: true)
                    .offset(y: s * 0.36)
            }
            .frame(width: s, height: s)
            .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.stageHairline) }
        }
    }
}

/// A receipt: the checks an authenticated bottle passed, on the guilloche used for certificates.
private struct ReceiptArt: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label {
                Text("Authenticity receipt").foregroundStyle(Theme.textPrimary)
            } icon: {
                Image(systemName: "checkmark.seal.fill").foregroundStyle(Theme.positive)
            }
            .font(.ripHeadline)
            Hairline()
            LabeledContent("Batch code", value: "Verified")
            LabeledContent("Seal", value: "Intact")
            LabeledContent("Fill level", value: "100%")
            LabeledContent("Authenticated", value: Date.now.formatted(date: .abbreviated, time: .omitted))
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
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            choice("Keep", "Insured in your vault", "archivebox.fill", Rarity.epic.color)
            Hairline()
            choice("Sell back", "Instant credit", "arrow.uturn.backward.circle.fill", Theme.positive)
            Hairline()
            choice("Ship", "Insured delivery", "shippingbox.fill", Theme.gold)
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
        }
    }
}

/// The commitment you see before every pull, as the pack page shows it.
private struct FairArt: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label {
                Text("Locked before you pay").foregroundStyle(Theme.textPrimary)
            } icon: {
                Image(systemName: "checkmark.shield.fill").foregroundStyle(Theme.positive)
            }
            .font(.ripHeadline)
            ProofRow(label: "Next pull hash", value: FairnessVerifier.sha256Hex("wildcard-how-it-works"))
        }
        .padding(20)
        .background(Theme.surface, in: .rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.hairline) }
        .frame(maxHeight: .infinity)
    }
}
