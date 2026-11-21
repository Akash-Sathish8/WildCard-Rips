import Foundation

/// The volatility solver from packages/core/src/packs/volatility.ts, for the in-app mock server:
/// w ∝ (min/v)^α · exp(−κ · ln(v/price)²), α found by bisection so the level pays its own target
/// (pack target + EV_OFFSET_BPS). κ > 0 pulls odds toward the price (Steady); κ < 0 pushes them out
/// to the tails (Wild). Keep the constants in step with the server.
enum VolatilitySolver {
    static let maxWeight = 1_000_000
    static let offsetBps: [Volatility: Int] = [.steady: -200, .classic: 0, .wild: 200]
    static let kappa: [Volatility: Double] = [.steady: 1.5, .classic: 0, .wild: -0.8]

    /// Weights for `level`, or nil when even κ = 0 can't land within 0.5% of its target.
    static func weights(values: [Int64], price: Int64, targetBps: Int, level: Volatility) -> [Int]? {
        guard !values.isEmpty, values.allSatisfy({ $0 > 0 }) else { return nil }
        let target = targetBps + offsetBps[level]!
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

    private static func solve(values: [Int64], price: Int64, target: Int, kappa: Double) -> [Int]? {
        let minV = Double(values.min()!)
        let p = Double(price)
        let shape = values.map { kappa == 0 ? 1 : exp(-kappa * pow(log(Double($0) / p), 2)) }
        func weightsFor(_ alpha: Double) -> [Int] {
            let raw = values.indices.map { pow(minV / Double(values[$0]), alpha) * shape[$0] }
            let top = raw.max()!
            return raw.map { min(maxWeight, max(1, Int((Double(maxWeight) * $0 / top).rounded()))) }
        }
        var lo = -8.0, hi = 8.0
        for _ in 0..<60 {
            let mid = (lo + hi) / 2
            if ratioBps(values: values, weights: weightsFor(mid), price: price) > target { lo = mid } else { hi = mid }
        }
        let w = weightsFor((lo + hi) / 2)
        return abs(ratioBps(values: values, weights: w, price: price) - target) <= 50 ? w : nil
    }
}
