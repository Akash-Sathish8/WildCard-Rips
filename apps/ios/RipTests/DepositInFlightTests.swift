import Testing
import Foundation
@testable import Rip

/// The deposit in flight that's kept on the phone: who sees it, and what ends it.
@MainActor
@Suite struct DepositInFlightTests {
    private func heldPhone() async -> (DepositFlowTests.Phone, AppModel) {
        let phone = DepositFlowTests.Phone(.error(DepositFlowTests.unconfirmed))
        let app = await phone.launch()
        await phone.applePay(phone.openSheet(), app)
        return (phone, app)
    }

    @Test func onlyTheServersWordOpensPayingAgain() async {
        let (phone, app) = await heldPhone()
        // Offline for an hour: time alone never releases it, here or on the next launch.
        phone.api.depositStatusError = .network("offline")
        phone.time += 60 * 60
        await app.checkDepositsInFlight()
        #expect(phone.openSheet().locked(app))
        #expect(phone.openSheet().locked(await phone.launch()))
        // Back online, well past the server's own check, and still pending there: Whop never took it.
        phone.api.depositStatusError = nil
        await app.checkDepositsInFlight()
        #expect(!phone.openSheet().locked(app))
        #expect(!phone.openSheet().locked(await phone.launch()))
    }

    @Test func aPendingAnswerHoldsItThroughTheServersOwnCheck() async {
        let (phone, app) = await heldPhone()
        phone.time += DepositInFlight.releaseAfter - 1
        await app.checkDepositsInFlight()
        #expect(phone.openSheet().locked(app))
        phone.time += 1
        await app.checkDepositsInFlight()
        #expect(!phone.openSheet().locked(app))
    }

    @Test func relaunchingDoesntRestartTheClock() async {
        let (phone, app) = await heldPhone()
        let since = app.depositInFlight?.since
        phone.time += 5 * 60
        #expect(await phone.launch().depositInFlight?.since == since)
        // The phone's clock set back a day: held from now, not for a day more.
        phone.time -= 24 * 60 * 60
        #expect(await phone.launch().depositInFlight?.since == phone.time)
    }

    @Test func eachAccountKeepsItsOwn() {
        let store = DepositInFlightStore(defaults: UserDefaults(suiteName: "DepositInFlightTests.\(UUID().uuidString)")!)
        let a = DepositInFlight(depositId: "a", since: Date(timeIntervalSince1970: 1))
        let b = DepositInFlight(depositId: "b", since: Date(timeIntervalSince1970: 2))
        store.write([a], for: "ann")
        #expect(store.read("bob").isEmpty)
        store.write([b], for: "bob")
        #expect(store.read("ann") == [a])
        store.clear("bob")
        #expect(store.read("ann") == [a] && store.read("bob").isEmpty)
    }

    // MARK: Over HTTP

    /// Answers every request the same way and counts them.
    final class StubServer: URLProtocol {
        nonisolated(unsafe) static var answer: Result<(Int, String), URLError> = .failure(URLError(.timedOut))
        nonisolated(unsafe) static var requests = 0
        nonisolated override init(request: URLRequest, cachedResponse: CachedURLResponse?, client: (any URLProtocolClient)?) {
            super.init(request: request, cachedResponse: cachedResponse, client: client)
        }
        nonisolated override class func canInit(with request: URLRequest) -> Bool { true }
        nonisolated override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        nonisolated override func stopLoading() {}
        nonisolated override func startLoading() {
            Self.requests += 1
            switch Self.answer {
            case let .success((status, body)):
                client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
                client?.urlProtocol(self, didLoad: Data(body.utf8))
                client?.urlProtocolDidFinishLoading(self)
            case let .failure(error):
                client?.urlProtocol(self, didFailWithError: error)
            }
        }
    }

    @Test func theLiveClientSendsAChargeOnceAndTellsMaybeFromNo() async {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubServer.self]
        let api = LiveAPIClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config))
        func mayHaveCharged(_ answer: Result<(Int, String), URLError>) async -> Bool? {
            StubServer.answer = answer
            StubServer.requests = 0
            defer { #expect(StubServer.requests == 1) } // never resent by itself
            do {
                _ = try await api.payWithApplePay(depositId: "d1", quoteId: "q1", confirmationToken: "ctok_1")
                return nil
            } catch {
                return ApplePayOutcome.mayHaveCharged(error)
            }
        }
        func refusal(_ code: String) -> String { #"{"error":{"code":"\#(code)","message":"","details":{}}}"# }
        #expect(await mayHaveCharged(.failure(URLError(.timedOut))) == true)
        #expect(await mayHaveCharged(.failure(URLError(.networkConnectionLost))) == true)
        #expect(await mayHaveCharged(.success((502, refusal("PAYMENT_UNCONFIRMED")))) == true)
        #expect(await mayHaveCharged(.success((524, "<html>"))) == true)
        #expect(await mayHaveCharged(.success((200, "{"))) == true)
        #expect(await mayHaveCharged(.success((402, refusal("PAYMENT_DECLINED")))) == false)
        #expect(await mayHaveCharged(.success((503, refusal("BUSY")))) == false)
        #expect(await mayHaveCharged(.success((503, refusal("MAINTENANCE")))) == false)
        #expect(await mayHaveCharged(.success((200, #"{"status":"paid","clientSecret":null}"#))) == nil)
    }
}
