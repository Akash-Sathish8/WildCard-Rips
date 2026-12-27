import CryptoKit
import Foundation

/// On-device re-implementation of the server's draw (packages/core/src/fairness/fairness.ts).
/// Once a server seed is revealed, anyone can confirm a pull without trusting us.
///
///   commitment = sha256_hex(serverSeed)
///   hmac       = HMAC_SHA256(key: serverSeed utf8, msg: "\(clientSeed):\(nonce)")
///   roll       = uint256(hmac) mod totalWeight
///   winner     = first entry (ascending itemId) whose cumulative weight > roll
nonisolated enum FairnessVerifier {
    struct Draw: Equatable, Sendable {
        let hmacHex: String
        let roll: UInt64
        let totalWeight: UInt64
        let selectedIndex: Int
        let selectedItemId: String
    }

    /// The draw checks are nil when they couldn't run (no pool on the pull): "not checked", never failed.
    struct Report: Equatable, Sendable {
        let commitmentMatches: Bool
        let hmacMatches: Bool?
        let rollMatches: Bool?
        let winnerMatches: Bool?
        /// Whether the pull recorded provenance. Without it the proof covers the draw only, and the
        /// two checks below are nil: not recorded, not failed.
        var coversAwardAndOdds = false
        /// The unit awarded is the product drawn.
        var awardMatches: Bool? = nil
        /// The pool drawn from is the odds revision shown for the pull.
        var oddsShownMatch: Bool? = nil
        let recomputed: Draw?
        /// The draw wasn't re-run because the pool is missing.
        var isIncomplete: Bool { hmacMatches == nil || rollMatches == nil || winnerMatches == nil }
        /// Every check ran and passed. A pull without provenance is judged on the draw alone, as before.
        var isValid: Bool {
            commitmentMatches && hmacMatches == true && rollMatches == true && winnerMatches == true
                && awardMatches != false && oddsShownMatch != false
        }
        /// A check ran and failed. An incomplete report with a good commitment hasn't failed.
        var isFailed: Bool {
            !commitmentMatches || hmacMatches == false || rollMatches == false || winnerMatches == false
                || awardMatches == false || oddsShownMatch == false
        }
    }

    /// The two claims provenance adds, each on its own (@rip/fairness checkProvenance).
    static func checkProvenance(_ p: PullProvenance, recomputedWinnerId: String, awardedItemId: String?, poolOddsVersion: String) -> (award: Bool, oddsShown: Bool) {
        let d = p.display
        let award = p.v == 1
            && p.source.itemId == recomputedWinnerId
            && p.award.itemId == awardedItemId
            && p.award.itemId != p.source.itemId
            && !p.source.product.hash.isEmpty
            && p.source.product.hash == p.award.product.hash
        let oddsShown = p.v == 1
            && d.oddsVersion == poolOddsVersion
            && d.revisionOddsVersion == poolOddsVersion
            && (d.acceptedOddsVersion == nil || d.acceptedOddsVersion == d.oddsVersion)
            && (d.acceptedOfferVersion == nil || d.acceptedOfferVersion == d.offerVersion)
        return (award, oddsShown)
    }

    /// The server's rule for a client seed: ^[A-Za-z0-9_-]{1,64}$ (as @rip/fairness isValidClientSeed).
    static func isValidClientSeed(_ seed: String) -> Bool {
        (1...64).contains(seed.count) && seed.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
    }

    static func sha256Hex(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func hmac(serverSeed: String, clientSeed: String, nonce: Int) -> [UInt8] {
        let key = SymmetricKey(data: Data(serverSeed.utf8))
        let mac = HMAC<SHA256>.authenticationCode(for: Data("\(clientSeed):\(nonce)".utf8), using: key)
        return Array(mac)
    }

    static func hex(_ bytes: [UInt8]) -> String { bytes.map { String(format: "%02x", $0) }.joined() }

    /// Big-endian 256-bit integer mod `modulus`, without a big-int library.
    static func mod(_ bytes: [UInt8], _ modulus: UInt64) -> UInt64 {
        precondition(modulus > 0)
        var r: UInt64 = 0
        for b in bytes {
            let (hi, lo) = r.multipliedFullWidth(by: 256)
            let (sum, carry) = lo.addingReportingOverflow(UInt64(b))
            r = modulus.dividingFullWidth((hi + (carry ? 1 : 0), sum)).remainder
        }
        return r
    }

    static func canonical(_ pool: [PoolEntry]) -> [PoolEntry] {
        // Plain code-unit ordering, matching JavaScript's < on strings for ASCII ids.
        pool.sorted { Array($0.itemId.utf16).lexicographicallyPrecedes(Array($1.itemId.utf16)) }
    }

    /// sha256_hex of one `itemId:weight` line per entry (each ending in a newline), in canonical
    /// order: the odds version the server checks a purchase against (@rip/fairness oddsVersionOf).
    static func oddsVersion(_ pool: [PoolEntry]) -> String {
        sha256Hex(canonical(pool).map { "\($0.itemId):\($0.weight)\n" }.joined())
    }

    static func draw(serverSeed: String, clientSeed: String, nonce: Int, pool: [PoolEntry]) -> Draw? {
        let ordered = canonical(pool)
        let total = ordered.reduce(UInt64(0)) { $0 + UInt64(max($1.weight, 0)) }
        guard total > 0 else { return nil }
        let mac = hmac(serverSeed: serverSeed, clientSeed: clientSeed, nonce: nonce)
        let roll = mod(mac, total)
        var cumulative: UInt64 = 0
        for (i, entry) in ordered.enumerated() {
            cumulative += UInt64(entry.weight)
            if roll < cumulative {
                return Draw(hmacHex: hex(mac), roll: roll, totalWeight: total, selectedIndex: i, selectedItemId: entry.itemId)
            }
        }
        return nil
    }

    /// Verify a pull's proof. Requires the revealed server seed.
    static func verify(_ proof: FairnessProof, serverSeed: String) -> Report {
        let commitment = sha256Hex(serverSeed) == proof.serverSeedHash
        let provenance = proof.provenance
        let covers = provenance != nil
        guard let pool = proof.poolSnapshot else {
            // Lists (GET /vault) leave the pool out: nothing to re-run, which is not a failure.
            return Report(commitmentMatches: commitment, hmacMatches: nil, rollMatches: nil, winnerMatches: nil, coversAwardAndOdds: covers, recomputed: nil)
        }
        guard let d = draw(serverSeed: serverSeed, clientSeed: proof.clientSeed, nonce: proof.nonce, pool: pool) else {
            // A pool that is there but empty or weightless can't have produced this pull.
            return Report(commitmentMatches: commitment, hmacMatches: false, rollMatches: false, winnerMatches: false,
                          coversAwardAndOdds: covers, awardMatches: covers ? false : nil, oddsShownMatch: covers ? false : nil, recomputed: nil)
        }
        let extra = provenance.map {
            checkProvenance($0, recomputedWinnerId: d.selectedItemId, awardedItemId: proof.awardedItemId, poolOddsVersion: oddsVersion(pool))
        }
        return Report(
            commitmentMatches: commitment,
            hmacMatches: d.hmacHex == proof.hmacHex,
            rollMatches: String(d.roll) == proof.roll,
            winnerMatches: d.selectedItemId == proof.selectedItemId,
            coversAwardAndOdds: covers,
            awardMatches: extra?.award,
            oddsShownMatch: extra?.oddsShown,
            recomputed: d
        )
    }
}
