import CoreHaptics
import UIKit

/// Haptics fire on the same frame as the visual they belong to (causality +
/// harmony), and only on meaningful beats (utility).
@MainActor
final class Haptics {
    static let shared = Haptics()

    private var engine: CHHapticEngine?
    private var tearPlayer: CHHapticAdvancedPatternPlayer?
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

    /// One "tooth" of the foil tearing. Intensity rises as the tear progresses.
    func tearTick(progress: Double) {
        rigid.impactOccurred(intensity: 0.35 + 0.5 * min(max(progress, 0), 1))
    }

    /// The pack giving way.
    func tearComplete() {
        heavy.impactOccurred(intensity: 1)
    }

    /// Card landing in place after rising from the pack.
    func land() { soft.impactOccurred(intensity: 0.8) }

    /// Heartbeat pulses for the build-up before a hit. `beats` scales with rarity.
    func heartbeat(beats: Int, intensity: Float) {
        var events: [CHHapticEvent] = []
        for i in 0..<beats {
            let t = Double(i) * 0.62
            let gain = intensity * (0.75 + 0.25 * Float(i) / Float(max(beats - 1, 1)))
            events.append(transient(at: t, intensity: gain, sharpness: 0.25))
            events.append(transient(at: t + 0.14, intensity: gain * 0.6, sharpness: 0.2))
        }
        play(events) { [heavy] in heavy.impactOccurred(intensity: CGFloat(intensity)) }
    }

    /// The flip. Hits get a swell that blooms with the light.
    func reveal(_ rarity: Rarity) {
        switch rarity {
        case .common, .uncommon:
            rigid.impactOccurred(intensity: 0.6)
        case .rare:
            play([transient(at: 0, intensity: 0.9, sharpness: 0.6), continuous(at: 0.02, duration: 0.35, intensity: 0.5, sharpness: 0.3)]) { [notify] in notify.notificationOccurred(.success) }
        case .epic:
            play([transient(at: 0, intensity: 1, sharpness: 0.7), continuous(at: 0.02, duration: 0.6, intensity: 0.7, sharpness: 0.35)]) { [notify] in notify.notificationOccurred(.success) }
        case .legendary:
            play([
                transient(at: 0, intensity: 1, sharpness: 0.8),
                continuous(at: 0.02, duration: 0.9, intensity: 0.9, sharpness: 0.4),
                transient(at: 0.45, intensity: 0.8, sharpness: 0.5),
            ]) { [heavy] in heavy.impactOccurred(intensity: 1) }
        }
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
