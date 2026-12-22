// Targeted input for Glyph Dev evidence sessions (Phase 06B).
//
// Every event is posted with CGEvent.postToPid to one process. Nothing goes
// through the HID event tap, so the operator's frontmost app never receives
// automation input, and Glyph Dev never needs to be activated (the operator's
// physical keyboard keeps going to whatever they are using).
//
//   post PID text "string"            type Unicode text
//   post PID key CODE [cmd,shift,ctrl,alt]
//   post PID click X Y [count]        absolute screen points (top-left origin)
//   post PID scroll X Y DY
import CoreGraphics
import Foundation

let a = CommandLine.arguments
guard a.count >= 3, let pid = pid_t(a[1]) else {
  FileHandle.standardError.write("usage: post PID text|key|click|scroll …\n".data(using: .utf8)!)
  exit(2)
}
let src = CGEventSource(stateID: .privateState)  // independent of the physical keyboard state

func flags(_ s: String?) -> CGEventFlags {
  var f: CGEventFlags = []
  for m in (s ?? "").split(separator: ",") {
    switch m {
    case "cmd": f.insert(.maskCommand)
    case "shift": f.insert(.maskShift)
    case "ctrl": f.insert(.maskControl)
    case "alt": f.insert(.maskAlternate)
    default: FileHandle.standardError.write("unknown modifier \(m)\n".data(using: .utf8)!); exit(2)
    }
  }
  return f
}

func gap() { usleep(12_000) }

switch a[2] {
case "text":
  for scalar in a[3].utf16 {
    var c = scalar
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: down)!
      e.flags = []
      e.keyboardSetUnicodeString(stringLength: 1, unicodeString: &c)
      e.postToPid(pid)
      gap()
    }
  }
case "key":
  let code = CGKeyCode(a[3])!
  let f = flags(a.count > 4 ? a[4] : nil)
  for down in [true, false] {
    let e = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: down)!
    e.flags = f
    e.postToPid(pid)
    gap()
  }
case "click":
  let p = CGPoint(x: Double(a[3])!, y: Double(a[4])!)
  let n = a.count > 5 ? Int(a[5])! : 1
  // Window-targeted mouse events need the window number (GLYPH_WINDOW_ID).
  let window = Int64(ProcessInfo.processInfo.environment["GLYPH_WINDOW_ID"] ?? "0") ?? 0
  func stamp(_ e: CGEvent) {
    if window > 0 {
      e.setIntegerValueField(.mouseEventWindowUnderMousePointer, value: window)
      e.setIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent, value: window)
    }
  }
  let move = CGEvent(mouseEventSource: src, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left)!
  stamp(move)
  move.postToPid(pid)
  gap()
  for i in 1...n {
    for t in [CGEventType.leftMouseDown, .leftMouseUp] {
      let e = CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!
      stamp(e)
      e.setIntegerValueField(.mouseEventClickState, value: Int64(i))
      e.postToPid(pid)
      gap()
    }
  }
case "scroll":
  let p = CGPoint(x: Double(a[3])!, y: Double(a[4])!)
  let e = CGEvent(scrollWheelEvent2Source: src, units: .pixel, wheelCount: 1, wheel1: Int32(a[5])!, wheel2: 0, wheel3: 0)!
  e.location = p
  e.postToPid(pid)
default:
  exit(2)
}
