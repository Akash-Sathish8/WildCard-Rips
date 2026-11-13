import SwiftUI

/// The vault opening's time.
///
/// Normally it's real time: each beat sleeps, then the next one fires. Under DEMO_FREEZE_AT
/// (Debug only) it's a virtual clock instead: the sequence runs beat by beat without waiting,
/// each beat stamped with its own time, and stops at the frozen moment; every animation it
/// starts is held at the point it would have reached by then. The web port draws the same
/// frame from the same times (apps/web parity).
@MainActor
final class VaultClock {
    /// Seconds since the opening started, on the virtual clock (frozen runs only).
    private(set) var elapsed: Double = 0

    var frozen: Bool { Demo.freezeAt != nil }

    func reset() { elapsed = 0 }

    /// A timestamp for something happening now.
    var now: Date { frozen ? Demo.frozenEpoch.addingTimeInterval(elapsed) : Demo.now }

    /// Seconds from a timestamp of this clock to the frozen moment; long past when there's no
    /// timestamp yet. nil when time runs.
    func sinceFrozen(_ date: Date?) -> Double? {
        guard let freezeAt = Demo.freezeAt else { return nil }
        guard let date else { return 1_000 }
        return freezeAt - date.timeIntervalSince(Demo.frozenEpoch)
    }

    /// Sleeps, then reports whether the sequence should keep going. Frozen, it only lets
    /// SwiftUI draw this beat, moves the clock on, and stops once that passes the frozen moment.
    func pause(_ seconds: Double) async -> Bool {
        guard let freezeAt = Demo.freezeAt else {
            try? await Task.sleep(for: .seconds(seconds))
            return !Task.isCancelled
        }
        try? await Task.sleep(for: .milliseconds(30))
        guard !Task.isCancelled else { return false }
        elapsed += seconds
        return elapsed <= freezeAt + 1e-6
    }

    /// `.spring(response:dampingFraction:)` (with an optional delay), held at the frozen moment.
    /// Springs get their own held form: SwiftUI's springs, asked for one moment over and over,
    /// don't settle where they would have by then.
    func heldSpring(response: Double, dampingFraction: Double, delay: Double = 0, since start: Double? = nil) -> Animation {
        let spring = Animation.spring(response: response, dampingFraction: dampingFraction).delay(delay)
        guard let freezeAt = Demo.freezeAt else { return spring }
        return Animation(HeldSpring(response: response, damping: dampingFraction, delay: delay, at: freezeAt - (start ?? elapsed)))
    }

    /// `.easeInOut(duration:).repeatForever(autoreverses: true)`, held at the frozen moment (as
    /// with springs, SwiftUI's own repeat doesn't hold where it would have been).
    func heldRepeat(duration: Double, since start: Double? = nil) -> Animation {
        let repeating = Animation.easeInOut(duration: duration).repeatForever(autoreverses: true)
        guard let freezeAt = Demo.freezeAt else { return repeating }
        return Animation(HeldRepeat(duration: duration, at: freezeAt - (start ?? elapsed)))
    }

    /// The animation, held where it stands at the frozen moment (frozen runs); unchanged
    /// otherwise. `start` is when it began on this clock; nil = now.
    func held(_ animation: Animation, since start: Double? = nil) -> Animation {
        guard let freezeAt = Demo.freezeAt else { return animation }
        return Animation(HeldAnimation(base: animation, at: freezeAt - (start ?? elapsed)))
    }
}

/// An animation stopped at one moment of its run: every frame shows it `at` seconds in. Once
/// that's past its end it simply finishes.
struct HeldAnimation: CustomAnimation {
    let base: Animation
    let at: TimeInterval

    func animate<V: VectorArithmetic>(value: V, time _: TimeInterval, context: inout AnimationContext<V>) -> V? {
        base.animate(value: value, time: max(0, at), context: &context)
    }

    static func == (a: HeldAnimation, b: HeldAnimation) -> Bool { a.at == b.at && a.base == b.base }
    func hash(into hasher: inout Hasher) { hasher.combine(at) }
}

/// A damped spring (stiffness (2π/response)², mass 1) from rest, stopped `at` seconds in.
struct HeldSpring: CustomAnimation {
    let response: Double
    let damping: Double
    let delay: Double
    let at: TimeInterval

    func animate<V: VectorArithmetic>(value: V, time _: TimeInterval, context _: inout AnimationContext<V>) -> V? {
        let t = at - delay
        guard t > 0 else { return .zero }
        let w0 = 2 * Double.pi / response
        let x: Double
        if damping < 1 {
            let wd = w0 * (1 - damping * damping).squareRoot()
            x = exp(-damping * w0 * t) * (cos(wd * t) + damping * w0 / wd * sin(wd * t))
        } else {
            x = exp(-w0 * t) * (1 + w0 * t)
        }
        // Settled: let it finish at its target.
        if abs(x) < 0.0005, t > response { return nil }
        var v = value
        v.scale(by: 1 - x)
        return v
    }
}

/// An ease-in-out that runs back and forth for ever, stopped `at` seconds in.
struct HeldRepeat: CustomAnimation {
    let duration: Double
    let at: TimeInterval

    func animate<V: VectorArithmetic>(value: V, time _: TimeInterval, context _: inout AnimationContext<V>) -> V? {
        guard at > 0, duration > 0 else { return .zero }
        let n = (at / duration).rounded(.down)
        let k = UnitCurve.easeInOut.value(at: at / duration - n)
        var v = value
        v.scale(by: Int(n) % 2 == 0 ? k : 1 - k)
        return v
    }
}
