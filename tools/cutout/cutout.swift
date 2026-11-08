// Lifts the bottle out of a product photo: Apple Vision subject masking, cropped to
// the subject, written as a transparent PNG. The same step runs on every image we
// ingest (licensed feed, press asset or our own intake photo), so the app always
// gets a clean cutout to place on its lit stage.
//
//   swift tools/cutout/cutout.swift <in.jpg|png> <out.png> [--pick all|largest|leftmost|rightmost] [--max 1400]
//
// macOS 14+. Exits non-zero when no subject is found; never guesses.
import CoreImage
import Foundation
import ImageIO
import Vision

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data("cutout: \(message)\n".utf8))
    exit(1)
}

var args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2 else { fail("usage: cutout <in> <out.png> [--pick all|largest|leftmost|rightmost] [--max px]") }
let input = URL(fileURLWithPath: args.removeFirst())
let output = URL(fileURLWithPath: args.removeFirst())
var pick = "all"
var maxSide: CGFloat = 1400
while !args.isEmpty {
    let flag = args.removeFirst()
    guard let value = args.first else { fail("missing value for \(flag)") }
    args.removeFirst()
    switch flag {
    case "--pick": pick = value
    case "--max": maxSide = CGFloat(Double(value) ?? 1400)
    default: fail("unknown flag \(flag)")
    }
}

guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCache: true] as CFDictionary)
else { fail("cannot read \(input.path)") }

let handler = VNImageRequestHandler(cgImage: image, options: [:])
let request = VNGenerateForegroundInstanceMaskRequest()
do { try handler.perform([request]) } catch { fail("vision failed: \(error)") }
guard let observation = request.results?.first, !observation.allInstances.isEmpty else { fail("no subject found in \(input.lastPathComponent)") }

/// Pixel count and mean x for each instance label in the mask.
func instanceStats(_ mask: CVPixelBuffer) -> [Int: (count: Int, meanX: Double)] {
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    let w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask)
    let rowBytes = CVPixelBufferGetBytesPerRow(mask)
    guard let base = CVPixelBufferGetBaseAddress(mask)?.assumingMemoryBound(to: UInt8.self) else { return [:] }
    var counts: [Int: Int] = [:], sumX: [Int: Double] = [:]
    for y in 0..<h {
        let row = base + y * rowBytes
        for x in 0..<w where row[x] != 0 {
            counts[Int(row[x]), default: 0] += 1
            sumX[Int(row[x]), default: 0] += Double(x)
        }
    }
    return counts.mapValues { _ in (0, 0) }.reduce(into: [:]) { acc, kv in
        acc[kv.key] = (counts[kv.key]!, sumX[kv.key]! / Double(counts[kv.key]!))
    }
}

let stats = instanceStats(observation.instanceMask)
let chosen: IndexSet
switch pick {
case "all": chosen = observation.allInstances
case "largest": chosen = IndexSet(integer: stats.max { $0.value.count < $1.value.count }!.key)
case "leftmost": chosen = IndexSet(integer: stats.min { $0.value.meanX < $1.value.meanX }!.key)
case "rightmost": chosen = IndexSet(integer: stats.max { $0.value.meanX < $1.value.meanX }!.key)
default: fail("unknown --pick \(pick)")
}

let masked: CVPixelBuffer
do {
    masked = try observation.generateMaskedImage(ofInstances: chosen, from: handler, croppedToInstancesExtent: true)
} catch { fail("masking failed: \(error)") }

var result = CIImage(cvPixelBuffer: masked)
let longest = max(result.extent.width, result.extent.height)
if longest > maxSide {
    let s = maxSide / longest
    result = result.transformed(by: CGAffineTransform(scaleX: s, y: s))
}
let context = CIContext()
do {
    try context.writePNGRepresentation(of: result, to: output, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
} catch { fail("cannot write \(output.path): \(error)") }
print("\(output.lastPathComponent): \(Int(result.extent.width))x\(Int(result.extent.height)), \(observation.allInstances.count) subject(s), kept \(pick)")
