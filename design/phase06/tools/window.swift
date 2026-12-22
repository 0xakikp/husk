// Print "<windowID> <x> <y> <width> <height>" for the largest on-screen window
// owned by a process whose executable path contains the given fragment.
// Used so native captures include only the Glyph Dev window.
import AppKit
import CoreGraphics

let fragment = CommandLine.arguments.dropFirst().first ?? "Glyph Dev.app"
let pids = Set(NSWorkspace.shared.runningApplications.compactMap { app -> pid_t? in
  guard let path = app.executableURL?.path ?? app.bundleURL?.path, path.contains(fragment) else { return nil }
  return app.processIdentifier
})
let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
let best = info.filter { w in
  guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, pids.contains(pid) else { return false }
  return (w[kCGWindowLayer as String] as? Int) == 0
}.max { a, b in
  let ra = (a[kCGWindowBounds as String] as? [String: CGFloat]) ?? [:]
  let rb = (b[kCGWindowBounds as String] as? [String: CGFloat]) ?? [:]
  return (ra["Width"] ?? 0) * (ra["Height"] ?? 0) < (rb["Width"] ?? 0) * (rb["Height"] ?? 0)
}
guard let w = best, let id = w[kCGWindowNumber as String] as? Int,
      let r = w[kCGWindowBounds as String] as? [String: CGFloat] else { exit(1) }
print(id, Int(r["X"]!), Int(r["Y"]!), Int(r["Width"]!), Int(r["Height"]!))
