import Foundation

/// Demo inventory for the in-memory mock server, loaded from docs/fragrance-catalog.json
/// (bundled into Debug and Beta only), the same file the API seed reads. The value shown is the
/// retail price where the team has entered one, else the older guide price. Our buy cost isn't
/// in this file. Pack weights in the file put each pack near 90% EV on the shown value.
enum MockCatalog {
    enum Concentration: String, Decodable {
        case cologne, edt, edp, parfum, extrait

        var label: String {
            switch self {
            case .cologne: "Eau de Cologne"
            case .edt: "Eau de Toilette"
            case .edp: "Eau de Parfum"
            case .parfum: "Parfum"
            case .extrait: "Extrait de Parfum"
            }
        }

        var abbreviation: String {
            switch self {
            case .cologne: "EDC"
            case .edt: "EDT"
            case .edp: "EDP"
            case .parfum: "Parfum"
            case .extrait: "Extrait"
            }
        }
    }

    enum Condition: String, Decodable {
        case sealed, unboxed, tester
        var label: String { rawValue.capitalized }
    }

    struct Fragrance: Sendable {
        let key: String
        let brand: String
        let name: String
        let conc: Concentration
        let ml: Int
        let condition: Condition
        let family: String
        let fmv: Int64 // cents
        /// Production year of the batch (vintage, discontinued units).
        var year: Int? = nil
        var discontinued = false
        var gender: String? = nil
        /// Year the fragrance line launched.
        var launched: Int? = nil

        /// Same format as the API: "Creed Aventus EDP 250 ml, 2010 batch".
        var title: String {
            let label = name.caseInsensitiveCompare(brand) == .orderedSame ? brand : "\(brand) \(name)"
            let base = "\(label) \(conc.abbreviation) \(ml) ml"
            if discontinued, let year { return "\(base), \(year) batch" }
            return base
        }

        /// Stable per key, so a bottle shows the same batch code every launch.
        var batch: String {
            let initials = brand.split(separator: " ").compactMap(\.first).map(String.init).joined().uppercased()
            var h: UInt32 = 2166136261
            for b in key.utf8 { h = (h ^ UInt32(b)) &* 16777619 }
            return "\(initials.prefix(4))\(100 + h % 900)"
        }
    }

    struct Pack: Sendable {
        let id: String
        let slug: String
        let name: String
        let tier: String
        let audience: String
        let description: String
        let price: Int64
        let targetBps: Int
        let centered: Bool
        let pool: [(item: Fragrance, weight: Int)]
    }

    // MARK: Loading

    private struct File: Decodable {
        struct PackSpec: Decodable {
            let slug, name, tier, pool, description: String
            let audience: String
            let price: Int64 // whole dollars
            let ev: Double?
            let classicShape: String?
        }
        struct ItemSpec: Decodable {
            let key: String
            let brand, name: String
            let conc: Concentration
            let ml: Int
            let condition: Condition
            let family: String
            let guide: Int64?
            let guideCents: Int64?
            /// The brand's list price, once the team has entered it (docs/catalog-prices.csv). Shown when set.
            let retailCents: Int64?
            let year: Int?
            let discontinued: Bool?
            let gender: String?
            let launched: Int?
            let mockWeight: Int
        }
        let packs: [PackSpec]
        let pools: [String: [ItemSpec]]
    }

    static let packs: [Pack] = {
        guard let url = Bundle.main.url(forResource: "fragrance-catalog", withExtension: "json"),
              let data = try? Data(contentsOf: url) else {
            assertionFailure("fragrance-catalog.json is missing from the app bundle")
            return []
        }
        do {
            let file = try JSONDecoder().decode(File.self, from: data)
            return file.packs.map { spec in
                let items = (file.pools[spec.pool] ?? []).map { i in
                    (item: Fragrance(
                        key: i.key, brand: i.brand, name: i.name, conc: i.conc, ml: i.ml, condition: i.condition,
                        family: i.family, fmv: i.retailCents ?? i.guideCents ?? (i.guide ?? 0) * 100,
                        year: i.year, discontinued: i.discontinued ?? false, gender: i.gender, launched: i.launched
                    ), weight: i.mockWeight)
                }
                return Pack(id: uuid(for: spec.slug), slug: spec.slug, name: spec.name, tier: spec.tier.capitalized, audience: spec.audience,
                            description: spec.description, price: spec.price * 100,
                            targetBps: Int(((spec.ev ?? 90) * 100).rounded()), centered: spec.classicShape == "centered", pool: items)
            }
        } catch {
            assertionFailure("fragrance-catalog.json failed to decode: \(error)")
            return []
        }
    }()

    /// Deterministic UUID-shaped id from a slug, so pack ids are stable across launches.
    private static func uuid(for slug: String) -> String {
        var h: UInt64 = 0xcbf29ce484222325
        for b in slug.utf8 { h = (h ^ UInt64(b)) &* 0x100000001b3 }
        let hex = String(format: "%012llx", h & 0xFFFF_FFFF_FFFF)
        return "8f1d2c3a-0000-4000-8000-\(hex)"
    }

    // MARK: Cards

    /// Mirrors the fragrance plug-in's presentItem().
    static func card(for f: Fragrance, id: String) -> ItemCard {
        // A sealed bottle has no condition tag or fact (we don't inspect bottles, so we don't claim it).
        var badges = f.condition == .sealed ? [] : [f.condition.label]
        if f.discontinued {
            badges.append("Discontinued")
            if let year = f.year { badges.append("\(year) batch") }
        }
        var facts = [
            ItemFact(label: "Brand", value: f.brand),
            ItemFact(label: "Fragrance", value: f.name),
            ItemFact(label: "Concentration", value: f.conc.label),
            ItemFact(label: "Size", value: "\(f.ml) ml"),
            ItemFact(label: "Family", value: f.family.capitalized),
            ItemFact(label: "Batch", value: f.batch),
        ]
        if f.condition != .sealed { facts.insert(ItemFact(label: "Condition", value: f.condition.label), at: 4) }
        if let year = f.year { facts.append(ItemFact(label: "Produced", value: String(year))) }
        if let launched = f.launched { facts.append(ItemFact(label: "Launched", value: String(launched))) }
        if let gender = f.gender { facts.append(ItemFact(label: "For", value: gender == "unisex" ? "Everyone" : gender.capitalized)) }
        let photo = photo(for: f.key)
        let subtitle = "\(f.conc.label) · \(f.ml) ml"
        let highlight: String? = f.discontinued ? (f.year.map { "\($0) batch" } ?? "Discontinued") : (f.condition == .sealed ? nil : f.condition.label)
        let display = ItemDisplay(
            brand: f.brand, name: f.name, detail: subtitle, highlight: highlight,
            scale: bottleScale(ml: f.ml), heightCm: bottleHeightCm(ml: f.ml),
            art: ItemArt(kind: ItemArt.bottle, hints: [
                "seed": .string("\(f.brand)|\(f.name)"), "family": .string(f.family.lowercased()),
                "fill": .number(1), "travel": .flag(f.ml <= 15),
            ])
        )
        return ItemCard(
            id: id,
            categoryId: "fragrances",
            title: f.title,
            subtitle: subtitle,
            badges: badges,
            facts: facts,
            imageUrl: photo?.url,
            fmvCents: Cents(f.fmv),
            imageCredit: photo?.credit,
            displayInfo: display
        )
    }

    /// The fragrance plug-in's manifest (packages/categories/fragrances), for the mock's /categories.
    static let manifest = Category(
        id: "fragrances", displayName: "Fragrances", noun: Noun(one: "bottle", many: "bottles"),
        shelves: [Category.Shelf(id: "him", label: "For Him"), Category.Shelf(id: "her", label: "For Her", palette: "rose")],
        art: ItemArt.bottle
    )

    /// bottleScale / bottleHeightCm in the fragrance plug-in.
    static func bottleScale(ml: Int) -> Double {
        switch ml {
        case ...15: 0.5
        case ...35: 0.66
        case ...60: 0.78
        case ...110: 0.9
        case ...150: 1.0
        default: 1.1
        }
    }

    static func bottleHeightCm(ml: Int) -> Double {
        switch ml {
        case ...15: 7
        case ...35: 8.5
        case ...60: 10.5
        case ...110: 13
        case ...150: 14.5
        default: 16
        }
    }

    // MARK: Photos

    /// Best available photo: a dev placeholder (retailer or brand shot, unlicensed, never in
    /// Release) when present, else a licensed fixture, else nil and the app draws the bottle.
    static func photo(for key: String) -> (url: URL, credit: String)? {
        if let dev = devPhotos[key], Demo.value("DEMO_NO_DEV_PHOTOS") != "1" {
            return (dev, "Placeholder image, not licensed. Replace before launch.")
        }
        if let licensed = photos[key], let url = Bundle.main.url(forResource: licensed.file, withExtension: "png") {
            return (url, licensed.credit)
        }
        return nil
    }

    /// Every bundled dev placeholder, indexed once by file name (key) instead of a disk
    /// lookup per bottle per request.
    private static let devPhotos: [String: URL] = {
        let urls = (Bundle.main.urls(forResourcesWithExtension: "webp", subdirectory: "BottlesDev") ?? [])
            + (Bundle.main.urls(forResourcesWithExtension: "png", subdirectory: "BottlesDev") ?? [])
        return Dictionary(urls.map { ($0.deletingPathExtension().lastPathComponent, $0) }, uniquingKeysWith: { webp, _ in webp })
    }()

    /// Licensed product cutouts, keyed by fragrance key. Only exact matches (same line,
    /// concentration and bottle design). Sources and licenses: docs/image-credits.md.
    static let photos: [String: (file: String, credit: String)] = [
        "versace-eros-edt-100": ("versace-eros-edt", "Photo: Benny191, Wikimedia Commons, CC BY-SA 4.0"),
        "jean-paul-gaultier-le-male-edt-75": ("jpg-le-male-edt", "Photo: Bruce The Deus, Wikimedia Commons, CC BY-SA 3.0"),
    ]

    /// Mirrors the server's thresholds (docs/api-contract.md).
    static func rarity(fmv: Cents, price: Cents) -> Rarity {
        let x = fmv.value * 100 / max(price.value, 1) // ratio in hundredths
        switch x {
        case ..<50: return .common
        case ..<100: return .uncommon
        case ..<200: return .rare
        case ..<500: return .epic
        default: return .legendary
        }
    }
}
