import CoreHaptics
import UIKit

/// Haptics fire on the same frame as the visual they belong to (causality +
/// harmony), and only on meaningful beats (utility).
@MainActor
final class Haptics {
    static let shared = Haptics()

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

    func tap() { light.impactOccurred(intensity: 0.7) }
    func select() { selection.selectionChanged() }
    func success() { notify.notificationOccurred(.success) }
    func warning() { notify.notificationOccurred(.warning) }
    func error() { notify.notificationOccurred(.error) }

    // MARK: - Vault

    /// A mine clamping onto the door: a hard metal clack.
    func mineSet() {
        rigid.impactOccurred(intensity: 0.85)
    }

    /// One blink of the arming lights. Firmer as the countdown speeds up.
    func armTick(progress: Double) {
        rigid.impactOccurred(intensity: 0.3 + 0.5 * CGFloat(min(max(progress, 0), 1)))
    }

    /// The mines going off in a chain: a hit per mine, then a long low rumble.
    func detonate(count: Int, stagger: Double) {
        var events = (0..<count).map { transient(at: Double($0) * stagger, intensity: 1, sharpness: 0.35) }
        events.append(continuous(at: 0.02, duration: 0.9, intensity: 0.85, sharpness: 0.1))
        play(events) { [heavy] in heavy.impactOccurred(intensity: 1) }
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

    private func play(_ events: [CHHapticEvent], fallback: () -> Void) {
        guard let engine, let pattern = try? CHHapticPattern(events: events, parameters: []),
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
