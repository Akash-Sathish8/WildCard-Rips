import SwiftUI
import Testing
@testable import Rip

/// Writes the share card to SHARE_CARD_OUT (when set) so it can be looked at; always checks it renders.
@MainActor
@Suite struct ShareCardRenderTests {
    @Test func rendersAPostSizedCard() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let pack = try #require(try await api.packs().first)
        let pull = try await api.purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: "share-12345678").pull
        let renderer = ImageRenderer(content: SharePullCard(pull: pull, picture: .gift, link: Links.app.appending(path: "packs")))
        renderer.scale = 3
        let image = try #require(renderer.uiImage)
        #expect(image.size.width * image.scale == 1080)
        #expect(image.size.height * image.scale == 1350)
        if let out = ProcessInfo.processInfo.environment["SHARE_CARD_OUT"], let data = image.pngData() {
            try data.write(to: URL(fileURLWithPath: out))
        }
    }
}
