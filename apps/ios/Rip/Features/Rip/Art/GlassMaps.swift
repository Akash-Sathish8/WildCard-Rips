import CoreGraphics
import Foundation
import UIKit

/// Surface maps for a bottle cutout, so a flat photo can be lit like glass. Port of
/// apps/web/src/art/glass/maps.ts (same algorithm, same constants; see its notes):
/// height from a Euclidean distance transform of the alpha, normals from its slope, the body
/// (holds liquid) under the narrow neck and cap, and the juice's median colour.
nonisolated struct SurfaceMaps: Sendable {
    let width: Int
    let height: Int
    /// RGBA8: rgb = normal (xyz mapped 0...255), a = height.
    let normals: [UInt8]
    /// RGBA8: r = body, g = cap/neck, b = edge (glass wall), a = silhouette.
    let regions: [UInt8]
    let bodyTop: Double
    let bodyBottom: Double
    /// The juice colour, 0...1.
    let tint: (Double, Double, Double)

    /// How visible the juice is: clear or coloured juice shows a surface; black, very dark or grey
    /// (opaque, lacquered, metal) bottles don't (liquidVisibility in GlassLayer.ts).
    var liquid: Double {
        let (r, g, b) = tint
        let luma = 0.299 * r + 0.587 * g + 0.114 * b
        let mx = max(r, g, b)
        let sat = mx > 0 ? (mx - min(r, g, b)) / mx : 0
        func smooth(_ e0: Double, _ e1: Double, _ x: Double) -> Double {
            let t = min(1, max(0, (x - e0) / (e1 - e0)))
            return t * t * (3 - 2 * t)
        }
        return smooth(0.22, 0.4, luma) * smooth(0.12, 0.28, sat)
    }

    var normalsImage: CGImage? { Self.image(normals, width, height) }
    var regionsImage: CGImage? { Self.image(regions, width, height) }

    private static func image(_ bytes: [UInt8], _ w: Int, _ h: Int) -> CGImage? {
        guard w > 0, h > 0, let provider = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4,
                       space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }
}

nonisolated enum GlassMaps {
    /// Felzenszwalb–Huttenlocher squared distance transform of one line, in place into `d`.
    private static func edt1d(_ f: [Double], _ n: Int, _ d: inout [Double], _ v: inout [Int], _ z: inout [Double]) {
        let inf = 1e20
        var k = 0
        v[0] = 0
        z[0] = -inf
        z[1] = inf
        for q in 1..<n {
            var s = (f[q] + Double(q * q) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
            while s <= z[k] {
                k -= 1
                s = (f[q] + Double(q * q) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
            }
            k += 1
            v[k] = q
            z[k] = s
            z[k + 1] = inf
        }
        k = 0
        for q in 0..<n {
            while z[k + 1] < Double(q) { k += 1 }
            let dq = Double(q - v[k])
            d[q] = dq * dq + f[v[k]]
        }
    }

    /// Distance from each inside pixel to the nearest outside one (the border counts as outside).
    static func distanceInside(_ inside: [UInt8], _ w: Int, _ h: Int) -> [Double] {
        let inf = 1e20
        let n = max(w, h) + 2
        var f = [Double](repeating: 0, count: n)
        var d = [Double](repeating: 0, count: n)
        var v = [Int](repeating: 0, count: n)
        var z = [Double](repeating: 0, count: n + 1)
        var grid = [Double](repeating: 0, count: w * h)
        for x in 0..<w {
            f[0] = 0
            for y in 0..<h { f[y + 1] = inside[y * w + x] != 0 ? inf : 0 }
            f[h + 1] = 0
            edt1d(f, h + 2, &d, &v, &z)
            for y in 0..<h { grid[y * w + x] = d[y + 1] }
        }
        var out = [Double](repeating: 0, count: w * h)
        for y in 0..<h {
            f[0] = 0
            for x in 0..<w { f[x + 1] = grid[y * w + x] }
            f[w + 1] = 0
            edt1d(f, w + 2, &d, &v, &z)
            for x in 0..<w { out[y * w + x] = inside[y * w + x] != 0 ? d[x + 1].squareRoot() : 0 }
        }
        return out
    }

    /// Rows where the wide body sits under the narrow neck (findBody in maps.ts).
    static func findBody(_ inside: [UInt8], _ w: Int, _ h: Int) -> (top: Int, bottom: Int) {
        var widths = [Int](repeating: 0, count: h)
        var bottom = -1
        for y in 0..<h {
            var c = 0
            for x in 0..<w { c += Int(inside[y * w + x]) }
            widths[y] = c
            if c > 0 { bottom = y }
        }
        guard bottom >= 0 else { return (0, 0) }
        let widest = Double(widths.max() ?? 0)
        var top = bottom
        var narrowRun = 0
        var y = bottom
        while y >= 0 {
            if Double(widths[y]) >= widest * 0.6 {
                top = y
                narrowRun = 0
            } else {
                narrowRun += 1
                if narrowRun > max(2, Int((Double(h) * 0.015).rounded())) { break }
            }
            y -= 1
        }
        return (top, bottom)
    }

    static func build(rgba: [UInt8], width w: Int, height h: Int, alphaCut: UInt8 = 96) -> SurfaceMaps {
        var inside = [UInt8](repeating: 0, count: w * h)
        for i in 0..<(w * h) { inside[i] = rgba[i * 4 + 3] >= alphaCut ? 1 : 0 }
        let dist = distanceInside(inside, w, h)
        let maxDist = dist.max() ?? 0
        let bevel = max(2, maxDist * 0.55)
        var hf = [Double](repeating: 0, count: w * h)
        for i in 0..<(w * h) where inside[i] != 0 {
            let t = min(1, dist[i] / bevel)
            hf[i] = (1 - (1 - t) * (1 - t)).squareRoot()
        }
        let (top, bottom) = findBody(inside, w, h)
        var normals = [UInt8](repeating: 0, count: w * h * 4)
        var regions = [UInt8](repeating: 0, count: w * h * 4)
        let strength = 2.2
        let wall = max(1.5, maxDist * 0.12)
        for y in 0..<h {
            for x in 0..<w {
                let i = y * w + x
                let o = i * 4
                guard inside[i] != 0 else { continue }
                let l = hf[y * w + max(0, x - 1)]
                let r = hf[y * w + min(w - 1, x + 1)]
                let u = hf[max(0, y - 1) * w + x]
                let dn = hf[min(h - 1, y + 1) * w + x]
                var nx = -(r - l) * strength * 0.5 * (bevel / 2)
                var ny = -(dn - u) * strength * 0.5 * (bevel / 2)
                var nz = 1.0
                let len = (nx * nx + ny * ny + nz * nz).squareRoot()
                nx /= len; ny /= len; nz /= len
                normals[o] = UInt8(((nx * 0.5 + 0.5) * 255).rounded())
                normals[o + 1] = UInt8(((ny * 0.5 + 0.5) * 255).rounded())
                normals[o + 2] = UInt8(((nz * 0.5 + 0.5) * 255).rounded())
                normals[o + 3] = UInt8((hf[i] * 255).rounded())
                let inBody = y >= top && y <= bottom
                let isWall = dist[i] < wall
                regions[o] = inBody && !isWall ? 255 : 0
                regions[o + 1] = inBody ? 0 : 255
                regions[o + 2] = isWall ? 255 : 0
                regions[o + 3] = 255
            }
        }
        // The juice: median colour of the body's opaque pixels.
        var rs: [UInt8] = [], gs: [UInt8] = [], bs: [UInt8] = []
        for i in 0..<(w * h) where regions[i * 4] != 0 && rgba[i * 4 + 3] >= 200 {
            rs.append(rgba[i * 4]); gs.append(rgba[i * 4 + 1]); bs.append(rgba[i * 4 + 2])
        }
        func median(_ a: [UInt8]) -> Double { Double(a.sorted()[a.count / 2]) / 255 }
        let tint = rs.isEmpty ? (0.86, 0.64, 0.3) : (median(rs), median(gs), median(bs))
        return SurfaceMaps(width: w, height: h, normals: normals, regions: regions,
                           bodyTop: h > 0 ? Double(top) / Double(h) : 0,
                           bodyBottom: h > 0 ? Double(bottom + 1) / Double(h) : 0, tint: tint)
    }

    /// Maps for a photo, at 256 px on its long side. Off the main actor; nil if unreadable.
    static func maps(for image: UIImage) -> SurfaceMaps? {
        guard let cg = image.cgImage else { return nil }
        let k = 256 / Double(max(cg.width, cg.height))
        let w = max(1, Int((Double(cg.width) * k).rounded()))
        let h = max(1, Int((Double(cg.height) * k).rounded()))
        var bytes = [UInt8](repeating: 0, count: w * h * 4)
        let drawn = bytes.withUnsafeMutableBytes { raw -> Bool in
            guard let ctx = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            ctx.interpolationQuality = .high
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard drawn else { return nil }
        // Un-premultiply, so the juice's colour isn't darkened at soft edges.
        for i in stride(from: 0, to: bytes.count, by: 4) where bytes[i + 3] > 0 && bytes[i + 3] < 255 {
            let a = Double(bytes[i + 3]) / 255
            for c in 0..<3 { bytes[i + c] = UInt8(min(255, (Double(bytes[i + c]) / a).rounded())) }
        }
        return build(rgba: bytes, width: w, height: h)
    }
}

/// The liquid's surface as a damped pendulum, in closed form (slosh.ts): the swing `t` seconds
/// after a kick from rest. A pure function of time, so SwiftUI can draw it from a TimelineView.
nonisolated enum Slosh {
    static let frequency = 2.4
    static let damping = 0.18
    static let limit = 0.5

    static func afterKick(_ t: Double, kick: Double) -> Double {
        guard t > 0 else { return 0 }
        let w = 2 * Double.pi * frequency
        let z = min(damping, 0.999)
        let wd = w * (1 - z * z).squareRoot()
        let x = (kick / wd) * exp(-z * w * t) * sin(wd * t)
        return max(-limit, min(limit, x))
    }
}
