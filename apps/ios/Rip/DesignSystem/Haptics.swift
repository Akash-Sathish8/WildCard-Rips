import CoreHaptics
import SwiftUI
import UIKit

/// Haptics fire on the same frame as the visual they belong to (causality +
/// harmony), and only on meaningful beats (utility).
@MainActor
final class Haptics {
    static let shared = Haptics()

    /// The Profile switch ("Haptics"). Off = no taps or rumbles anywhere in the app. Remembered across launches.
    static let offKey = "hapticsOff"
    var isOn: Bool {
        get { !UserDefaults.standard.bool(forKey: Self.offKey) }
        set { UserDefaults.standard.set(!newValue, forKey: Self.offKey) }
    }

    private var engine: CHHapticEngine?
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let rigid = UIImpactFeedbackGenerator(style: .rigid)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let soft = UIImpactFeedbackGenerator(style: .soft)
    private let selection = UISelectionFeedbackGenerator()
    private let notify = UINotificationFeedbackGenerator()

    private init() {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        engine = try? CHHapticEngine()
        engine?.isAutoShutdownEnabled = true
        engine?.resetHandler = { [weak self] in
            Task { @MainActor in try? self?.engine?.start() }
        }
        try? engine?.start()
    }

    func prepare() {
        light.prepare(); rigid.prepare(); heavy.prepare(); soft.prepare(); selection.prepare(); notify.prepare()
        try? engine?.start()
    }

    func tap() { if isOn { light.impactOccurred(intensity: 0.7) } }
    func select() { if isOn { selection.selectionChanged() } }
    func success() { if isOn { notify.notificationOccurred(.success) } }
    func warning() { if isOn { notify.notificationOccurred(.warning) } }
    func error() { if isOn { notify.notificationOccurred(.error) } }

    // MARK: - Vault

    /// A mine clamping onto the door: a sharp bite, then the weight of it landing.
    func mineSet() {
        guard isOn else { return }
        play([
            transient(at: 0, intensity: 1, sharpness: 0.9),
            transient(at: 0.035, intensity: 0.75, sharpness: 0.15),
        ]) { [rigid] in rigid.impactOccurred(intensity: 0.9) }
    }

    /// One blink of the arming lights. Firmer as the countdown speeds up.
    func armTick(progress: Double) {
        guard isOn else { return }
        rigid.impactOccurred(intensity: 0.3 + 0.55 * CGFloat(min(max(progress, 0), 1)))
    }

    /// The held breath before the blast: a hum that climbs, then cuts out.
    func charge(duration: Double) {
        guard isOn else { return }
        let ramp = CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: [
            .init(relativeTime: 0, value: 0.15),
            .init(relativeTime: duration * 0.7, value: 0.6),
            .init(relativeTime: duration, value: 1),
        ], relativeTime: 0)
        play([continuous(at: 0, duration: duration, intensity: 0.9, sharpness: 0.55)], curves: [ramp]) { [soft] in
            soft.impactOccurred(intensity: 0.8)
        }
    }

    /// The mines going off in a chain: a crack per mine, then a long rumble that dies away.
    func detonate(count: Int, stagger: Double) {
        guard isOn else { return }
        var events = (0..<count).map { transient(at: Double($0) * stagger, intensity: 1, sharpness: $0 == 0 ? 0.7 : 0.35) }
        events.append(continuous(at: 0.02, duration: 1.1, intensity: 1, sharpness: 0.08))
        let fade = CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: [
            .init(relativeTime: 0, value: 1),
            .init(relativeTime: 0.35, value: 0.7),
            .init(relativeTime: 1.1, value: 0),
        ], relativeTime: 0.02)
        play(events, curves: [fade]) { [heavy] in heavy.impactOccurred(intensity: 1) }
    }

    /// The vault's light climbing a tier. Each step lands harder and brighter than the last.
    func tierStep(_ step: Int) {
        guard isOn else { return }
        let k = Float(min(max(step, 1), 4) - 1) / 3
        play([
            transient(at: 0, intensity: 0.5 + 0.5 * k, sharpness: 0.45 + 0.4 * k),
            continuous(at: 0.01, duration: 0.12, intensity: 0.25 + 0.3 * k, sharpness: 0.3),
        ]) { [rigid] in rigid.impactOccurred(intensity: 0.5 + 0.5 * CGFloat(k)) }
    }

    /// The light finding the bottle: one soft, heavy beat. On a hit, a trail of lighter
    /// ones after it, longer the better the pull.
    func reveal(rank: Int) {
        guard isOn else { return }
        var events = [
            transient(at: 0, intensity: 0.9, sharpness: 0.3),
            continuous(at: 0.01, duration: 0.22, intensity: 0.5, sharpness: 0.2),
        ]
        if rank >= 2 {
            let sparkles = 2 + rank * 2
            for i in 0..<sparkles {
                let k = Float(i) / Float(sparkles)
                events.append(transient(at: 0.2 + Double(i) * 0.075, intensity: 0.55 * (1 - k) + 0.12, sharpness: 0.85))
            }
        }
        play(events) { [soft] in soft.impactOccurred(intensity: 1) }
    }

    // MARK: - The legendary second vault

    /// It stands up in the smoke: a heavy swell.
    func innerAppear() {
        guard isOn else { return }
        let swell = CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: [
            .init(relativeTime: 0, value: 0.2), .init(relativeTime: 0.4, value: 1), .init(relativeTime: 0.7, value: 0),
        ], relativeTime: 0)
        play([continuous(at: 0, duration: 0.7, intensity: 0.8, sharpness: 0.15), transient(at: 0.45, intensity: 0.7, sharpness: 0.3)],
             curves: [swell]) { [heavy] in heavy.impactOccurred(intensity: 0.8) }
    }

    /// Its dial spinning: a ratchet that runs fast in the middle and settles.
    func innerDial() {
        guard isOn else { return }
        let n = 14
        let events = (0..<n).map { i in
            let k = Double(i) / Double(n - 1)
            return transient(at: 0.85 * (0.5 - 0.5 * cos(.pi * k)), intensity: 0.35 + 0.25 * Float(sin(.pi * k)), sharpness: 0.9)
        }
        play(events) { [selection] in selection.selectionChanged() }
    }

    /// One of its bolts drawing back: a slide, then the clunk. Heavier each time.
    func innerBolt(_ i: Int) {
        guard isOn else { return }
        let k = Float(min(max(i, 0), 3)) / 3
        play([
            continuous(at: 0, duration: 0.12, intensity: 0.25, sharpness: 0.6),
            transient(at: 0.13, intensity: 0.7 + 0.3 * k, sharpness: 0.35),
        ]) { [rigid] in rigid.impactOccurred(intensity: 0.7 + 0.3 * CGFloat(k)) }
    }

    /// It swings open: one deep beat and a trail of light ones.
    func innerOpen() {
        guard isOn else { return }
        var events = [transient(at: 0, intensity: 1, sharpness: 0.25), continuous(at: 0.01, duration: 0.35, intensity: 0.6, sharpness: 0.15)]
        for i in 0..<6 { events.append(transient(at: 0.25 + Double(i) * 0.08, intensity: 0.5 - 0.06 * Float(i), sharpness: 0.85)) }
        play(events) { [heavy] in heavy.impactOccurred(intensity: 1) }
    }

    /// A bottle set down in the collection: glass on wood, one soft, heavy beat.
    func keep() {
        guard isOn else { return }
        play([
            transient(at: 0, intensity: 0.85, sharpness: 0.2),
            transient(at: 0.06, intensity: 0.35, sharpness: 0.5),
        ]) { [soft] in soft.impactOccurred(intensity: 1) }
    }

    /// The value counting up: a run of ticks that slows as the number lands.
    func countUp(duration: Double) {
        guard isOn else { return }
        let ticks = max(6, Int(duration * 16))
        let events = (0..<ticks).map { i in
            // Bunched at the start, spreading out: the counter slowing down.
            let k = Double(i) / Double(ticks - 1)
            return transient(at: duration * (1 - pow(1 - k, 2.2)) * 0.96, intensity: 0.28 + 0.2 * Float(k), sharpness: 0.75)
        }
        play(events) { [light] in light.impactOccurred(intensity: 0.5) }
    }

    // MARK: - Pattern helpers

    private func transient(at time: TimeInterval, intensity: Float, sharpness: Float) -> CHHapticEvent {
        CHHapticEvent(eventType: .hapticTransient, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
        ], relativeTime: time)
    }

    private func continuous(at time: TimeInterval, duration: TimeInterval, intensity: Float, sharpness: Float) -> CHHapticEvent {
        CHHapticEvent(eventType: .hapticContinuous, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
        ], relativeTime: time, duration: duration)
    }

    private func play(_ events: [CHHapticEvent], curves: [CHHapticParameterCurve] = [], fallback: () -> Void) {
        guard let engine, let pattern = try? CHHapticPattern(events: events, parameterCurves: curves),
              let player = try? engine.makePlayer(with: pattern)
        else { fallback(); return }
        do {
            try engine.start()
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            fallback()
        }
    }
}


extension View {
    /// `.sensoryFeedback` that stays quiet while Haptics is off in Profile.
    func hapticFeedback<T: Equatable>(_ feedback: SensoryFeedback, trigger: T, condition: @escaping (T, T) -> Bool = { _, _ in true }) -> some View {
        modifier(HapticFeedbackModifier(feedback: feedback, trigger: trigger, condition: condition))
    }
}

private struct HapticFeedbackModifier<T: Equatable>: ViewModifier {
    let feedback: SensoryFeedback
    let trigger: T
    let condition: (T, T) -> Bool
    @AppStorage(Haptics.offKey) private var off = false

    func body(content: Content) -> some View {
        content.sensoryFeedback(trigger: trigger) { old, new in
            !off && condition(old, new) ? feedback : nil
        }
    }
}
