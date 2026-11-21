import Foundation

/// One beat of the vault opening, as the hand and the ear get it. Every beat fires on the
/// same frame as the picture it belongs to.
enum VaultBeat {
    enum InnerStep { case appear, unlock, bolt(Int), open }

    /// Engines warm, files loaded.
    case prepare
    /// A mine clamps onto the door (0, 1, 2), in the vault's metal. The room comes up under the first.
    case mine(Int, VaultFinish.ID = .steel)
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
    /// The legendary second vault: it stands up in the smoke, unlocks, its bolts retract, it opens.
    case inner(InnerStep)
    /// The bottle has been left alone a while: the room fades.
    case settle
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
        case let .mine(i, finish):
            let k = min(max(i, 0), 2)
            // Each knob's place on the door, left to right.
            let pan = Float(0.6 * cos(VaultMetrics.knobAngles[k] * .pi / 180))
            haptics.mineSet()
            sounds.play(.clank(finish), volume: finish == .gold ? 0.55 : 0.85, pan: pan, rate: 1 + 0.04 * Float(k))
            sounds.play([.mine1, .mine2, .mine3][k], volume: 0.45, pan: pan)
            if k == 0 { sounds.loop(.room, volume: 0.5, fade: 1.2) }
        case let .tick(progress):
            let k = min(max(progress, 0), 1)
            haptics.armTick(progress: k)
            sounds.play([.tick0, .tick1, .tick2, .tick3][min(3, Int(k * 4))], volume: Float(0.45 + 0.4 * k))
        case let .countdown(duration):
            // The riser: a climb that never arrives, swelling for as long as the countdown runs.
            sounds.loop(.riser, volume: 0.05, fade: 0.3)
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(0.3))
                sounds.fade(.riser, to: 0.55, over: max(0.1, duration - 0.3))
            }
        case let .hold(duration):
            haptics.charge(duration: duration)
            sounds.stop(.riser, fade: 0.06)
            sounds.play(.charge, volume: 0.8)
        case let .blast(count, stagger):
            haptics.detonate(count: count, stagger: stagger)
            sounds.play(.blast)
            sounds.duck(by: 0.7, for: 1.4)
            // The door coming at the camera, lower as it passes.
            sounds.play(.whoosh, volume: 0.7, rate: 0.9)
        case let .tier(step):
            haptics.tierStep(step)
            sounds.play([.tier1, .tier2, .tier3, .tier4][min(max(step, 1), 4) - 1], volume: 0.85)
        case let .reveal(rank):
            haptics.reveal(rank: rank)
            sounds.play([.reveal0, .reveal1, .reveal2, .reveal3, .reveal4][min(max(rank, 0), 4)])
            if rank >= 4 { sounds.play(.legendPad, volume: 0.35) }
        case let .inner(step):
            switch step {
            case .appear:
                haptics.innerAppear()
                sounds.play(.innerAppear, volume: 0.8)
            case .unlock:
                haptics.innerDial()
                sounds.play(.innerDial, volume: 0.75)
            case let .bolt(i):
                haptics.innerBolt(i)
                sounds.play(.innerBolt, volume: 0.8, pan: [0.5, -0.5, -0.5, 0.5][min(max(i, 0), 3)], rate: 1 + 0.05 * Float(i))
            case .open:
                haptics.innerOpen()
                sounds.play(.innerOpen, volume: 0.7)
            }
        case .settle:
            sounds.stop(.room, fade: 1.5)
        case .hush:
            sounds.stop(.room, fade: 0.25)
            sounds.stop(.riser, fade: 0.05)
            sounds.stop(.charge, fade: 0.05)
        }
    }
}
