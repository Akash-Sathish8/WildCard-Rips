import ARKit
import QuickLook
import SceneKit
import SwiftUI
import UIKit

/// Life-size bottles in AR, through AR Quick Look (the same experience the web app opens on
/// iPhone). A bottle is its photo's outline extruded into a slab (SceneKit's SCNShape, chamfered
/// edges): the photo on the front and, seen through the glass, the back; a lightly tinted glass
/// edge. Exported to USDZ on the device, nothing uploaded. Port of apps/web/src/art/ar.
nonisolated enum ARBottle {
    typealias Point = (x: Int, y: Int)

    // MARK: Outline (contour.ts)

    /// The largest 8-connected piece of the silhouette (stray specks dropped).
    static func largestBlob(_ inside: [UInt8], _ w: Int, _ h: Int) -> [UInt8] {
        var label = [Int32](repeating: 0, count: w * h)
        var best: Int32 = 0, bestSize = 0, next: Int32 = 0
        var stack: [Int] = []
        for i in 0..<(w * h) where inside[i] != 0 && label[i] == 0 {
            next += 1
            var size = 0
            stack.append(i)
            label[i] = next
            while let p = stack.popLast() {
                size += 1
                let x = p % w, y = p / w
                for dy in -1...1 {
                    for dx in -1...1 {
                        let nx = x + dx, ny = y + dy
                        guard nx >= 0, ny >= 0, nx < w, ny < h else { continue }
                        let q = ny * w + nx
                        if inside[q] != 0 && label[q] == 0 { label[q] = next; stack.append(q) }
                    }
                }
            }
            if size > bestSize { bestSize = size; best = next }
        }
        return label.map { $0 == best && best != 0 ? 1 : 0 }
    }

    private static let dirs: [(Int, Int)] = [(-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1)]

    /// The blob's outer edge, clockwise in image coordinates (Moore-neighbour tracing).
    static func traceContour(_ mask: [UInt8], _ w: Int, _ h: Int) -> [Point] {
        func at(_ x: Int, _ y: Int) -> Bool { x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] == 1 }
        guard let start = mask.firstIndex(of: 1) else { return [] }
        let sx = start % w, sy = start / w
        var out: [Point] = [(sx, sy)]
        var x = sx, y = sy, from = 0
        for _ in 0..<(w * h * 4) {
            var found = false
            for k in 1...8 {
                let d = (from + k) % 8
                let nx = x + dirs[d].0, ny = y + dirs[d].1
                if at(nx, ny) { x = nx; y = ny; from = (d + 5) % 8; found = true; break }
            }
            if !found || (x == sx && y == sy) { break }
            out.append((x, y))
        }
        return out
    }

    private static func perpendicular(_ p: Point, _ a: Point, _ b: Point) -> Double {
        let dx = Double(b.x - a.x), dy = Double(b.y - a.y)
        let len = (dx * dx + dy * dy).squareRoot()
        if len == 0 { return (Double((p.x - a.x) * (p.x - a.x) + (p.y - a.y) * (p.y - a.y))).squareRoot() }
        return abs(dy * Double(p.x) - dx * Double(p.y) + Double(b.x * a.y) - Double(b.y * a.x)) / len
    }

    private static func rdp(_ pts: ArraySlice<Point>, _ eps: Double) -> [Point] {
        guard pts.count >= 3, let first = pts.first, let last = pts.last else { return Array(pts) }
        var far = 0.0, index = pts.startIndex
        for i in pts.index(after: pts.startIndex)..<pts.index(before: pts.endIndex) {
            let d = perpendicular(pts[i], first, last)
            if d > far { far = d; index = i }
        }
        if far <= eps { return [first, last] }
        let left = rdp(pts[pts.startIndex...index], eps)
        let right = rdp(pts[index...], eps)
        return left.dropLast() + right
    }

    /// Ramer–Douglas–Peucker on the closed outline.
    static func simplify(_ poly: [Point], _ eps: Double) -> [Point] {
        guard poly.count >= 4 else { return poly }
        var far = 0, index = 0
        for i in 1..<poly.count {
            let d = (poly[i].x - poly[0].x) * (poly[i].x - poly[0].x) + (poly[i].y - poly[0].y) * (poly[i].y - poly[0].y)
            if d > far { far = d; index = i }
        }
        let a = rdp(poly[0...index], eps)
        let b = rdp(ArraySlice(Array(poly[index...]) + [poly[0]]), eps)
        return Array(a.dropLast() + b.dropLast())
    }

    /// An item's real height (metres): its category's `display.heightCm`, else 13 cm (realHeightM in contour.ts).
    static func realHeight(heightCm: Double?) -> Double {
        guard let cm = heightCm, cm > 0 else { return 0.13 }
        return cm / 100
    }

    // MARK: Model

    /// One bottle, standing on its base at the origin, facing +z. Nil if the photo can't be read.
    static func node(image: UIImage, maps: SurfaceMaps, heightCm: Double?) -> SCNNode? {
        let mw = maps.width, mh = maps.height
        let inside = (0..<(mw * mh)).map { maps.regions[$0 * 4 + 3] > 0 ? UInt8(1) : 0 }
        let outline = simplify(traceContour(largestBlob(inside, mw, mh), mw, mh), 0.8)
        guard outline.count >= 3, let cg = image.cgImage else { return nil }
        let minX = outline.map(\.x).min()!, maxX = outline.map(\.x).max()!
        let top = outline.map(\.y).min()!, bottom = outline.map(\.y).max()!
        let H = realHeight(heightCm: heightCm)
        let s = H / Double(max(1, bottom - top + 1))

        // y up, base at 0, centred on x.
        let path = UIBezierPath()
        for (i, p) in outline.enumerated() {
            let pt = CGPoint(x: (Double(p.x) + 0.5 - Double(minX + maxX + 1) / 2) * s, y: (Double(bottom) + 0.5 - Double(p.y)) * s)
            if i == 0 { path.move(to: pt) } else { path.addLine(to: pt) }
        }
        path.close()
        path.flatness = 0.0005
        let width = Double(maxX - minX + 1) * s
        let depth = max(0.012, width * 0.38)
        let shape = SCNShape(path: path, extrusionDepth: depth)
        shape.chamferRadius = min(0.004, width * 0.04) * 0.6

        // SceneKit maps the caps over the shape's bounds: give it the photo cropped to the outline.
        let k = Double(cg.width) / Double(mw)
        let crop = CGRect(x: Double(minX) * k, y: Double(top) * k, width: Double(maxX - minX + 1) * k, height: Double(bottom - top + 1) * k)
        let face = SCNMaterial()
        face.lightingModel = .physicallyBased
        face.diffuse.contents = cg.cropping(to: crop.integral) ?? cg
        face.roughness.contents = 0.25
        face.transparencyMode = .aOne
        let back = face.copy() as! SCNMaterial
        let edge = SCNMaterial()
        edge.lightingModel = .physicallyBased
        let (r, g, b) = maps.tint
        edge.diffuse.contents = UIColor(red: r + (1 - r) * 0.55, green: g + (1 - g) * 0.55, blue: b + (1 - b) * 0.55, alpha: 1)
        edge.roughness.contents = 0.05
        edge.transparency = 0.45
        // A chamfered SCNShape (.both) has 5 geometry elements: front, back, extruded side, front chamfer, back chamfer.
        shape.materials = [face, back, edge, edge, edge]

        let node = SCNNode(geometry: shape)
        node.name = "bottle"
        return node
    }

    /// The collection as one shelf unit: oak boards, bottles standing on them, left to right.
    static func shelf(_ bottles: [SCNNode], perShelf: Int = 4) -> SCNNode {
        let unit = SCNNode()
        let gap: Double = 0.05, rowGap: Double = 0.24, boardDepth: Double = 0.2, thick: Double = 0.018
        let widths: [Double] = bottles.map { n in
            let (lo, hi) = n.boundingBox
            return Double(hi.x) - Double(lo.x)
        }
        let rows = (bottles.count + perShelf - 1) / perShelf
        var rowWidth: Double = 0.5
        for r in 0..<rows {
            var w: Double = gap
            for i in (r * perShelf)..<min(bottles.count, r * perShelf + perShelf) { w += widths[i] + gap }
            rowWidth = r == 0 ? w : max(rowWidth, w)
        }
        let oak = SCNMaterial()
        oak.diffuse.contents = UIColor(red: 0.62, green: 0.46, blue: 0.3, alpha: 1)
        oak.roughness.contents = 0.7
        oak.lightingModel = .physicallyBased
        for r in 0..<rows {
            let y = Double(r) * rowGap
            let box = SCNBox(width: rowWidth, height: thick, length: boardDepth, chamferRadius: 0.002)
            box.materials = [oak]
            let board = SCNNode(geometry: box)
            board.position = SCNVector3(0, Float(y - thick / 2), 0)
            unit.addChildNode(board)
            var x: Double = -rowWidth / 2 + gap
            for i in (r * perShelf)..<min(bottles.count, r * perShelf + perShelf) {
                let cx: Double = x + widths[i] / 2
                bottles[i].position = SCNVector3(Float(cx), Float(y), 0)
                unit.addChildNode(bottles[i])
                x += widths[i] + gap
            }
        }
        return unit
    }

    /// Writes a node to a USDZ file for AR Quick Look.
    static func usdz(_ node: SCNNode, name: String) -> URL? {
        let scene = SCNScene()
        scene.rootNode.addChildNode(node)
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(name).usdz")
        try? FileManager.default.removeItem(at: url)
        return scene.write(to: url, options: nil, delegate: nil, progressHandler: nil) ? url : nil
    }
}

extension ARBottle {
    /// Builds the USDZ for one item (or a shelf of them) off the main actor. One without a model, or
    /// whose still can't be fetched, stands there as the gift box.
    @MainActor
    static func file(for items: [ItemCard], shelf: Bool, stills: ItemStills = .shared) async -> URL? {
        await export(await pictures(of: items, stills: stills), shelf: shelf)
    }

    /// Each item's picture and real height, none left out.
    @MainActor
    static func pictures(of items: [ItemCard], stills: ItemStills) async -> [(UIImage, Double?)] {
        var pictures: [(UIImage, Double?)] = []
        for item in items.prefix(24) { pictures.append((await stills.picture(of: item).image, item.display.heightCm)) }
        return pictures
    }

    nonisolated static func nodes(_ pictures: [(UIImage, Double?)]) -> [SCNNode] {
        pictures.compactMap { image, height in GlassMaps.maps(for: image).flatMap { node(image: image, maps: $0, heightCm: height) } }
    }

    @concurrent nonisolated private static func export(_ pictures: [(UIImage, Double?)], shelf: Bool) async -> URL? {
        let nodes = nodes(pictures)
        guard let first = nodes.first else { return nil }
        return usdz(shelf ? Self.shelf(nodes) : first, name: shelf ? "wildcard-shelf" : "wildcard-bottle")
    }
}

/// AR Quick Look over the app. Life-size: pinch-to-scale is off, the point is how big it really is.
struct ARQuickLookView: UIViewControllerRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator(url: url) }

    func makeUIViewController(context: Context) -> QLPreviewController {
        let controller = QLPreviewController()
        controller.dataSource = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: QLPreviewController, context: Context) {}

    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        let url: URL
        init(url: URL) { self.url = url }
        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
            let item = ARQuickLookPreviewItem(fileAt: url)
            item.allowsContentScaling = false
            return item
        }
    }
}

/// A generated model to show (Identifiable, for fullScreenCover).
struct ARFile: Identifiable {
    let id = UUID()
    let url: URL
}
