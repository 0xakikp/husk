// Window-targeted interaction for Glyph Dev evidence sessions (Phase 08B).
//
// Mouse events posted to a process whose window is not key are dropped by
// WebKit (the first click only activates), and the evidence driver must never
// activate Glyph or touch the operator's keyboard and pointer. The macOS
// Accessibility API acts on one element of one process without activating it:
// AXPress is what VoiceOver uses to press a control, AXFocused moves focus.
// It also exercises accessible names, so a control nobody can name cannot be
// driven, which is itself a finding.
//
//   ax PID press  "Label" [nth]   press the nth control whose name is Label
//   ax PID focus  "Label" [nth]   give it keyboard focus
//   ax PID menu   "Label" [nth]   open its context menu (AXShowMenu)
//   ax PID scroll "Label" [nth]   scroll it into view (AXScrollToVisible)
//   ax PID value  "Label" [nth]   print its whole text value (not secure fields)
//   ax PID find   "Label"         list matches: role, name, frame
//   ax PID names  [ROLE]          list named elements (discovery)
//   ax PID focused                print the element with keyboard focus
//                                 (role, names, frame), to check focus moves
//                                 without pressing anything
// A label may carry a role: "AXRadioButton::relay".
//
// Names are AXTitle, AXDescription (aria-label) or a string AXValue, matched
// exactly. It never types, never reads secure fields, and only targets PID.
import ApplicationServices
import Foundation

let args = CommandLine.arguments
guard args.count >= 3, let pid = pid_t(args[1]) else {
  FileHandle.standardError.write("usage: ax PID press|focus|find|names …\n".data(using: .utf8)!)
  exit(2)
}
guard AXIsProcessTrusted() else {
  FileHandle.standardError.write("ax: this process is not trusted for Accessibility\n".data(using: .utf8)!)
  exit(3)
}

func attr(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}
func string(_ element: AXUIElement, _ name: String) -> String? { attr(element, name) as? String }
func names(_ element: AXUIElement) -> [String] {
  var result: [String] = []
  for key in [kAXTitleAttribute, kAXDescriptionAttribute] { if let s = string(element, key as String), !s.isEmpty { result.append(s) } }
  if string(element, kAXRoleAttribute as String) != "AXTextArea", string(element, kAXRoleAttribute as String) != "AXTextField",
     let s = string(element, kAXValueAttribute as String), !s.isEmpty, s.count < 200 { result.append(s) }
  return Array(NSOrderedSet(array: result)) as! [String]
}
func frame(_ element: AXUIElement) -> String {
  var point = CGPoint.zero, size = CGSize.zero
  if let p = attr(element, kAXPositionAttribute as String) { AXValueGetValue(p as! AXValue, .cgPoint, &point) }
  if let s = attr(element, kAXSizeAttribute as String) { AXValueGetValue(s as! AXValue, .cgSize, &size) }
  return "\(Int(point.x)),\(Int(point.y)) \(Int(size.width))x\(Int(size.height))"
}

let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 3)
var visited = 0
func walk(_ element: AXUIElement, _ visit: (AXUIElement) -> Bool) -> Bool {
  visited += 1
  if visited > 60_000 { return false }
  if visit(element) { return true }
  for key in [kAXChildrenAttribute as String] {
    if let children = attr(element, key) as? [AXUIElement] {
      for child in children where walk(child, visit) { return true }
    }
  }
  return false
}

let command = args[2]
let rawLabel = args.count > 3 ? args[3] : ""
// "AXRadioButton::relay" limits a match to one role when names repeat.
let roleFilter: String? = rawLabel.contains("::") ? String(rawLabel.components(separatedBy: "::")[0]) : nil
let label = rawLabel.contains("::") ? rawLabel.components(separatedBy: "::").dropFirst().joined(separator: "::") : rawLabel
let nth = args.count > 4 ? Int(args[4]) ?? 1 : 1
let roots = (attr(app, kAXWindowsAttribute as String) as? [AXUIElement]) ?? []

switch command {
case "focused":
  // The application's focused element is only reported while it is active,
  // which the driver never makes it, so look for the element that says so.
  var focused: AXUIElement?
  if let element = attr(app, kAXFocusedUIElementAttribute as String) { focused = (element as! AXUIElement) }
  for root in roots where focused == nil {
    _ = walk(root) { element in
      guard (attr(element, kAXFocusedAttribute as String) as? Bool) == true,
            string(element, kAXRoleAttribute as String) != "AXWindow" else { return false }
      focused = element
      return true
    }
  }
  guard let focused else { print("none"); exit(0) }
  print("\(string(focused, kAXRoleAttribute as String) ?? "?")\t\(names(focused).joined(separator: " | "))\t\(frame(focused))")
case "names":
  for root in roots {
    _ = walk(root) { element in
      let role = string(element, kAXRoleAttribute as String) ?? "?"
      if label.isEmpty || role == label { for n in names(element) { print("\(role)\t\(n)\t\(frame(element))") } }
      return false
    }
  }
case "find", "press", "focus", "menu", "scroll", "value":
  var seen = 0
  var found: AXUIElement?
  // WebKit builds its accessibility tree lazily: the first query after a
  // launch or a large DOM change can return a partial tree. Retry briefly.
  for attempt in 0..<5 where seen == 0 {
    if attempt > 0 { usleep(400_000); visited = 0 }
    let windows = (attr(app, kAXWindowsAttribute as String) as? [AXUIElement]) ?? []
    for root in windows where found == nil {
      _ = walk(root) { element in
        guard names(element).contains(label) else { return false }
        if let roleFilter, string(element, kAXRoleAttribute as String) != roleFilter { return false }
        seen += 1
        if command == "find" { print("\(string(element, kAXRoleAttribute as String) ?? "?")\t\(label)\t\(frame(element))"); return false }
        if seen == nth { found = element; return true }
        return false
      }
    }
  }
  if command == "find" { exit(seen > 0 ? 0 : 1) }
  guard let element = found else { FileHandle.standardError.write("ax: no element named \(label) (#\(nth))\n".data(using: .utf8)!); exit(1) }
  if command == "value" {
    // names() keeps values under 200 characters; this reads one element whole,
    // for example a composer's prefilled text. Never a secure field.
    guard string(element, kAXRoleAttribute as String) != "AXSecureTextField", (string(element, kAXSubroleAttribute as String) ?? "") != "AXSecureTextField" else {
      FileHandle.standardError.write("ax: refusing to read a secure field\n".data(using: .utf8)!); exit(1)
    }
    print(string(element, kAXValueAttribute as String) ?? "")
    exit(0)
  }
  let result = command == "press" ? AXUIElementPerformAction(element, kAXPressAction as CFString)
    : command == "menu" ? AXUIElementPerformAction(element, kAXShowMenuAction as CFString)
    : command == "scroll" ? AXUIElementPerformAction(element, "AXScrollToVisible" as CFString)
    : AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
  if result != .success { FileHandle.standardError.write("ax: \(command) failed (\(result.rawValue))\n".data(using: .utf8)!); exit(1) }
default:
  FileHandle.standardError.write("ax: unknown command \(command)\n".data(using: .utf8)!)
  exit(2)
}
