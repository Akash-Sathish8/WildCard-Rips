import CoreMotion
import Observation
import SwiftUI

/// Device tilt mapped to -1...1 on each axis, smoothed. Drives foil and glint
/// highlights so packs and holders catch the light as the phone moves.
@MainActor
@Observable
final class TiltMotion {
    private(set) var tilt: CGSize = .zero
    private let manager = CMMotionManager()
    private var reference: CMAttitude?

    func start() {
        guard manager.isDeviceMotionAvailable, !manager.isDeviceMotionActive else { return }
        manager.deviceMotionUpdateInterval = 1 / 60
        manager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let self, let motion else { return }
            if self.reference == nil { self.reference = motion.attitude.copy() as? CMAttitude }
            let attitude = motion.attitude
            if let ref = self.reference { attitude.multiply(byInverseOf: ref) }
            let x = max(-1, min(1, attitude.roll / 0.5))
            let y = max(-1, min(1, attitude.pitch / 0.5))
            // Low-pass so the light drifts rather than jitters.
            self.tilt = CGSize(width: self.tilt.width * 0.85 + x * 0.15, height: self.tilt.height * 0.85 + y * 0.15)
        }
    }

    func stop() {
        manager.stopDeviceMotionUpdates()
        reference = nil
    }
}
