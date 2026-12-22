// Continuous single-window recorder for Glyph Dev evidence (Phase 07).
//
//   record WINDOW_ID SECONDS OUT.mov [FPS]
//
// Uses ScreenCaptureKit with a desktop-independent window filter: only the
// given window's own surface is captured, never the desktop, other windows or
// the cursor. Frames are written with their compositor presentation
// timestamps (variable frame rate); nothing is duplicated or interpolated.
// Idle intervals produce no frames — SCK only delivers a frame when the
// window content changes. A timing report OUT.timing.json records every
// delivered frame time so fluidity claims can be checked against real data.
import AppKit
import AVFoundation
import CoreMedia
import Foundation
import ScreenCaptureKit

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 4, let windowID = CGWindowID(args[1]), let seconds = Double(args[2]) else {
  fail("usage: record WINDOW_ID SECONDS OUT.mov [FPS]")
}
let outURL = URL(fileURLWithPath: args[3])
let fps = args.count > 4 ? Int32(args[4]) ?? 60 : 60

final class Recorder: NSObject, SCStreamOutput, SCStreamDelegate {
  let writer: AVAssetWriter
  let input: AVAssetWriterInput
  var started = false
  var times: [Double] = []
  var firstTime: CMTime = .invalid
  let lock = NSLock()

  init(url: URL, width: Int, height: Int) throws {
    try? FileManager.default.removeItem(at: url)
    writer = try AVAssetWriter(outputURL: url, fileType: .mov)
    input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: width,
      AVVideoHeightKey: height,
      AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 12_000_000],
    ])
    input.expectsMediaDataInRealTime = true
    writer.add(input)
    super.init()
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, sample.isValid else { return }
    // Only complete frames carry new pixels; idle/blank/suspended are skipped.
    guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
          let raw = attachments.first?[.status] as? Int,
          SCFrameStatus(rawValue: raw) == .complete else { return }
    lock.lock(); defer { lock.unlock() }
    let pts = CMSampleBufferGetPresentationTimeStamp(sample)
    if !started {
      writer.startWriting()
      writer.startSession(atSourceTime: pts)
      firstTime = pts
      started = true
    }
    if input.isReadyForMoreMediaData {
      input.append(sample)
      times.append(CMTimeGetSeconds(CMTimeSubtract(pts, firstTime)))
    }
  }

  func snapshot() -> [Double] {
    lock.lock(); defer { lock.unlock() }
    return times
  }

  func stream(_ stream: SCStream, didStopWithError error: Error) {
    fail("stream stopped: \(error.localizedDescription)")
  }
}

// SCK needs a window-server connection. Prohibited policy: no Dock icon,
// no menu bar, never activates, so it cannot take the operator's focus.
NSApplication.shared.setActivationPolicy(.prohibited)
let done = DispatchSemaphore(value: 0)
Task {
  do {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
    guard let window = content.windows.first(where: { $0.windowID == windowID }) else {
      fail("window \(windowID) not found")
    }
    let filter = SCContentFilter(desktopIndependentWindow: window)
    let scale = Double(filter.pointPixelScale)
    let width = Int(window.frame.width * scale), height = Int(window.frame.height * scale)
    let config = SCStreamConfiguration()
    config.width = width
    config.height = height
    config.minimumFrameInterval = CMTime(value: 1, timescale: fps)
    config.showsCursor = false
    config.queueDepth = 8
    config.capturesAudio = false
    config.pixelFormat = kCVPixelFormatType_32BGRA
    let recorder = try Recorder(url: outURL, width: width, height: height)
    let stream = SCStream(filter: filter, configuration: config, delegate: recorder)
    try stream.addStreamOutput(recorder, type: .screen, sampleHandlerQueue: DispatchQueue(label: "glyph.record"))
    try await stream.startCapture()
    try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    try await stream.stopCapture()
    let times = recorder.snapshot()
    guard recorder.started else { fail("no frames delivered") }
    recorder.input.markAsFinished()
    await recorder.writer.finishWriting()
    var intervals: [Double] = []
    for i in 1..<max(times.count, 1) { intervals.append((times[i] - times[i - 1]) * 1000) }
    let sorted = intervals.sorted()
    func pct(_ p: Double) -> Double { sorted.isEmpty ? 0 : sorted[min(sorted.count - 1, Int(Double(sorted.count - 1) * p))] }
    let report: [String: Any] = [
      "window": Int(windowID), "requestedFps": Int(fps), "pixels": [width, height],
      "frames": times.count, "seconds": seconds,
      "intervalMs": ["min": sorted.first ?? 0, "p50": pct(0.5), "p90": pct(0.9), "p99": pct(0.99), "max": sorted.last ?? 0],
      "note": "Frames are delivered only when the window changes; long intervals are idle periods, not dropped frames.",
      "frameTimes": times,
    ]
    let data = try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys])
    try data.write(to: outURL.deletingPathExtension().appendingPathExtension("timing.json"))
    print("recorded \(times.count) frames → \(outURL.path)")
    done.signal()
  } catch {
    fail("record failed: \(error.localizedDescription)")
  }
}
done.wait()
