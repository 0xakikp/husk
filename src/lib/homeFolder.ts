import { useEffect, useState } from "react";
import { homeDir } from "../fs";

/* Asked for once (an IPC read) and shared by everything that shortens a path. */
let request: Promise<string> | null = null;
let known = "";

/** The local home folder, or "" until it is known. */
export function useHomeFolder(): string {
  const [home, setHome] = useState(known);
  useEffect(() => {
    if (known) return;
    let live = true;
    request ??= homeDir().then((path) => path || "", () => "");
    void request.then((path) => {
      known = path;
      if (live) setHome(path);
    });
    return () => { live = false; };
  }, []);
  return home;
}
