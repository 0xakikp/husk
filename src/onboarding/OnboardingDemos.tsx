import { IS_MAC } from "../lib/platform";

/* Terminal demonstrations for the walkthrough: synthetic text drawn with CSS,
   never a shell. Each animation ends on a frame that explains the feature by
   itself, which is all that shows with reduced motion. */

const mod = IS_MAC ? "⌘" : "Ctrl+";
const shift = IS_MAC ? "⇧" : "Shift+";

export const TERMINAL_DEMOS = [
  {
    id: "suggest", title: "Autosuggestions", keys: "Tab",
    text: "Matching commands from your history and saved commands appear as you type. Tab inserts one for you to review; Enter always runs exactly what you typed.",
  },
  {
    id: "recall", title: "Glyph Recall", keys: "Ctrl+R",
    text: "Search everything you ran, with how it ended and where. A recalled command lands at the prompt; nothing runs until you press Enter.",
  },
  {
    id: "split", title: "Split terminals", keys: "Pane menu",
    text: "Run a server and a shell side by side. Each pane is its own shell, and the layout comes back next launch with fresh shells.",
  },
  {
    id: "outline", title: "Session outline", keys: "Command Center",
    text: "Every command in a pane as a list you can jump through, with failures marked, and the output of each one a click away.",
  },
  {
    id: "tabs", title: "Tab navigation", keys: `${mod}${shift}A`,
    text: "Find any tab by name, folder or what it is running, and switch to it from the keyboard.",
  },
  {
    id: "focus", title: "Focus Mode", keys: `${mod}${shift}${IS_MAC ? "↩" : "Enter"}`,
    text: "The terminals take the whole window, splits intact. The same keys bring everything back.",
  },
  {
    id: "command", title: "Command Center", keys: IS_MAC ? "⌘K" : "Ctrl K",
    text: "Files, history, commands and every action in one place, from the keyboard.",
  },
] as const;
export type TerminalDemoId = typeof TERMINAL_DEMOS[number]["id"];

const Prompt = ({ dir = "~/relay" }: { dir?: string }) => (
  <><span className="ob-demo__dir">{dir}</span> <span className="ob-demo__caret">❯</span> </>
);

function Scene({ id }: { id: TerminalDemoId }) {
  switch (id) {
    case "suggest":
      return (
        <div className="ob-demo__pane">
          <p><Prompt />npm test <span className="ob-demo__ok">✓</span></p>
          <p className="ob-demo__type"><Prompt /><span className="ob-demo__typed">git sw</span><span className="ob-demo__ghost">itch -c feature/outline</span></p>
          <p className="ob-demo__hint">Tab inserts · Enter runs what you typed</p>
        </div>
      );
    case "recall":
      return (
        <div className="ob-demo__pane">
          <p><Prompt /></p>
          <div className="ob-demo__float">
            <p className="ob-demo__query">Recall · deploy</p>
            <p className="ob-demo__row ob-demo__row--pick"><span>npm run deploy:staging</span><span className="ob-demo__ok">✓ 2 min ago</span></p>
            <p className="ob-demo__row"><span>kubectl rollout status deploy/api</span><span className="ob-demo__ok">✓ yesterday</span></p>
            <p className="ob-demo__row"><span>npm run deploy</span><span className="ob-demo__fail">exit 1</span></p>
          </div>
        </div>
      );
    case "split":
      return (
        <div className="ob-demo__split">
          <div className="ob-demo__pane"><p><Prompt />npm run dev</p><p className="ob-demo__dim">ready on localhost:5173</p></div>
          <div className="ob-demo__pane ob-demo__pane--new"><p><Prompt />git status -sb</p><p className="ob-demo__dim">## main</p></div>
        </div>
      );
    case "outline":
      return (
        <div className="ob-demo__split ob-demo__split--outline">
          <div className="ob-demo__list">
            <p className="ob-demo__row"><span className="ob-demo__ok">✓</span><span>npm install</span></p>
            <p className="ob-demo__row ob-demo__row--pick"><span className="ob-demo__fail">✗</span><span>npm test</span></p>
            <p className="ob-demo__row"><span className="ob-demo__ok">✓</span><span>git status</span></p>
          </div>
          <div className="ob-demo__pane"><p><Prompt />npm test</p><p className="ob-demo__fail">1 failing · outline.test.ts</p><p className="ob-demo__dim">exit 1 · 2.4 s</p></div>
        </div>
      );
    case "tabs":
      return (
        <div className="ob-demo__pane">
          <div className="ob-demo__float">
            <p className="ob-demo__query">tabs: api</p>
            <p className="ob-demo__row ob-demo__row--pick"><span>api</span><span className="ob-demo__dim">npm run dev · running</span></p>
            <p className="ob-demo__row"><span>api-tests</span><span className="ob-demo__dim">at prompt</span></p>
          </div>
        </div>
      );
    case "focus":
      return (
        <div className="ob-demo__window">
          <div className="ob-demo__chrome" />
          <div className="ob-demo__pane ob-demo__pane--wide"><p><Prompt />cargo watch -x test</p><p className="ob-demo__ok">test result: ok. 42 passed</p></div>
        </div>
      );
    case "command":
      return (
        <div className="ob-demo__pane">
          <div className="ob-demo__float">
            <p className="ob-demo__query">open</p>
            <p className="ob-demo__row ob-demo__row--pick"><span>Open folder…</span></p>
            <p className="ob-demo__row"><span>Open Home</span></p>
            <p className="ob-demo__row"><span>Open settings</span></p>
          </div>
        </div>
      );
  }
}

/** One demonstration; remounting it with a new key plays it again. */
export function TerminalDemo({ id, still }: { id: TerminalDemoId; still: boolean }) {
  return (
    <div className="ob-demo" data-demo={id} data-still={still || undefined} aria-hidden="true">
      <Scene id={id} />
    </div>
  );
}
