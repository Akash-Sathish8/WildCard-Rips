import Foundation

/// One beat of the vault opening, as the hand and the ear get it. Every beat fires on the
/// same frame as the picture it belongs to.
enum VaultBeat {
    /// Engines warm, files loaded.
    case prepare
    /// A mine clamps onto the door (0, 1, 2). The room's drone comes up under the first.
    case mine(Int)
    /// One blink of the arming lights; 0...1 is how far through the countdown.
    case tick(Double)
    /// The countdown starts: the drone swells for as long as it runs.
    case countdown(Double)
    /// The held breath: a whine that climbs and cuts out. Everything else goes quiet.
    case hold(Double)
    /// The charges go off.
    case blast(count: Int, stagger: Double)
    /// The vault's light climbs to a tier (1...4).
    case tier(Int)
    /// The light finds the bottle. Rank 0 (common) to 4 (legendary).
    case reveal(Int)
    /// The opening was called off or skipped: whatever is still sounding stops.
    case hush

    @MainActor
    func fire() {
        let haptics = Haptics.shared
        let sounds = Sounds.shared
        switch self {
        case .prepare:
            haptics.prepare()
            sounds.prepare()
        case let .mine(i):
            haptics.mineSet()
            sounds.play([.mine1, .mine2, .mine3][min(max(i, 0), 2)], volume: 0.9)
            if i == 0 { sounds.loop(.drone, volume: 0.22, fade: 1.2) }
        case let .tick(progress):
            let k = min(max(progress, 0), 1)
            haptics.armTick(progress: k)
            sounds.play([.tick0, .tick1, .tick2, .tick3][min(3, Int(k * 4))], volume: Float(0.45 + 0.4 * k))
        case let .countdown(duration):
            sounds.fade(.drone, to: 0.75, over: duration)
        case let .hold(duration):
            haptics.charge(duration: duration)
            sounds.stop(.drone, fade: 0.08)
            sounds.play(.charge, volume: 0.8)
        case let .blast(count, stagger):
            haptics.detonate(count: count, stagger: stagger)
            sounds.play(.blast)
        case let .tier(step):
            haptics.tierStep(step)
            sounds.play([.tier1, .tier2, .tier3, .tier4][min(max(step, 1), 4) - 1], volume: 0.85)
        case let .reveal(rank):
            haptics.reveal(rank: rank)
            sounds.play([.reveal0, .reveal1, .reveal2, .reveal3, .reveal4][min(max(rank, 0), 4)])
        case .hush:
            sounds.stop(.drone, fade: 0.25)
            sounds.stop(.charge, fade: 0.05)
        }
    }
}
