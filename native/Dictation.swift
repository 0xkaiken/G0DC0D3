import Cocoa
import AVFoundation
import Speech

final class Dictation {
    private let engine = AVAudioEngine()
    private let requestLock = NSLock()
    private var activeRequest: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?

    private var sessionGen = 0
    private var taskGen = 0
    private var tapped = false
    private var isListening = false
    private var isStopping = false

    private var committedText = ""
    private var currentSegmentText = ""
    private var lastSegmentEndTime: TimeInterval = 0
    private var consecutiveErrors = 0
    private var rotationTimer: Timer?
    private var finishTimer: Timer?
    private var lastLevelAt: TimeInterval = 0

    private var reportHandler: ((String, Bool, String?) -> Void)?
    private var levelHandler: ((Double) -> Void)?

    func cancel() {
        sessionGen += 1
        taskGen += 1
        isListening = false
        isStopping = false
        invalidateTimers()
        stopAudioEngine()
        clearTask(cancel: true)
        recognizer = nil
        committedText = ""
        currentSegmentText = ""
        lastSegmentEndTime = 0
        consecutiveErrors = 0
        reportHandler = nil
        levelHandler = nil
    }

    func finish() -> Bool {
        guard isListening || activeRequest != nil || task != nil else {
            cancel()
            return false
        }
        isListening = false
        isStopping = true
        invalidateTimers()
        stopAudioEngine()

        // Lock whatever we already heard so trailing Apple cancel errors can never lose words.
        let snapshot = combinedText()
        let currentSession = sessionGen
        let currentTask = taskGen

        requestLock.lock()
        let req = activeRequest
        activeRequest = nil
        requestLock.unlock()
        req?.endAudio()
        task?.finish()

        // Give Apple Speech up to 650ms to flush the final trailing syllable, then emit cleanly.
        finishTimer = Timer.scheduledTimer(withTimeInterval: 0.65, repeats: false) { [weak self] _ in
            guard let self = self, self.sessionGen == currentSession, self.taskGen == currentTask, self.isStopping else { return }
            let finalText = self.combinedText().isEmpty ? snapshot : self.combinedText()
            let cb = self.reportHandler
            self.cancel()
            cb?(finalText, true, nil)
        }
        return true
    }

    func start(onLevel: ((Double) -> Void)? = nil, report: @escaping (String, Bool, String?) -> Void) {
        cancel()
        let current = sessionGen
        reportHandler = report
        levelHandler = onLevel
        isListening = true
        isStopping = false

        SFSpeechRecognizer.requestAuthorization { [weak self] permission in
            DispatchQueue.main.async {
                guard let self = self, self.sessionGen == current, self.isListening else { return }
                guard permission == .authorized else {
                    self.cancel()
                    report("", true, "Allow speech recognition in System Settings to dictate.")
                    return
                }
                AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
                    DispatchQueue.main.async {
                        guard let self = self, self.sessionGen == current, self.isListening else { return }
                        guard granted else {
                            self.cancel()
                            report("", true, "Allow microphone access in System Settings to dictate.")
                            return
                        }
                        do {
                            try self.startAudioPipeline(session: current)
                            self.beginRecognitionTask(session: current)
                        } catch {
                            let msg = error.localizedDescription
                            self.cancel()
                            report("", true, msg)
                        }
                    }
                }
            }
        }
    }

    private func startAudioPipeline(session current: Int) throws {
        guard let service = SFSpeechRecognizer(locale: Locale.current), service.isAvailable else {
            throw NSError(domain: "Dictation", code: 1, userInfo: [NSLocalizedDescriptionKey: "Speech recognition is unavailable for this language."])
        }
        recognizer = service

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else {
            throw NSError(domain: "Dictation", code: 2, userInfo: [NSLocalizedDescriptionKey: "No microphone is available."])
        }

        input.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.requestLock.lock()
            let req = self.activeRequest
            self.requestLock.unlock()
            req?.append(buffer)

            // Lightweight ~12 Hz RMS mic level meter for live waveform feedback
            let now = CACurrentMediaTime()
            if now - self.lastLevelAt >= 0.08 {
                self.lastLevelAt = now
                let lvl = Dictation.computeRmsLevel(buffer)
                DispatchQueue.main.async { [weak self] in
                    guard let self = self, self.sessionGen == current, self.isListening else { return }
                    self.levelHandler?(lvl)
                }
            }
        }
        tapped = true
        engine.prepare()
        try engine.start()
    }

    private func beginRecognitionTask(session current: Int) {
        guard sessionGen == current, isListening, let service = recognizer else { return }
        clearTask(cancel: true)
        taskGen += 1
        let thisTaskGen = taskGen
        lastSegmentEndTime = 0

        let audio = SFSpeechAudioBufferRecognitionRequest()
        if service.supportsOnDeviceRecognition { audio.requiresOnDeviceRecognition = true }
        audio.shouldReportPartialResults = true
        audio.taskHint = .dictation
        if #available(macOS 13.0, *) {
            audio.addsPunctuation = true
        }

        requestLock.lock()
        activeRequest = audio
        requestLock.unlock()

        // Proactively rotate before Apple's ~60s task timeout so long monologues never drop.
        rotationTimer?.invalidate()
        rotationTimer = Timer.scheduledTimer(withTimeInterval: 48.0, repeats: false) { [weak self] _ in
            guard let self = self, self.sessionGen == current, self.taskGen == thisTaskGen, self.isListening else { return }
            self.commitCurrentSegment()
            self.beginRecognitionTask(session: current)
        }

        task = service.recognitionTask(with: audio) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, self.sessionGen == current, self.taskGen == thisTaskGen else { return }
                self.handleRecognitionCallback(session: current, result: result, error: error)
            }
        }
    }

    private func handleRecognitionCallback(session current: Int, result: SFSpeechRecognitionResult?, error: Error?) {
        if let result = result {
            let raw = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
            let segs = result.bestTranscription.segments
            let firstTs = segs.first?.timestamp ?? 0
            let lastEnd = segs.last.map { $0.timestamp + $0.duration } ?? lastSegmentEndTime

            if !raw.isEmpty {
                consecutiveErrors = 0
                if !currentSegmentText.isEmpty && Dictation.didUtteranceReset(previous: currentSegmentText, incoming: raw, previousEndTs: lastSegmentEndTime, incomingStartTs: firstTs) {
                    commitCurrentSegment()
                }
                currentSegmentText = raw
                lastSegmentEndTime = max(lastEnd, lastSegmentEndTime)
            } else if !currentSegmentText.isEmpty {
                // Apple cleared formattedString on a pause — lock what we already captured!
                commitCurrentSegment()
            }

            if result.isFinal {
                commitCurrentSegment()
                if isStopping {
                    let finalText = combinedText()
                    let cb = reportHandler
                    cancel()
                    cb?(finalText, true, nil)
                } else if isListening {
                    reportHandler?(combinedText(), false, nil)
                    // Seamlessly open a fresh recognition task while AVAudioEngine stays hot.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in
                        guard let self = self, self.sessionGen == current, self.isListening else { return }
                        self.beginRecognitionTask(session: current)
                    }
                }
                return
            }

            reportHandler?(combinedText(), false, nil)
        }

        if let error = error {
            commitCurrentSegment()
            if isStopping {
                let finalText = combinedText()
                let cb = reportHandler
                cancel()
                cb?(finalText, true, nil)
                return
            }

            let nsErr = error as NSError
            let isBenignPauseOrRotation = Dictation.isBenignSpeechError(nsErr)
            if isListening && isBenignPauseOrRotation && consecutiveErrors < 6 {
                consecutiveErrors += 1
                reportHandler?(combinedText(), false, nil)
                let delay = min(0.5, 0.12 * Double(consecutiveErrors))
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                    guard let self = self, self.sessionGen == current, self.isListening else { return }
                    self.beginRecognitionTask(session: current)
                }
                return
            }

            // Real fatal error (e.g. audio hardware lost or recognizer unavailable) — keep captured text!
            let finalText = combinedText()
            let cb = reportHandler
            cancel()
            cb?(finalText, true, nsErr.localizedDescription)
        }
    }

    private func commitCurrentSegment() {
        let trimmed = currentSegmentText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            currentSegmentText = ""
            return
        }
        committedText = Dictation.joinSegments(committedText, trimmed)
        currentSegmentText = ""
        lastSegmentEndTime = 0
    }

    private func combinedText() -> String {
        return Dictation.joinSegments(committedText, currentSegmentText)
    }

    private func invalidateTimers() {
        rotationTimer?.invalidate()
        rotationTimer = nil
        finishTimer?.invalidate()
        finishTimer = nil
    }

    private func stopAudioEngine() {
        if engine.isRunning { engine.stop() }
        if tapped {
            engine.inputNode.removeTap(onBus: 0)
            tapped = false
        }
        engine.reset()
    }

    private func clearTask(cancel shouldCancel: Bool) {
        requestLock.lock()
        let req = activeRequest
        activeRequest = nil
        requestLock.unlock()
        req?.endAudio()
        if shouldCancel {
            task?.cancel()
        } else {
            task?.finish()
        }
        task = nil
    }

    private static func joinSegments(_ left: String, _ right: String) -> String {
        let a = left.trimmingCharacters(in: .whitespacesAndNewlines)
        let b = right.trimmingCharacters(in: .whitespacesAndNewlines)
        if a.isEmpty { return b }
        if b.isEmpty { return a }
        // Avoid duplicating if the recognizer re-emitted the exact tail.
        if a.lowercased().hasSuffix(b.lowercased()) { return a }
        if b.lowercased().hasPrefix(a.lowercased()) { return b }
        let joiner = (b.first.map { ",.!?;:".contains($0) } == true) ? "" : " "
        return a + joiner + b
    }

    private static func normalizeWords(_ text: String) -> [String] {
        return text
            .lowercased()
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
    }

    /// Detect Apple's silent utterance reset where formattedString jumps to a fresh phrase after a pause.
    private static func didUtteranceReset(previous: String, incoming: String, previousEndTs: TimeInterval, incomingStartTs: TimeInterval) -> Bool {
        let prevWords = normalizeWords(previous)
        let nextWords = normalizeWords(incoming)
        guard !prevWords.isEmpty, !nextWords.isEmpty else { return false }

        // If incoming is clearly extending or lightly revising previous, it is NOT a reset.
        let checkCount = min(2, prevWords.count, nextWords.count)
        var prefixMatches = 0
        for i in 0..<checkCount {
            if prevWords[i] == nextWords[i] || prevWords[i].hasPrefix(nextWords[i]) || nextWords[i].hasPrefix(prevWords[i]) {
                prefixMatches += 1
            }
        }
        if prefixMatches == checkCount && nextWords.count >= max(1, prevWords.count - 2) {
            return false
        }

        // Timestamp jumped cleanly forward past previous end while text shrank => definite new utterance!
        if previousEndTs > 0.2 && incomingStartTs >= previousEndTs + 0.65 && incoming.count < previous.count {
            return true
        }

        // Completely disjoint new phrase (e.g. pause after a 4-5 word sentence then a new 4-word sentence)
        let prevSet = Set(prevWords)
        let shared = nextWords.filter { prevSet.contains($0) }.count
        let overlap = Double(shared) / Double(max(1, min(prevWords.count, nextWords.count)))
        if prevWords.count >= 3 && nextWords.count >= 2 && prefixMatches == 0 && overlap < 0.25 {
            return true
        }

        // Dramatic shrink with zero leading-word overlap => Apple wiped its buffer on pause!
        if previous.count >= 6 && incoming.count < Int(Double(previous.count) * 0.7) && prefixMatches == 0 {
            return true
        }
        if prevWords.count >= 3 && nextWords.count <= max(2, prevWords.count / 2) && prefixMatches == 0 {
            return true
        }
        return false
    }

    private static func isBenignSpeechError(_ error: NSError) -> Bool {
        let benignCodes: Set<Int> = [203, 209, 216, 301, 1101, 1107, 1110]
        if benignCodes.contains(error.code) { return true }
        let msg = error.localizedDescription.lowercased()
        return msg.contains("no speech detected") || msg.contains("canceled") || msg.contains("cancelled") || msg.contains("retry")
    }

    private static func computeRmsLevel(_ buffer: AVAudioPCMBuffer) -> Double {
        guard let channel = buffer.floatChannelData?[0] else { return 0 }
        let count = Int(buffer.frameLength)
        guard count > 0 else { return 0 }
        var sum: Float = 0
        var samples = 0
        var i = 0
        while i < count {
            let s = channel[i]
            sum += s * s
            samples += 1
            i += 4
        }
        guard samples > 0 else { return 0 }
        let rms = sqrt(Double(sum) / Double(samples))
        return min(1.0, max(0.0, sqrt(rms) * 3.6))
    }
}
