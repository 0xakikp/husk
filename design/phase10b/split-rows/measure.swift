// Load a local page in an offscreen WKWebView (the engine Glyph runs in) and
// print what its window.report() returns. No window is shown or activated.
import AppKit
import WebKit

let path = CommandLine.arguments[1]
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

final class Loader: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
      webView.evaluateJavaScript("JSON.stringify(window.report(), null, 1)") { result, error in
        print((result as? String) ?? "error: \(String(describing: error))")
        exit(0)
      }
    }
  }
}

let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 900))
let loader = Loader()
webView.navigationDelegate = loader
let url = URL(fileURLWithPath: path)
webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
DispatchQueue.main.asyncAfter(deadline: .now() + 30) { print("timeout"); exit(1) }
app.run()
