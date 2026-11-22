import SwiftUI

/// Shipping is open: free for bottles worth $100 or more, $9.99 from the balance otherwise,
/// ground only. The team packs and posts each one and adds tracking (ops CLI).
enum Shipping {
    /// "Fragrance ships by ground only, so we can't ship to Hawaii. Try another address."
    static func blockedLine(_ reason: String?, region: String) -> String {
        (reason.map { "\($0), so we can't ship to \(region)." } ?? "We can't ship this to \(region) yet.") + " Try another address."
    }

    static let isOpen = true
    static let freeFrom = Cents(10_000)
}

/// Ship one bottle: the address the first time (with who it goes to), then the fee and "Ship it".
struct ShipSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let pull: PullView
    var onShipped: (ShipResponse) -> Void

    @State private var quote: ShipQuote?
    @State private var loadError: String?
    @State private var error: String?
    @State private var working = false
    @State private var editingAddress = false
    @State private var key = IdempotencyKey.make("ship")
    @State private var shipped: Shipment?

    var body: some View {
        NavigationStack {
            Group {
                if editingAddress || quote?.blockedReason == .addressRequired {
                    AddressStep(title: "Ship to") { user in
                        app.update(user: user)
                        editingAddress = false
                        Task { await load() }
                    }
                } else if let quote {
                    confirm(quote)
                } else if let loadError {
                    ContentUnavailableView {
                        Label("Couldn't load shipping", systemImage: "shippingbox")
                    } description: {
                        Text(loadError)
                    } actions: {
                        Button("Try again") { Task { await load() } }
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(Theme.background)
            .toolbar {
                if editingAddress, quote?.blockedReason != .addressRequired {
                    BarButtonItem(placement: .topBarLeading, title: "Back") { editingAddress = false }
                } else if shipped == nil {
                    SheetDismissItem(role: .task, disabled: working) { dismiss() }
                }
            }
        }
        // The request is on its way: closing now would leave the rip not knowing it shipped.
        .interactiveDismissDisabled(working)
        .task { await load() }
    }

    private func confirm(_ quote: ShipQuote) -> some View {
        SheetScaffold {
            VStack(spacing: 20) {
                ItemFrontCard(item: pull.item, rarity: pull.rarity).frame(width: 140).padding(.top, 8)
                    .accessibilityHidden(true)
                Text(pull.item.title).font(.ripProductHeadline).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.center)

                if let shipped {
                    VStack(spacing: 8) {
                        Image(systemName: "shippingbox.fill").font(.system(size: 28, weight: .semibold)).foregroundStyle(Theme.positive)
                        Text("On its way soon").font(.ripHeadline).foregroundStyle(Theme.textPrimary)
                        Text("We'll add tracking when it ships. Find it under Profile, Shipments.")
                            .font(.ripFootnote).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
                        Text(shipped.address.oneLine).font(.ripFootnote).foregroundStyle(Theme.textTertiary).multilineTextAlignment(.center)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity)
                    .surfaceCard()
                } else {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Ship to").eyebrow()
                                if let a = quote.address {
                                    Text(a.recipientName ?? "").font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                                    Text(a.oneLine).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                                }
                            }
                            Spacer()
                            Button("Change") { editingAddress = true }
                                .font(.ripSubheadline)
                                .buttonStyle(.textAction)
                                .frame(minWidth: 44)
                                // A 44pt target whose words still line up with "Ship to".
                                .padding(.top, -13)
                        }
                        Hairline()
                        HStack {
                            Text("Shipping").font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                            Spacer()
                            Text(quote.feeCents == .zero ? "Free" : quote.feeCents.formatted)
                                .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                                .foregroundStyle(quote.feeCents == .zero ? Theme.positive : Theme.textPrimary)
                        }
                    }
                    .padding(16)
                    .surfaceCard()

                    Text((quote.feeCents == .zero ? "" : "Paid from your balance. ")
                         + "Free on \(app.noun.many) worth \(Shipping.freeFrom.formattedCompact) or more."
                         + (quote.hazmat == true ? " Ground shipping." : ""))
                        .font(.ripFootnote).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)

                    if quote.blockedReason == .regionBlocked {
                        Label(Shipping.blockedLine(quote.blockedMessage, region: USState.named(quote.address?.region ?? "")),
                              systemImage: "exclamationmark.circle.fill")
                            .font(.ripFootnote).foregroundStyle(Theme.negative)
                    }
                    if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative).multilineTextAlignment(.center) }
                }
            }
            .frame(maxWidth: .infinity)
        } footer: {
            // Pinned at the bottom, where every sheet's action sits.
            if shipped != nil {
                Button("Done") { dismiss() }.buttonStyle(.primary)
            } else {
                Button("Ship it") { Task { await ship(quote) } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || quote.blockedReason != nil)
            }
        }
        .brandNavigationTitle("Ship to me")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func load() async {
        do {
            quote = try await app.api.shipQuote(pullId: pull.id)
            loadError = nil
        } catch {
            loadError = error.localizedDescription
        }
    }

    private func ship(_ quote: ShipQuote) async {
        working = true
        error = nil
        defer { working = false }
        do {
            let res = try await app.api.ship(pullId: pull.id, expectedFee: quote.feeCents, idempotencyKey: key)
            app.apply(balance: res.balanceCents)
            Haptics.shared.success()
            withAnimation(Motion.standard) { shipped = res.shipment }
            onShipped(res)
        } catch let e as APIError {
            Haptics.shared.error()
            if e.isDefiniteRefusal { key = IdempotencyKey.make("ship") }
            switch e.code {
            case "INSUFFICIENT_FUNDS": error = "Shipping is \(quote.feeCents.formatted) and your balance is lower. Add funds first."
            case "PRICE_CHANGED", "ADDRESS_REQUIRED", "SHIP_REGION_BLOCKED":
                error = e.localizedDescription
                await load()
            default: error = e.localizedDescription
            }
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}

/// Every bottle the user asked us to ship, with tracking once it's on its way.
struct ShipmentsView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.selectTab) private var selectTab
    @State private var shipments: [Shipment]?
    @State private var error: String?

    var body: some View {
        List {
            if let shipments {
                if shipments.isEmpty {
                    ContentUnavailableView {
                        Label("No shipments yet", systemImage: "shippingbox")
                    } description: {
                        Text("Ship \(app.noun.withArticle) from your collection.")
                    } actions: {
                        // The next step, not a dead end.
                        Button("Go to collection") { selectTab(.collection) }
                            .buttonStyle(.secondaryCompact)
                            .fixedSize()
                    }
                    .listRowBackground(Color.clear)
                }
                ForEach(shipments) { s in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(status(s)).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                            Spacer()
                            Text(s.createdAt, format: .dateTime.month().day()).font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                        }
                        if let item = s.item {
                            HStack(spacing: 10) {
                                ShipmentThumb(url: item.imageUrl).frame(width: 40, height: 40)
                                Text(item.title).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(2)
                            }
                            .padding(.vertical, 2)
                        }
                        Text(s.address.oneLine).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                        if let tracking = s.trackingNumber {
                            if let url = trackingURL(carrier: s.carrier, number: tracking) {
                                Link("\(s.carrier ?? "Tracking") \(tracking)", destination: url).font(.ripFootnote)
                            } else {
                                Text("\(s.carrier ?? "Tracking") \(tracking)").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                    .listRowBackground(Theme.surface)
                }
            } else if let error {
                Text(error).foregroundStyle(Theme.textSecondary)
            } else {
                ProgressView()
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .brandScreen()
        .toolbar(.hidden, for: .tabBar)
        .brandNavigationTitle("Shipments")
        .refreshable { await load() }
        .task { await load() }
    }

    private func status(_ s: Shipment) -> String {
        switch s.status {
        case .requested: "Getting ready"
        case .shipped: "On its way"
        case .delivered: "Delivered"
        case .canceled: "Canceled"
        }
    }

    private func trackingURL(carrier: String?, number: String) -> URL? {
        let n = number.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? number
        switch carrier?.lowercased() {
        case "ups": return URL(string: "https://www.ups.com/track?tracknum=\(n)")
        case "usps": return URL(string: "https://tools.usps.com/go/TrackConfirmAction?tLabels=\(n)")
        case "fedex": return URL(string: "https://www.fedex.com/fedextrack/?trknbr=\(n)")
        default: return nil
        }
    }

    private func load() async {
        do {
            shipments = try await app.api.shipments()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// The photo of what's in a parcel, on the same dark plate as BottleThumb (a box while it loads or
/// when there is no photo).
private struct ShipmentThumb: View {
    let url: URL?
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            Color(hex: 0x16161A)
            if let image {
                Image(uiImage: image).resizable().interpolation(.high).scaledToFit().padding(.vertical, 4)
            } else {
                Image(systemName: "shippingbox").foregroundStyle(Color.white.opacity(0.35))
            }
        }
        .clipShape(.rect(cornerRadius: 8, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Color.white.opacity(0.08)) }
        .accessibilityHidden(true)
        .task(id: url) {
            guard let url else { return }
            if let hit = ImagePipeline.shared.cached(url) { image = hit; return }
            image = await ImagePipeline.shared.image(for: url)
        }
    }
}
