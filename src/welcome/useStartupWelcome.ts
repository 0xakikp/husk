import { useCallback, useState } from "react";
import { getPrefs, setPrefs } from "../settings/preferences";

/** Native preferences are hydrated before App mounts. Decide once per main-app
 * mount, not on preference updates, terminal creation, focus, or waking up.
 *
 * A new profile gets the first-run walkthrough; every other profile opens as
 * its startup view says (Home, the previous workspace or a fresh terminal).
 * Profiles from before the walkthrough existed count as finished, so an
 * upgrade never sends anyone through it. */
export function useStartupWelcome() {
  const [launch] = useState(() => {
    const prefs = getPrefs();
    return { walkthrough: !prefs.onboardingCompleted, home: prefs.onboardingCompleted && prefs.startupView === "home" };
  });
  const [isOpen, setOpen] = useState(launch.walkthrough);
  /** Shows the walkthrough again (Command Center, Settings or Home). */
  const show = useCallback(() => setOpen(true), []);
  /** Finished or skipped: it is not shown at launch again. */
  const dismiss = useCallback(() => {
    setPrefs({ hasSeenWelcome: true, onboardingCompleted: true, onboardingStep: 0 });
    setOpen(false);
  }, []);
  /** Set aside to visit Settings: its stage is kept, and an unfinished
   * walkthrough resumes there at the next launch. */
  const pause = useCallback(() => setOpen(false), []);
  return { isOpen, show, dismiss, pause, startsAtHome: launch.home };
}
