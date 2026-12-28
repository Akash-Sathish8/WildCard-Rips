import Foundation
import Testing
import SceneKit
import UIKit
@testable import Rip

/// Same cases as apps/web/test/glass.test.ts and vault.test.ts, so both platforms light, slosh
/// and dress the vault the same way.
@Suite struct GlassMapsTests {
    /// A wide body (rows 10...39) under a narrow neck (rows 2...9), on a 20×42 canvas.
    private func bottle() -> (rgba: [UInt8], w: Int, h: Int) {
        let w = 20, h = 42
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        for y in 0..<h {
            for x in 0..<w {
                let neck = (2...9).contains(y) && (8...11).contains(x)
                let body = (10...39).contains(y) && (2...17).contains(x)
                guard neck || body else { continue }
                let o = (y * w + x) * 4
                let px: [UInt8] = body ? [220, 150, 60, 255] : [90, 90, 90, 255]
                for c in 0..<4 { rgba[o + c] = px[c] }
            }
        }
        return (rgba, w, h)
    }

    @Test func distanceGrowsTowardTheMiddle() {
        let w = 9, h = 9
        var inside = [UInt8](repeating: 0, count: w * h)
        for y in 1..<8 { for x in 1..<8 { inside[y * w + x] = 1 } }
        let d = GlassMaps.distanceInside(inside, w, h)
        #expect(d[0] == 0)
        #expect(abs(d[1 * w + 1] - 1) < 1e-6)
        #expect(abs(d[4 * w + 4] - 4) < 1e-6)
    }

    @Test func findsTheBodyUnderTheNeck() {
        let (rgba, w, h) = bottle()
        let inside = (0..<(w * h)).map { rgba[$0 * 4 + 3] > 0 ? UInt8(1) : 0 }
        let body = GlassMaps.findBody(inside, w, h)
        #expect(body.top == 10)
        #expect(body.bottom == 39)
    }

    @Test func marksRegionsNormalsAndJuice() {
        let (rgba, w, h) = bottle()
        let maps = GlassMaps.build(rgba: rgba, width: w, height: h)
        func region(_ x: Int, _ y: Int, _ c: Int) -> UInt8 { maps.regions[(y * w + x) * 4 + c] }
        func normal(_ x: Int, _ y: Int, _ c: Int) -> Double { Double(maps.normals[(y * w + x) * 4 + c]) / 255 * 2 - 1 }
        #expect(region(10, 25, 0) == 255) // body holds liquid
        #expect(region(10, 5, 1) == 255) // neck is cap
        #expect(region(0, 0, 3) == 0) // outside
        #expect(normal(2, 25, 0) < -0.2) // left wall faces left
        #expect(normal(17, 25, 0) > 0.2) // right wall faces right
        #expect(normal(10, 25, 2) > 0.95) // middle faces the camera
        #expect(abs(maps.tint.0 - 220.0 / 255) < 0.01)
        #expect(abs(maps.tint.2 - 60.0 / 255) < 0.01)
    }

    @Test func showsJuiceOnlyInClearGlass() {
        func maps(_ tint: (Double, Double, Double)) -> SurfaceMaps {
            SurfaceMaps(width: 0, height: 0, normals: [], regions: [], bodyTop: 0, bodyBottom: 0, tint: tint)
        }
        #expect(maps((0.86, 0.64, 0.3)).liquid > 0.9)
        #expect(maps((0.08, 0.08, 0.09)).liquid == 0)
        #expect(maps((0.1, 0.13, 0.22)).liquid == 0)
        #expect(maps((0.6, 0.6, 0.6)).liquid == 0)
    }

    @Test func sloshSwingsAndSettles() {
        #expect(Slosh.afterKick(0, kick: 2) == 0)
        #expect(Slosh.afterKick(0.08, kick: 2) > 0)
        #expect(abs(Slosh.afterKick(6, kick: 2)) < 0.001)
        #expect(abs(Slosh.afterKick(0.05, kick: 400)) <= Slosh.limit)
    }
}

@MainActor
@Suite struct VaultFinishTests {
    @Test func picksTheVaultByTier() {
        #expect(VaultFinish.forPack(tier: "minis", price: nil) == .steel)
        #expect(VaultFinish.forPack(tier: "Starter", price: nil) == .bronze)
        #expect(VaultFinish.forPack(tier: "core", price: nil) == .gold)
        #expect(VaultFinish.forPack(tier: "elite", price: nil) == .obsidian)
    }

    @Test func fallsBackToPrice() {
        #expect(VaultFinish.forPack(tier: nil, price: Cents(1_500)) == .steel)
        #expect(VaultFinish.forPack(tier: "", price: Cents(2_500)) == .bronze)
        #expect(VaultFinish.forPack(tier: nil, price: Cents(10_000)) == .gold)
        #expect(VaultFinish.forPack(tier: nil, price: Cents(50_000)) == .obsidian)
    }

    @Test func keepsTheTellOffByDefault() {
        #expect(VaultFlags.tell == false)
        #expect(VaultFlags.secondVault == true)
    }
}

@MainActor
@Suite struct ARBottleTests {
    @Test func traceAndSimplifyARectangle() {
        let w = 10, h = 8
        var m = [UInt8](repeating: 0, count: w * h)
        for y in 1...5 { for x in 2...6 { m[y * w + x] = 1 } }
        let poly = ARBottle.traceContour(m, w, h)
        #expect(poly.count == 16)
        let simple = ARBottle.simplify(poly, 0.5)
        #expect(simple.count == 4)
    }

    /// The real pipeline on a bottle cutout (dev photo when present, else a synthetic bottle
    /// silhouette so CI without gitignored dev photos exercises the full maps → USDZ → SCNScene path).
    @Test func buildsALifeSizeBottleFromAPhoto() throws {
        let image: UIImage
        if let url = Bundle.main.url(forResource: "chanel-bleu-de-chanel-edp-100", withExtension: "png", subdirectory: "BottlesDev"),
           let photo = UIImage(contentsOfFile: url.path) {
            image = photo
        } else {
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = false
            image = UIGraphicsImageRenderer(size: CGSize(width: 180, height: 260), format: format).image { ctx in
                let cg = ctx.cgContext
                cg.setFillColor(UIColor(red: 0.14, green: 0.22, blue: 0.34, alpha: 1).cgColor)
                // Cap, neck, and body centred with transparent padding on all sides.
                cg.fill(CGRect(x: 68, y: 20, width: 44, height: 34))
                cg.fill(CGRect(x: 78, y: 54, width: 24, height: 18))
                cg.fill(CGRect(x: 34, y: 72, width: 112, height: 168))
            }
        }
        let maps = try #require(GlassMaps.maps(for: image))
        let node = try #require(ARBottle.node(image: image, maps: maps, heightCm: 13))
        let shape = try #require(node.geometry as? SCNShape)
        #expect(shape.materials.count >= 5, "chamfered SCNShape has 5 geometry elements (front, back, side, front/back chamfers)")
        let file = try #require(ARBottle.usdz(node, name: "test-bottle"))
        print("AR_TEST_USDZ \(file.path)")
        let scene = try SCNScene(url: file, options: nil)
        let (lo, hi) = scene.rootNode.boundingBox
        let height = Double(hi.y - lo.y)
        #expect(abs(height - 0.13) < 0.01, "a 100 ml bottle stands about 13 cm, got \(height)")
        #expect(abs(Double(lo.y)) < 0.005, "stands on its base")
        #expect(Double(hi.z - lo.z) > 0.01, "has depth")
    }
}
