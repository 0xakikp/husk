import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

// Change this line while the preview is open: Vite updates the page in place.
const HEADLINE = "Vite + React fixture";

function useViewport() {
  const read = () => `${window.innerWidth} × ${window.innerHeight} CSS px at ${window.devicePixelRatio}×`;
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(read());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

function App() {
  const [count, setCount] = useState(0);
  const [answers, setAnswers] = useState([]);
  const viewport = useViewport();
  // Each answer is shown and logged; "granted" would be a failure of the check.
  const ask = (what, request) => {
    const note = (answer) => { console.info(`${what}: ${answer}`); setAnswers((previous) => [...previous, `${what}: ${answer}`]); };
    try {
      Promise.resolve(request()).then(
        (result) => note(typeof result === "string" ? result : "granted"),
        (error) => note(`refused (${error && (error.name || error.message || error.code)})`),
      );
    } catch (error) {
      note(`refused (${error && error.name})`);
    }
  };
  return (
    <main>
      <h1>{HEADLINE}</h1>
      <p>
        Viewport: <output id="viewport">{viewport}</output>
        <span className="wide"> · wide layout (1024 px or more)</span>
      </p>
      <p>Touch points: {navigator.maxTouchPoints}. The user agent and touch stay this Mac’s; a viewport size is not device emulation.</p>
      <p>This page reports a <strong className="scheme">colour scheme of</strong>.</p>

      <h2>Console</h2>
      <button type="button" onClick={() => { setCount(count + 1); console.log(`count is ${count + 1}`); }}>Count: {count}</button>
      <button type="button" onClick={() => console.warn("fixture warning from the Warn button")}>Warn</button>
      <button type="button" onClick={() => { throw new Error("Fixture error from the Throw button"); }}>Throw an error</button>
      <button type="button" onClick={() => { Promise.reject(new Error("Fixture rejection")); }}>Reject a promise</button>

      <h2>Permissions (each should be refused, without a system prompt)</h2>
      <button type="button" onClick={() => ask("Camera", () => navigator.mediaDevices.getUserMedia({ video: true }))}>Ask for the camera</button>
      <button type="button" onClick={() => ask("Microphone", () => navigator.mediaDevices.getUserMedia({ audio: true }))}>Ask for the microphone</button>
      <button type="button" onClick={() => ask("Location", () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject)))}>Ask for location</button>
      <button type="button" onClick={() => ask("Notifications", () => (typeof Notification === "undefined" ? Promise.reject(new Error("no Notification API")) : Notification.requestPermission()))}>Ask to notify</button>
      <output id="permissions">{answers.join(" · ") || "not asked"}</output>

      <h2>Navigation</h2>
      <ul>
        <li><a href="/other.html">Another page</a> (Back and Forward)</li>
        <li><a href="https://example.com/" target="_blank" rel="noreferrer">A new window</a> (blocked, offered as a new preview)</li>
        <li><button type="button" onClick={() => window.open("https://example.com/")}>window.open</button> (blocked, offered)</li>
        <li><a href="/other.html" download="other.html">Download a page</a> (previews never save files)</li>
        <li><a href="file:///etc/hosts">A local file</a> (refused: web pages never open files)</li>
        <li><a href="tauri://localhost/">Glyph’s own interface</a> (refused)</li>
        <li><a href="mailto:fixture@example.invalid">An e-mail link</a> (refused)</li>
      </ul>
    </main>
  );
}

console.info("Vite + React fixture loaded");
createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
