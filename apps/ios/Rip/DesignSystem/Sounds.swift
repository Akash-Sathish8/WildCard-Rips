import AVFoundation
import CallKit

/// The app's sound: synthesized files (tools/sounds/synth.py, tools/sounds/stems.py) mixed live
/// through AVAudioEngine, the same way the web app mixes them (apps/web/src/features/vault/audio):
///
///   player → varispeed → bus (room | mech | music | impact) → reverb (per-bus mix)
///          → master EQ (high-pass 45 Hz, −4 dB shelf at 120 Hz) → limiter → out
///
/// Music and the room duck under impacts. Everything plays on the ambient session, so it sits
/// under whatever the user is listening to and stays quiet when the phone is on silent. Nothing
/// plays during a phone call, and the loops stay out when another app is playing music.
///
/// Beats fire on the same frame as the picture they belong to (VaultBeat), so iOS plays each one
/// as it comes rather than scheduling ahead the way the web does.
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
        // Vault v4 stems (tools/sounds/stems.py)
        case room, riser, whoosh
        case clankSteel = "clank-steel", clankBronze = "clank-bronze", clankGold = "clank-gold", clankObsidian = "clank-obsidian"
        case innerAppear = "inner-appear", innerDial = "inner-dial", innerBolt = "inner-bolt", innerOpen = "inner-open"
        case legendPad = "legend-pad"

        /// Which bus it plays on.
        var bus: Bus {
            switch self {
            case .drone, .room: .room
            case .mine1, .mine2, .mine3, .tick0, .tick1, .tick2, .tick3,
                 .clankSteel, .clankBronze, .clankGold, .clankObsidian, .innerDial, .innerBolt: .mech
            case .charge, .blast, .whoosh, .innerAppear: .impact
            default: .music
            }
        }

        /// The mine's clank in a vault's own metal.
        static func clank(_ finish: VaultFinish.ID) -> Sound {
            switch finish {
            case .steel: .clankSteel
            case .bronze: .clankBronze
            case .gold: .clankGold
            case .obsidian: .clankObsidian
            }
        }
    }

    enum Bus: CaseIterable {
        case room, mech, music, impact
        var level: Float { switch self { case .room: 0.55; case .mech: 0.85; case .music: 0.8; case .impact: 1 } }
        /// How much of it the vault's reverb takes (0...100, AVAudioUnitReverb.wetDryMix).
        var wet: Float { switch self { case .room: 5; case .mech: 30; case .music: 24; case .impact: 18 } }
    }

    /// The Profile switch ("Sound"). Off = no sound anywhere in the app. Remembered across launches.
    static let offKey = "soundOff"
    var isOn: Bool {
        get { !UserDefaults.standard.bool(forKey: Self.offKey) }
        set {
            UserDefaults.standard.set(!newValue, forKey: Self.offKey)
            if !newValue { stopAll() }
        }
    }

    private let engine = AVAudioEngine()
    private var buses: [Bus: AVAudioMixerNode] = [:]
    private var buffers: [Sound: AVAudioPCMBuffer] = [:]
    private var voices: [Voice] = []
    /// The voice each sound last started (loops are controlled through it).
    private var current: [Sound: Voice] = [:]
    private var prepared = false
    private let callObserver = CXCallObserver()
    private var ramps: [ObjectIdentifier: Task<Void, Never>] = [:]

    private final class Voice {
        let player = AVAudioPlayerNode()
        let speed = AVAudioUnitVarispeed()
        var bus: Bus = .music
        var busy = false
        var looping = false
        /// Bumped on every start, so a finished (or interrupted) buffer's completion can't free a
        /// voice that has since started something else.
        var generation = 0
    }

    /// On a call (ringing, active or on hold): stay silent rather than play over the other person.
    private var onCall: Bool { callObserver.calls.contains { !$0.hasEnded } }
    private var mayPlay: Bool { isOn && !onCall }

    private init() {}

    /// Builds the graph and loads every sound, so the first one doesn't arrive late. Cheap to call again.
    func prepare() {
        guard !prepared else {
            startEngine()
            return
        }
        prepared = true
        try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])

        for sound in Sound.allCases {
            guard let url = Bundle.main.url(forResource: sound.rawValue, withExtension: "wav"),
                  let file = try? AVAudioFile(forReading: url),
                  let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))
            else { continue }
            try? file.read(into: buffer)
            buffers[sound] = buffer
        }

        let format = buffers.values.first?.format ?? AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!

        // Master: EQ (high-pass + low shelf) → limiter → out.
        let eq = AVAudioUnitEQ(numberOfBands: 2)
        eq.bands[0].filterType = .highPass
        eq.bands[0].frequency = 45
        eq.bands[0].bypass = false
        eq.bands[1].filterType = .lowShelf
        eq.bands[1].frequency = 120
        eq.bands[1].gain = -4
        eq.bands[1].bypass = false
        eq.globalGain = -2.5
        let limiter = AVAudioUnitEffect(audioComponentDescription: AudioComponentDescription(
            componentType: kAudioUnitType_Effect, componentSubType: kAudioUnitSubType_PeakLimiter,
            componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0))
        // The four buses meet here: an effect unit (the EQ) has a single input, so they need a
        // mixer in front of it (connecting each to the EQ directly would leave all but one dangling).
        let sum = AVAudioMixerNode()
        engine.attach(sum)
        engine.attach(eq)
        engine.attach(limiter)
        engine.connect(sum, to: eq, format: nil)
        engine.connect(eq, to: limiter, format: nil)
        engine.connect(limiter, to: engine.mainMixerNode, format: nil)

        for bus in Bus.allCases {
            let mixer = AVAudioMixerNode()
            let reverb = AVAudioUnitReverb()
            reverb.loadFactoryPreset(.mediumChamber)
            reverb.wetDryMix = bus.wet
            engine.attach(mixer)
            engine.attach(reverb)
            engine.connect(mixer, to: reverb, format: nil)
            engine.connect(reverb, to: sum, format: nil)
            mixer.outputVolume = bus.level
            buses[bus] = mixer
        }

        // A small pool of voices per bus: enough for the busiest moment (the blast's layers).
        for bus in Bus.allCases {
            for _ in 0..<6 {
                let v = Voice()
                v.bus = bus
                engine.attach(v.player)
                engine.attach(v.speed)
                engine.connect(v.player, to: v.speed, format: format)
                engine.connect(v.speed, to: buses[bus]!, format: format)
                voices.append(v)
            }
        }

        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.startEngine() }
        }
        startEngine()
    }

    private func startEngine() {
        guard !engine.isRunning else { return }
        engine.prepare()
        try? engine.start()
    }

    private func voice(on bus: Bus) -> Voice? {
        let free = voices.first { $0.bus == bus && !$0.busy }
        // Every voice busy: take one of the bus's one-shots (never a loop).
        return free ?? voices.first { $0.bus == bus && !$0.looping }
    }

    /// Plays a sound once. `pan` −1 (left) … 1 (right), `rate` 1 = as recorded.
    func play(_ sound: Sound, volume: Float = 1, pan: Float = 0, rate: Float = 1) {
        log("play", sound, volume, 0)
        guard mayPlay else { return }
        prepare()
        start(sound, volume: volume, pan: pan, rate: rate, loop: false)
    }

    @discardableResult
    private func start(_ sound: Sound, volume: Float, pan: Float, rate: Float, loop: Bool) -> Voice? {
        guard let buffer = buffers[sound], engine.isRunning, let v = voice(on: sound.bus) else { return nil }
        cancelRamp(v)
        v.generation += 1
        let generation = v.generation
        v.player.stop()
        v.busy = true
        v.looping = loop
        v.player.volume = volume
        v.player.pan = pan
        v.speed.rate = rate
        v.player.scheduleBuffer(buffer, at: nil, options: loop ? [.loops, .interrupts] : [.interrupts]) { [weak v] in
            Task { @MainActor in
                guard let v, !loop, v.generation == generation else { return }
                v.busy = false
            }
        }
        v.player.play()
        current[sound] = v
        return v
    }

    /// Starts a sound looping, fading up from silence.
    func loop(_ sound: Sound, volume: Float, fade: TimeInterval) {
        log("loop", sound, volume, fade)
        guard mayPlay else { return }
        prepare()
        // A loop is background, not an effect: when the user's music is playing, leave it out.
        guard !AVAudioSession.sharedInstance().secondaryAudioShouldBeSilencedHint else { return }
        guard let v = start(sound, volume: 0, pan: 0, rate: 1, loop: true) else { return }
        ramp(v, to: volume, over: fade)
    }

    /// Moves a playing sound to a new volume.
    func fade(_ sound: Sound, to volume: Float, over duration: TimeInterval) {
        log("fade", sound, volume, duration)
        guard let v = current[sound], v.busy else { return }
        ramp(v, to: volume, over: duration)
    }

    func stop(_ sound: Sound, fade: TimeInterval = 0.08) {
        log("stop", sound, 0, fade)
        guard let v = current[sound], v.busy else { return }
        current[sound] = nil
        let generation = v.generation
        ramp(v, to: 0, over: fade) {
            guard v.generation == generation else { return }
            v.player.stop()
            v.busy = false
            v.looping = false
        }
    }

    /// Music and the room drop under a hit, then come back.
    func duck(by amount: Float, for seconds: TimeInterval) {
        guard mayPlay else { return }
        for bus in [Bus.room, .music] {
            guard let mixer = buses[bus] else { continue }
            let base = bus.level
            mixer.outputVolume = base * (1 - amount)
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(seconds))
                let steps = 20
                for i in 1...steps {
                    mixer.outputVolume = base * (1 - amount) + base * amount * Float(i) / Float(steps)
                    try? await Task.sleep(for: .milliseconds(18))
                }
            }
        }
    }

    func stopAll() {
        for v in voices where v.busy {
            cancelRamp(v)
            v.generation += 1
            v.player.stop()
            v.busy = false
            v.looping = false
        }
        current.removeAll()
    }

    /// AVAudioPlayerNode has no volume ramps: step it at about 60 Hz.
    private func ramp(_ v: Voice, to target: Float, over duration: TimeInterval, then done: (@MainActor () -> Void)? = nil) {
        cancelRamp(v)
        let from = v.player.volume
        let steps = max(1, Int(duration * 60))
        ramps[ObjectIdentifier(v)] = Task { @MainActor in
            for i in 1...steps {
                if Task.isCancelled { return }
                v.player.volume = from + (target - from) * Float(i) / Float(steps)
                try? await Task.sleep(for: .seconds(duration / Double(steps)))
            }
            done?()
        }
    }

    private func cancelRamp(_ v: Voice) {
        ramps.removeValue(forKey: ObjectIdentifier(v))?.cancel()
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
