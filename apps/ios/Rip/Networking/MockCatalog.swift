import Foundation

/// Demo inventory for the in-memory mock server. Titles and values are
/// illustrative, not live market prices. Weights put each pack near 90% EV.
enum MockCatalog {
    struct Coin {
        let key: String
        let title: String
        let grader: String
        let grade: String
        let year: String
        let metal: String
        let mint: String
        let weight: String
        let fmv: Int64 // cents
        var badges: [String] = []
    }

    struct Pack {
        let id: String
        let slug: String
        let name: String
        let tier: String
        let description: String
        let price: Int64
        let pool: [(coin: Coin, weight: Int)]
    }

    // MARK: Coins

    static let lincolnCent = Coin(key: "lincoln-2023", title: "2023 Lincoln Cent", grader: "PCGS", grade: "MS65RD", year: "2023", metal: "Copper", mint: "Philadelphia", weight: "2.5 g", fmv: 600)
    static let steelCent = Coin(key: "steel-1943", title: "1943 Steel Wheat Cent", grader: "PCGS", grade: "MS64", year: "1943", metal: "Steel", mint: "Philadelphia", weight: "2.7 g", fmv: 1_400)
    static let kennedy64 = Coin(key: "kennedy-1964", title: "1964 Kennedy Half Dollar", grader: "NGC", grade: "MS64", year: "1964", metal: "Silver", mint: "Denver", weight: "0.36 oz ASW", fmv: 2_100)
    static let mercuryDime = Coin(key: "mercury-1944", title: "1944 Mercury Dime", grader: "PCGS", grade: "MS66", year: "1944", metal: "Silver", mint: "San Francisco", weight: "0.07 oz ASW", fmv: 2_800)
    static let kennedyProof = Coin(key: "kennedy-1964-pf", title: "1964 Kennedy Half Dollar Proof", grader: "PCGS", grade: "PR67", year: "1964", metal: "Silver", mint: "Philadelphia", weight: "0.36 oz ASW", fmv: 3_000)
    static let ase2024 = Coin(key: "ase-2024", title: "2024 American Silver Eagle 1 oz", grader: "PCGS", grade: "MS69", year: "2024", metal: "Silver", mint: "West Point", weight: "1 oz", fmv: 4_600)
    static let morgan1921 = Coin(key: "morgan-1921", title: "1921 Morgan Silver Dollar", grader: "NGC", grade: "MS63", year: "1921", metal: "Silver", mint: "Philadelphia", weight: "0.77 oz ASW", fmv: 6_800)
    static let britannia = Coin(key: "britannia-2024", title: "2024 Silver Britannia 1 oz", grader: "NGC", grade: "MS70", year: "2024", metal: "Silver", mint: "Royal Mint", weight: "1 oz", fmv: 7_000, badges: ["First Releases"])
    static let peace1923 = Coin(key: "peace-1923", title: "1923 Peace Silver Dollar", grader: "PCGS", grade: "MS64", year: "1923", metal: "Silver", mint: "Philadelphia", weight: "0.77 oz ASW", fmv: 8_200)
    static let morgan1921ms64 = Coin(key: "morgan-1921-64", title: "1921 Morgan Silver Dollar", grader: "PCGS", grade: "MS64", year: "1921", metal: "Silver", mint: "Philadelphia", weight: "0.77 oz ASW", fmv: 8_500)
    static let aseT2 = Coin(key: "ase-2021-t2", title: "2021 American Silver Eagle Type 2", grader: "PCGS", grade: "MS70", year: "2021", metal: "Silver", mint: "West Point", weight: "1 oz", fmv: 13_500, badges: ["First Strike"])
    static let morganCC = Coin(key: "morgan-1878-cc", title: "1878-CC Morgan Silver Dollar", grader: "NGC", grade: "MS62", year: "1878", metal: "Silver", mint: "Carson City", weight: "0.77 oz ASW", fmv: 15_000)
    static let peace1935 = Coin(key: "peace-1935", title: "1935 Peace Silver Dollar", grader: "PCGS", grade: "MS65", year: "1935", metal: "Silver", mint: "Philadelphia", weight: "0.77 oz ASW", fmv: 19_000)
    static let morgan1881s = Coin(key: "morgan-1881-s", title: "1881-S Morgan Silver Dollar", grader: "PCGS", grade: "MS65", year: "1881", metal: "Silver", mint: "San Francisco", weight: "0.77 oz ASW", fmv: 26_000)
    static let morgan1881s66 = Coin(key: "morgan-1881-s-66", title: "1881-S Morgan Silver Dollar", grader: "PCGS", grade: "MS66", year: "1881", metal: "Silver", mint: "San Francisco", weight: "0.77 oz ASW", fmv: 31_000)
    static let age10 = Coin(key: "age-2023-10", title: "2023 American Gold Eagle 1/10 oz", grader: "PCGS", grade: "MS70", year: "2023", metal: "Gold", mint: "West Point", weight: "0.1 oz AGW", fmv: 36_500)
    static let age4 = Coin(key: "age-2022-4", title: "2022 American Gold Eagle 1/4 oz", grader: "PCGS", grade: "MS70", year: "2022", metal: "Gold", mint: "West Point", weight: "0.25 oz AGW", fmv: 88_000)
    static let platinum = Coin(key: "ape-2023", title: "2023 American Platinum Eagle 1 oz", grader: "NGC", grade: "MS70", year: "2023", metal: "Platinum", mint: "West Point", weight: "1 oz", fmv: 135_000)
    static let age2 = Coin(key: "age-2021-2-t2", title: "2021 American Gold Eagle 1/2 oz Type 2", grader: "PCGS", grade: "MS70", year: "2021", metal: "Gold", mint: "West Point", weight: "0.5 oz AGW", fmv: 165_000, badges: ["First Strike"])
    static let age1 = Coin(key: "age-2024-1", title: "2024 American Gold Eagle 1 oz", grader: "PCGS", grade: "MS70", year: "2024", metal: "Gold", mint: "West Point", weight: "1 oz AGW", fmv: 295_000)
    static let buffalo = Coin(key: "buffalo-2023", title: "2023 American Gold Buffalo 1 oz", grader: "PCGS", grade: "MS70", year: "2023", metal: "Gold", mint: "West Point", weight: "1 oz .9999", fmv: 305_000, badges: ["First Strike"])
    static let saint = Coin(key: "saint-1924", title: "1924 Saint-Gaudens $20 Double Eagle", grader: "PCGS", grade: "MS64", year: "1924", metal: "Gold", mint: "Philadelphia", weight: "0.97 oz AGW", fmv: 340_000)
    static let ase1995w = Coin(key: "ase-1995-w", title: "1995-W American Silver Eagle Proof", grader: "PCGS", grade: "PR69", year: "1995", metal: "Silver", mint: "West Point", weight: "1 oz", fmv: 420_000, badges: ["Key date"])

    // MARK: Packs

    static let packs: [Pack] = [
        Pack(id: "8f1d2c3a-0000-4000-8000-000000000025", slug: "silver-standard", name: "Silver Standard", tier: "Starter",
             description: "Graded silver and copper classics, with a shot at modern gold.", price: 2_500, pool: [
                (lincolnCent, 360), (steelCent, 240), (kennedy64, 180), (mercuryDime, 120), (ase2024, 80),
                (morgan1921, 50), (peace1923, 25), (aseT2, 10), (age10, 3),
             ]),
        Pack(id: "8f1d2c3a-0000-4000-8000-000000000100", slug: "mint-condition", name: "Mint Condition", tier: "Core",
             description: "Morgans, Peace dollars and fractional gold Eagles.", price: 10_000, pool: [
                (kennedyProof, 280), (ase2024, 260), (britannia, 150), (morgan1921ms64, 120), (morganCC, 60),
                (peace1935, 40), (morgan1881s, 40), (age10, 22), (age4, 7), (buffalo, 2),
             ]),
        Pack(id: "8f1d2c3a-0000-4000-8000-000000000500", slug: "gold-reserve", name: "Gold Reserve", tier: "Elite",
             description: "Gold and platinum bullion in top grades, plus key-date silver.", price: 50_000, pool: [
                (morgan1921ms64, 250), (aseT2, 250), (morgan1881s66, 180), (age10, 150), (age4, 100),
                (platinum, 30), (age2, 32), (age1, 12), (buffalo, 10), (saint, 8), (ase1995w, 5),
             ]),
    ]

    static func card(for coin: Coin, id: String) -> ItemCard {
        ItemCard(
            id: id,
            categoryId: "coins",
            title: coin.title,
            subtitle: "\(coin.grader) \(coin.grade) · \(coin.metal)",
            badges: [coin.grader, coin.grade] + coin.badges,
            facts: [
                ItemFact(label: "Grader", value: coin.grader),
                ItemFact(label: "Grade", value: coin.grade),
                ItemFact(label: "Year", value: coin.year),
                ItemFact(label: "Metal", value: coin.metal),
                ItemFact(label: "Mint", value: coin.mint),
                ItemFact(label: "Content", value: coin.weight),
            ],
            imageUrl: nil,
            fmvCents: Cents(coin.fmv)
        )
    }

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
