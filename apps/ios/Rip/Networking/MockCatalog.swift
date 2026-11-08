import Foundation

/// Demo inventory for the in-memory mock server, generated from
/// docs/fragrance-catalog.json (the same catalog the API seed uses). Values are
/// illustrative, not live market prices. Weights put each pack near 90% EV.
enum MockCatalog {
    enum Concentration: String {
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

    enum Condition: String {
        case sealed, unboxed, tester
        var label: String { rawValue.capitalized }
    }

    struct Fragrance {
        let key: String
        let brand: String
        let name: String
        let conc: Concentration
        let ml: Int
        let condition: Condition
        let family: String
        let batch: String
        let fmv: Int64 // cents
        var year: Int? = nil
        var discontinued = false

        /// Same format as the API: "Creed Aventus EDP 250 ml, 2010 batch".
        var title: String {
            let base = "\(brand) \(name) \(conc.abbreviation) \(ml) ml"
            if discontinued, let year { return "\(base), \(year) batch" }
            return base
        }
    }

    struct Pack {
        let id: String
        let slug: String
        let name: String
        let tier: String
        let description: String
        let price: Int64
        let pool: [(item: Fragrance, weight: Int)]
    }

    // MARK: Fragrances

    static let nauticaVoyageEdt100 = Fragrance(key: "nautica-voyage-edt-100", brand: "Nautica", name: "Voyage", conc: .edt, ml: 100, condition: .sealed, family: "aquatic", batch: "N111", fmv: 1_600)
    static let versacePourHommeEdt5 = Fragrance(key: "versace-pour-homme-edt-5", brand: "Versace", name: "Pour Homme", conc: .edt, ml: 5, condition: .sealed, family: "fresh", batch: "V148", fmv: 1_100)
    static let giorgioArmaniAcquaDiGioEdt15 = Fragrance(key: "giorgio-armani-acqua-di-gio-edt-15", brand: "Giorgio Armani", name: "Acqua di Giò", conc: .edt, ml: 15, condition: .sealed, family: "aquatic", batch: "GA185", fmv: 2_400)
    static let lattafaKhamrahEdp100 = Fragrance(key: "lattafa-khamrah-edp-100", brand: "Lattafa", name: "Khamrah", conc: .edp, ml: 100, condition: .sealed, family: "gourmand", batch: "L222", fmv: 3_000)
    static let diorSauvageEdt10 = Fragrance(key: "dior-sauvage-edt-10", brand: "Dior", name: "Sauvage", conc: .edt, ml: 10, condition: .sealed, family: "aromatic", batch: "D259", fmv: 3_200)
    static let armafClubDeNuitIntenseManEdt105 = Fragrance(key: "armaf-club-de-nuit-intense-man-edt-105", brand: "Armaf", name: "Club de Nuit Intense Man", conc: .edt, ml: 105, condition: .sealed, family: "woody", batch: "A296", fmv: 3_400)
    static let jeanPaulGaultierLeMaleEdt75 = Fragrance(key: "jean-paul-gaultier-le-male-edt-75", brand: "Jean Paul Gaultier", name: "Le Male", conc: .edt, ml: 75, condition: .tester, family: "aromatic", batch: "JPG333", fmv: 4_500)
    static let versaceErosEdt100 = Fragrance(key: "versace-eros-edt-100", brand: "Versace", name: "Eros", conc: .edt, ml: 100, condition: .sealed, family: "aromatic", batch: "V370", fmv: 6_200)
    static let diorSauvageEdt60 = Fragrance(key: "dior-sauvage-edt-60", brand: "Dior", name: "Sauvage", conc: .edt, ml: 60, condition: .sealed, family: "aromatic", batch: "D407", fmv: 7_800)
    static let chanelBleuDeChanelEdp50 = Fragrance(key: "chanel-bleu-de-chanel-edp-50", brand: "Chanel", name: "Bleu de Chanel", conc: .edp, ml: 50, condition: .sealed, family: "woody", batch: "C444", fmv: 10_500)
    static let tomFordOmbreLeatherEdp50 = Fragrance(key: "tom-ford-ombre-leather-edp-50", brand: "Tom Ford", name: "Ombré Leather", conc: .edp, ml: 50, condition: .sealed, family: "leather", batch: "TF481", fmv: 12_000)
    static let parfumsDeMarlyLaytonEdp125 = Fragrance(key: "parfums-de-marly-layton-edp-125", brand: "Parfums de Marly", name: "Layton", conc: .edp, ml: 125, condition: .sealed, family: "amber", batch: "PDM518", fmv: 22_000)
    static let pradaLunaRossaCarbonEdt100 = Fragrance(key: "prada-luna-rossa-carbon-edt-100", brand: "Prada", name: "Luna Rossa Carbon", conc: .edt, ml: 100, condition: .sealed, family: "fresh", batch: "P555", fmv: 7_000)
    static let yvesSaintLaurentYEdp60 = Fragrance(key: "yves-saint-laurent-y-edp-60", brand: "Yves Saint Laurent", name: "Y", conc: .edp, ml: 60, condition: .sealed, family: "aromatic", batch: "YSL592", fmv: 6_800)
    static let versaceErosEdp100 = Fragrance(key: "versace-eros-edp-100", brand: "Versace", name: "Eros", conc: .edp, ml: 100, condition: .sealed, family: "amber", batch: "V629", fmv: 7_200)
    static let valentinoUomoBornInRomaIntenseEdp100 = Fragrance(key: "valentino-uomo-born-in-roma-intense-edp-100", brand: "Valentino", name: "Uomo Born in Roma Intense", conc: .edp, ml: 100, condition: .sealed, family: "amber", batch: "V666", fmv: 9_500)
    static let jeanPaulGaultierLeMaleElixirParfum125 = Fragrance(key: "jean-paul-gaultier-le-male-elixir-parfum-125", brand: "Jean Paul Gaultier", name: "Le Male Elixir", conc: .parfum, ml: 125, condition: .sealed, family: "gourmand", batch: "JPG703", fmv: 9_800)
    static let diorSauvageEdp100 = Fragrance(key: "dior-sauvage-edp-100", brand: "Dior", name: "Sauvage", conc: .edp, ml: 100, condition: .sealed, family: "aromatic", batch: "D740", fmv: 10_500)
    static let diorHommeIntenseEdp100 = Fragrance(key: "dior-homme-intense-edp-100", brand: "Dior", name: "Homme Intense", conc: .edp, ml: 100, condition: .sealed, family: "woody", batch: "D777", fmv: 12_500)
    static let chanelBleuDeChanelEdp100 = Fragrance(key: "chanel-bleu-de-chanel-edp-100", brand: "Chanel", name: "Bleu de Chanel", conc: .edp, ml: 100, condition: .sealed, family: "woody", batch: "C814", fmv: 14_000)
    static let tomFordOmbreLeatherEdp100 = Fragrance(key: "tom-ford-ombre-leather-edp-100", brand: "Tom Ford", name: "Ombré Leather", conc: .edp, ml: 100, condition: .sealed, family: "leather", batch: "TF851", fmv: 16_500)
    static let maisonFrancisKurkdjianBaccaratRouge540Edp70 = Fragrance(key: "maison-francis-kurkdjian-baccarat-rouge-540-edp-70", brand: "Maison Francis Kurkdjian", name: "Baccarat Rouge 540", conc: .edp, ml: 70, condition: .sealed, family: "amber", batch: "MFK888", fmv: 29_000)
    static let tomFordTobaccoVanilleEdp100 = Fragrance(key: "tom-ford-tobacco-vanille-edp-100", brand: "Tom Ford", name: "Tobacco Vanille", conc: .edp, ml: 100, condition: .sealed, family: "gourmand", batch: "TF925", fmv: 33_000)
    static let creedAventusEdp100 = Fragrance(key: "creed-aventus-edp-100", brand: "Creed", name: "Aventus", conc: .edp, ml: 100, condition: .sealed, family: "woody", batch: "C962", fmv: 36_000)
    static let diorHommeEdt1002006 = Fragrance(key: "dior-homme-edt-100-2006", brand: "Dior", name: "Homme", conc: .edt, ml: 100, condition: .unboxed, family: "woody", batch: "D999", fmv: 52_000, year: 2006, discontinued: true)
    static let rojaHauteLuxeParfum100 = Fragrance(key: "roja-haute-luxe-parfum-100", brand: "Roja", name: "Haute Luxe", conc: .parfum, ml: 100, condition: .sealed, family: "amber", batch: "R136", fmv: 90_000)
    static let tomFordNoirExtremeEdp100 = Fragrance(key: "tom-ford-noir-extreme-edp-100", brand: "Tom Ford", name: "Noir Extreme", conc: .edp, ml: 100, condition: .sealed, family: "amber", batch: "TF173", fmv: 15_000)
    static let xerjoffErbaPuraEdp100 = Fragrance(key: "xerjoff-erba-pura-edp-100", brand: "Xerjoff", name: "Erba Pura", conc: .edp, ml: 100, condition: .sealed, family: "citrus", batch: "X210", fmv: 18_500)
    static let parfumsDeMarlyPegasusEdp125 = Fragrance(key: "parfums-de-marly-pegasus-edp-125", brand: "Parfums de Marly", name: "Pegasus", conc: .edp, ml: 125, condition: .sealed, family: "amber", batch: "PDM247", fmv: 19_000)
    static let xerjoffNaxosEdp100 = Fragrance(key: "xerjoff-naxos-edp-100", brand: "Xerjoff", name: "Naxos", conc: .edp, ml: 100, condition: .sealed, family: "gourmand", batch: "X284", fmv: 23_000)
    static let tomFordOudWoodEdp100 = Fragrance(key: "tom-ford-oud-wood-edp-100", brand: "Tom Ford", name: "Oud Wood", conc: .edp, ml: 100, condition: .sealed, family: "woody", batch: "TF321", fmv: 27_000)
    static let amouageInterludeManEdp100 = Fragrance(key: "amouage-interlude-man-edp-100", brand: "Amouage", name: "Interlude Man", conc: .edp, ml: 100, condition: .sealed, family: "amber", batch: "A358", fmv: 31_000)
    static let initioOudForGreatnessEdp90 = Fragrance(key: "initio-oud-for-greatness-edp-90", brand: "Initio", name: "Oud for Greatness", conc: .edp, ml: 90, condition: .sealed, family: "woody", batch: "I395", fmv: 33_000)
    static let rojaElysiumPourHommeParfum100 = Fragrance(key: "roja-elysium-pour-homme-parfum-100", brand: "Roja", name: "Elysium Pour Homme", conc: .parfum, ml: 100, condition: .sealed, family: "fresh", batch: "R432", fmv: 34_000)
    static let maisonFrancisKurkdjianBaccaratRouge540Extrait70 = Fragrance(key: "maison-francis-kurkdjian-baccarat-rouge-540-extrait-70", brand: "Maison Francis Kurkdjian", name: "Baccarat Rouge 540", conc: .extrait, ml: 70, condition: .sealed, family: "amber", batch: "MFK469", fmv: 42_000)
    static let cliveChristianNo1MasculineParfum50 = Fragrance(key: "clive-christian-no-1-masculine-parfum-50", brand: "Clive Christian", name: "No. 1 Masculine", conc: .parfum, ml: 50, condition: .sealed, family: "amber", batch: "CC506", fmv: 78_000)
    static let creedAventusEdp500 = Fragrance(key: "creed-aventus-edp-500", brand: "Creed", name: "Aventus", conc: .edp, ml: 500, condition: .sealed, family: "woody", batch: "C543", fmv: 115_000)
    static let rojaDiaghilevParfum100 = Fragrance(key: "roja-diaghilev-parfum-100", brand: "Roja", name: "Diaghilev", conc: .parfum, ml: 100, condition: .sealed, family: "leather", batch: "R580", fmv: 145_000)
    static let creedAventusEdp1202014 = Fragrance(key: "creed-aventus-edp-120-2014", brand: "Creed", name: "Aventus", conc: .edp, ml: 120, condition: .sealed, family: "woody", batch: "C617", fmv: 160_000, year: 2014, discontinued: true)
    static let creedAventusEdp2502010 = Fragrance(key: "creed-aventus-edp-250-2010", brand: "Creed", name: "Aventus", conc: .edp, ml: 250, condition: .sealed, family: "woody", batch: "C654", fmv: 280_000, year: 2010, discontinued: true)

    // MARK: Packs

    static let packs: [Pack] = [
        Pack(id: "8f1d2c3a-0000-4000-8000-000000000025", slug: "daily-wear", name: "Daily Wear", tier: "Starter",
             description: "Travel sprays and everyday full bottles, with a shot at niche.", price: 2_500, pool: [
                (nauticaVoyageEdt100, 212), (versacePourHommeEdt5, 405), (giorgioArmaniAcquaDiGioEdt15, 105), (lattafaKhamrahEdp100, 71), (diorSauvageEdt10, 64), (armafClubDeNuitIntenseManEdt105, 57), (jeanPaulGaultierLeMaleEdt75, 35), (versaceErosEdt100, 20), (diorSauvageEdt60, 14), (chanelBleuDeChanelEdp50, 8), (tomFordOmbreLeatherEdp50, 6), (parfumsDeMarlyLaytonEdp125, 2),
             ]),
        Pack(id: "8f1d2c3a-0000-4000-8000-000000000100", slug: "designer-edit", name: "Designer Edit", tier: "Core",
             description: "Full-size designer bottles, with niche houses at the top.", price: 10_000, pool: [
                (pradaLunaRossaCarbonEdt100, 205), (yvesSaintLaurentYEdp60, 221), (versaceErosEdp100, 191), (valentinoUomoBornInRomaIntenseEdp100, 94), (jeanPaulGaultierLeMaleElixirParfum125, 87), (diorSauvageEdp100, 73), (diorHommeIntenseEdp100, 47), (chanelBleuDeChanelEdp100, 35), (tomFordOmbreLeatherEdp100, 23), (parfumsDeMarlyLaytonEdp125, 11), (maisonFrancisKurkdjianBaccaratRouge540Edp70, 5), (tomFordTobaccoVanilleEdp100, 4), (creedAventusEdp100, 3), (diorHommeEdt1002006, 1), (rojaHauteLuxeParfum100, 1),
             ]),
        Pack(id: "8f1d2c3a-0000-4000-8000-000000000500", slug: "niche-reserve", name: "Niche Reserve", tier: "Elite",
             description: "Niche and luxury houses, up to a 2010 Aventus flacon.", price: 50_000, pool: [
                (tomFordNoirExtremeEdp100, 81), (xerjoffErbaPuraEdp100, 73), (parfumsDeMarlyPegasusEdp125, 72), (parfumsDeMarlyLaytonEdp125, 67), (xerjoffNaxosEdp100, 65), (tomFordOudWoodEdp100, 60), (maisonFrancisKurkdjianBaccaratRouge540Edp70, 58), (amouageInterludeManEdp100, 56), (tomFordTobaccoVanilleEdp100, 54), (initioOudForGreatnessEdp90, 54), (rojaElysiumPourHommeParfum100, 53), (creedAventusEdp100, 52), (maisonFrancisKurkdjianBaccaratRouge540Extrait70, 48), (diorHommeEdt1002006, 43), (cliveChristianNo1MasculineParfum50, 35), (rojaHauteLuxeParfum100, 32), (creedAventusEdp500, 29), (rojaDiaghilevParfum100, 25), (creedAventusEdp1202014, 24), (creedAventusEdp2502010, 18),
             ]),
    ]

    /// Mirrors the fragrance plug-in's presentItem().
    static func card(for f: Fragrance, id: String) -> ItemCard {
        var badges = [f.condition.label]
        if f.discontinued {
            badges.append("Discontinued")
            if let year = f.year { badges.append("\(year) batch") }
        }
        var facts = [
            ItemFact(label: "Brand", value: f.brand),
            ItemFact(label: "Fragrance", value: f.name),
            ItemFact(label: "Concentration", value: f.conc.label),
            ItemFact(label: "Size", value: "\(f.ml) ml"),
            ItemFact(label: "Condition", value: f.condition.label),
            ItemFact(label: "Family", value: f.family.capitalized),
            ItemFact(label: "Batch", value: f.batch),
        ]
        if let year = f.year { facts.append(ItemFact(label: "Produced", value: String(year))) }
        let photo = photo(for: f.key)
        return ItemCard(
            id: id,
            categoryId: "fragrances",
            title: f.title,
            subtitle: "\(f.conc.label) · \(f.ml) ml",
            badges: badges,
            facts: facts,
            imageUrl: photo?.url,
            fmvCents: Cents(f.fmv),
            imageCredit: photo?.credit
        )
    }

    // MARK: Photos

    /// Best available photo: a dev placeholder (retailer studio shot, unlicensed, never in
    /// Release) when present, else a licensed fixture, else nil and the app draws the bottle.
    static func photo(for key: String) -> (url: URL, credit: String)? {
        if let dev = Bundle.main.url(forResource: key, withExtension: "png", subdirectory: "BottlesDev") {
            return (dev, "Placeholder image, not licensed. Replace before launch.")
        }
        if let licensed = photos[key], let url = Bundle.main.url(forResource: licensed.file, withExtension: "png") {
            return (url, licensed.credit)
        }
        return nil
    }

    /// Licensed product cutouts bundled for the mock, keyed by fragrance key. Only exact
    /// matches (same line, concentration and bottle design); a wrong bottle is worse than
    /// the drawn one. Sources and licenses: docs/image-credits.md.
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
