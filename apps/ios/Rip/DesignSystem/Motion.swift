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
    static var standard: Animation { Animation.spring(response: 0.4, dampingFraction: 1).paced }
    /// Small, frequent changes (selection, toggles).
    static var snappy: Animation { Animation.spring(response: 0.28, dampingFraction: 1).paced }
    /// After a flick, throw or tear: carries a little momentum.
    static var momentum: Animation { Animation.spring(response: 0.42, dampingFraction: 0.78).paced }
    /// Sheets and panels rising from the bottom edge.
    static var sheet: Animation { Animation.spring(response: 0.36, dampingFraction: 0.86).paced }
    /// The card flip: weighty, settles with a single soft overshoot.
    static var flip: Animation { Animation.spring(response: 0.62, dampingFraction: 0.8).paced }
    /// Press feedback: strong ease-out, short.
    static var press: Animation { Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.16).paced }
    /// Entrances on rare surfaces (first appearance of a screen).
    static var enter: Animation { Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.32).paced }
    /// Fades used in place of movement under Reduce Motion.
    static var fade: Animation { Animation.easeOut(duration: 0.2).paced }

    /// Apple's momentum projection: where a flick would come to rest.
    static func project(velocity: CGFloat, decelerationRate: CGFloat = 0.998) -> CGFloat {
        (velocity / 1000) * decelerationRate / (1 - decelerationRate)
    }

    /// Progressive resistance past a boundary.
    static func rubberband(_ overshoot: CGFloat, dimension: CGFloat, constant: CGFloat = 0.55) -> CGFloat {
        (overshoot * dimension * constant) / (dimension + constant * abs(overshoot))
    }
}

extension Animation {
    /// This animation on the demo clock (`Demo.timeScale`); unchanged outside slow-motion shoots.
    /// Apply it outermost, so any delay is slowed too.
    var paced: Animation { Demo.timeScale == 1 ? self : speed(1 / Demo.timeScale) }
}

extension Spring {
    /// This spring on the demo clock.
    var paced: Spring { Demo.timeScale == 1 ? self : Spring(duration: duration * Demo.timeScale, bounce: bounce) }
}

extension View {
    /// Fade-and-rise entrance, with an optional stagger index. Fades only under Reduce Motion.
    func entrance(_ visible: Bool, index: Int = 0, reduceMotion: Bool) -> some View {
        self
            .opacity(visible ? 1 : 0)
            .offset(y: visible || reduceMotion ? 0 : 10)
            .animation(reduceMotion ? Motion.fade : Motion.enter.delay(Demo.seconds(Double(index) * 0.05)), value: visible)
    }
}
