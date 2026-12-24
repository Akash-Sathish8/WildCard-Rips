import Foundation

/// The volatility solver from packages/core/src/packs/volatility.ts, for the in-app mock server:
/// w ∝ (min/v)^α · exp(−κ · ln(v/price)²), α found by bisection so the level pays its own target
/// (pack target + EV_OFFSET_BPS). κ > 0 pulls odds toward the price (Steady); κ < 0 pushes them out
/// to the tails (Wild). Keep the constants in step with the server.
enum VolatilitySolver {
    static let maxWeight = 1_000_000
    static let offsetBps: [Volatility: Int] = [.steady: -200, .classic: 0, .wild: 0]
    static let kappa: [Volatility: Double] = [.steady: 1.5, .classic: 0, .wild: -0.8]

    /// Weights for `level`, or nil when the profile can't land within 0.1% of its target.
    static func weights(values: [Int64], price: Int64, targetBps: Int, level: Volatility, centered: Bool = false) -> [Int]? {
        guard !values.isEmpty, values.allSatisfy({ $0 > 0 }) else { return nil }
        let target = targetBps + offsetBps[level]!
        if centered && level != .wild {
            return solve(values: values, price: price, target: target, kappa: level == .steady ? 6 : 0, centered: true)
        }
        let base = kappa[level]!
        for k in base == 0 ? [0] : [base, base / 2, base / 4, 0] {
            if let w = solve(values: values, price: price, target: target, kappa: k) { return w }
        }
        return nil
    }

    static func ratioBps(values: [Int64], weights: [Int], price: Int64) -> Int {
        let total = weights.reduce(Int64(0)) { $0 + Int64($1) }
        guard total > 0 else { return 0 }
        let sum = zip(values, weights).reduce(Int64(0)) { $0 + $1.0 * Int64($1.1) }
        return Int(sum * 10_000 / (total * price))
    }

    private static func solve(values: [Int64], price: Int64, target: Int, kappa: Double, centered: Bool = false) -> [Int]? {
        let minV = Double(values.min()!)
        let p = Double(price)
        let shape = values.map { value in
            let relative = Double(value) / p
            let boost = centered ? 1 + 7 * exp(-0.5 * pow((relative - 1) / 0.16, 2)) : 1
            return boost * exp(-kappa * pow(log(relative), 2))
        }
        func weightsFor(_ alpha: Double) -> [Int] {
            let raw = values.indices.map { pow(minV / Double(values[$0]), alpha) * shape[$0] }
            let top = raw.max()!
            return raw.map { min(maxWeight, max(1, Int((Double(maxWeight) * $0 / top).rounded()))) }
        }
        var hi = centered ? 24.0 : 8.0
        var lo = -hi
        for _ in 0..<60 {
            let mid = (lo + hi) / 2
            let weights = weightsFor(mid)
            let above: Bool
            if centered {
                let delta = zip(values, weights).reduce(Int64(0)) { sum, pair in
                    sum + Int64(pair.1) * (pair.0 * 10_000 - price * Int64(target))
                }
                above = delta > 0
            } else {
                above = ratioBps(values: values, weights: weights, price: price) > target
            }
            if above { lo = mid } else { hi = mid }
        }
        let w = weightsFor((lo + hi) / 2)
        return abs(ratioBps(values: values, weights: w, price: price) - target) <= 10 ? w : nil
    }
}
