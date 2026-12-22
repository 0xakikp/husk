// click X Y [count] — left click at absolute screen points (Accessibility).
import CoreGraphics
import Foundation
let a = CommandLine.arguments
guard a.count >= 3, let x = Double(a[1]), let y = Double(a[2]) else { print("usage: click X Y [count]"); exit(2) }
let count = a.count > 3 ? Int(a[3]) ?? 1 : 1
let p = CGPoint(x: x, y: y)
CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
usleep(60_000)
for i in 1...count {
  for type in [CGEventType.leftMouseDown, .leftMouseUp] {
    let e = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: .left)
    e?.setIntegerValueField(.mouseEventClickState, value: Int64(i))
    e?.post(tap: .cghidEventTap)
    usleep(30_000)
  }
}
