import SwiftUI

/// One motion vocabulary for the whole app.
///
/// Rules (Apple fluid-interface talks + Emil Kowalski's craft notes):
/// - Springs for anything touchable, critically damped by default.
/// - Bounce only when a gesture carried momentum into the motion.
/// - Utility screens stay quick and quiet; the rip is where motion gets to perform.
/// - Reduce Motion swaps movement for cross-fades, never removes feedback.
enum Motion {
    /// Default UI movement. No overshoot.
    static let standard = Animation.spring(response: 0.4, dampingFraction: 1)
    /// Small, frequent changes (selection, toggles).
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 1)
    /// After a flick, throw or tear: carries a little momentum.
    static let momentum = Animation.spring(response: 0.42, dampingFraction: 0.78)
    /// Sheets and panels rising from the bottom edge.
    static let sheet = Animation.spring(response: 0.36, dampingFraction: 0.86)
    /// The card flip: weighty, settles with a single soft overshoot.
    static let flip = Animation.spring(response: 0.62, dampingFraction: 0.8)
    /// Press feedback: strong ease-out, short.
    static let press = Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.16)
    /// Entrances on rare surfaces (first appearance of a screen).
    static let enter = Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.32)
    /// Fades used in place of movement under Reduce Motion.
    static let fade = Animation.easeOut(duration: 0.2)

    /// Apple's momentum projection: where a flick would come to rest.
    static func project(velocity: CGFloat, decelerationRate: CGFloat = 0.998) -> CGFloat {
        (velocity / 1000) * decelerationRate / (1 - decelerationRate)
    }

    /// Progressive resistance past a boundary.
    static func rubberband(_ overshoot: CGFloat, dimension: CGFloat, constant: CGFloat = 0.55) -> CGFloat {
        (overshoot * dimension * constant) / (dimension + constant * abs(overshoot))
    }
}

extension View {
    /// Fade-and-rise entrance, with an optional stagger index. Fades only under Reduce Motion.
    func entrance(_ visible: Bool, index: Int = 0, reduceMotion: Bool) -> some View {
        self
            .opacity(visible ? 1 : 0)
            .offset(y: visible || reduceMotion ? 0 : 10)
            .animation(reduceMotion ? Motion.fade : Motion.enter.delay(Double(index) * 0.05), value: visible)
    }
}
