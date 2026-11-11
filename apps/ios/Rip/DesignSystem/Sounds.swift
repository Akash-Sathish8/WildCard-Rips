import AVFoundation
import CallKit

/// The app's sound effects: short synthesized files (tools/sounds/synth.py), one per beat of
/// the vault opening. They play on the ambient session, so they sit under whatever the user
/// is already listening to and stay quiet when the phone is on silent. Nothing plays during a
/// phone call, and the room's drone stays out when another app is playing music.
@MainActor
final class Sounds {
    static let shared = Sounds()

    enum Sound: String, CaseIterable {
        case mine1, mine2, mine3
        case tick0, tick1, tick2, tick3
        case drone, charge, blast
        case tier1, tier2, tier3, tier4
        case reveal0, reveal1, reveal2, reveal3, reveal4
        case count0, count1, count2, count3, count4
        case landWin = "land-win"
        case landEven = "land-even"
    }

    /// The Profile switch ("Sound"). Off = no sound anywhere in the app. Remembered across launches.
    static let offKey = "soundOff"
    var isOn: Bool {
        get { !UserDefaults.standard.bool(forKey: Self.offKey) }
        set {
            UserDefaults.standard.set(!newValue, forKey: Self.offKey)
            if !newValue { players.values.forEach { $0.stop() } }
        }
    }

    private var players: [Sound: AVAudioPlayer] = [:]
    private var prepared = false
    private let callObserver = CXCallObserver()

    /// On a call (ringing, active or on hold): stay silent rather than play over the other person.
    private var onCall: Bool { callObserver.calls.contains { !$0.hasEnded } }

    /// Sound may play right now.
    private var mayPlay: Bool { isOn && !onCall }

    private init() {}

    /// Loads every sound, so the first one doesn't arrive late. Cheap to call again.
    func prepare() {
        guard !prepared else { return }
        prepared = true
        try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])
        for sound in Sound.allCases {
            guard let url = Bundle.main.url(forResource: sound.rawValue, withExtension: "wav"),
                  let player = try? AVAudioPlayer(contentsOf: url)
            else { continue }
            player.prepareToPlay()
            players[sound] = player
        }
    }

    func play(_ sound: Sound, volume: Float = 1) {
        log("play", sound, volume, 0)
        guard mayPlay else { return }
        prepare()
        guard let player = players[sound] else { return }
        player.numberOfLoops = 0
        player.currentTime = 0
        player.volume = volume
        player.play()
    }

    /// Starts a sound looping, fading up from silence.
    func loop(_ sound: Sound, volume: Float, fade: TimeInterval) {
        log("loop", sound, volume, fade)
        guard mayPlay else { return }
        prepare()
        // A loop is background, not an effect: when the user's music is playing, leave it out.
        guard !AVAudioSession.sharedInstance().secondaryAudioShouldBeSilencedHint else { return }
        guard let player = players[sound] else { return }
        player.numberOfLoops = -1
        player.currentTime = 0
        player.volume = 0
        player.play()
        player.setVolume(volume, fadeDuration: fade)
    }

    /// Moves a playing sound to a new volume.
    func fade(_ sound: Sound, to volume: Float, over duration: TimeInterval) {
        log("fade", sound, volume, duration)
        players[sound]?.setVolume(volume, fadeDuration: duration)
    }

    func stop(_ sound: Sound, fade: TimeInterval = 0.08) {
        log("stop", sound, 0, fade)
        guard let player = players[sound], player.isPlaying else { return }
        player.setVolume(0, fadeDuration: fade)
        Task {
            try? await Task.sleep(for: .seconds(fade + 0.02))
            // Unless something started it again in the meantime.
            if player.volume == 0 { player.stop() }
        }
    }

    // MARK: - Cue log

    /// DEMO_CUE_LOG=1 (Debug only) writes every cue with its wall-clock time to
    /// tmp/cues.log in the app's container. Screen recordings carry no audio, so the
    /// promo tooling uses this to lay the same sounds under the footage.
    private lazy var cueLog: FileHandle? = {
        guard Demo.value("DEMO_CUE_LOG") != nil else { return nil }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("cues.log")
        FileManager.default.createFile(atPath: url.path, contents: nil)
        return try? FileHandle(forWritingTo: url)
    }()

    private func log(_ verb: String, _ sound: Sound, _ volume: Float, _ duration: TimeInterval) {
        guard let cueLog else { return }
        let line = "\(Demo.now.timeIntervalSince1970)\t\(verb)\t\(sound.rawValue)\t\(volume)\t\(duration)\n"
        cueLog.write(Data(line.utf8))
    }
}
