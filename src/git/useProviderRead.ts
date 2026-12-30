import { useCallback, useEffect, useRef, useState } from "react";

export type ProviderRead<T> = {
  data: T | null;
  /** Why the last read failed. With `data`, the data is an earlier read's
   *  and the view says so. */
  error: string | null;
  loading: boolean;
  refresh: () => void;
};

/** One read from a provider, made when asked (PHASE10B §13). `key` names
 *  what is read: a new key forgets the earlier answer, and null reads
 *  nothing. `refresh` reads again and keeps the earlier answer on screen
 *  until the new one arrives; if the new read fails, the earlier answer
 *  stays, with the error beside it, so a failure never looks like "nothing
 *  there". There is no timer: nothing is read unless something asks. */
export function useProviderRead<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): ProviderRead<T> {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; loading: boolean } | null>(null);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    if (key === null) { setState(null); return; }
    const controller = new AbortController();
    setState((previous) => ({ key, data: previous?.key === key ? previous.data : null, error: null, loading: true }));
    void loader.current(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ key, data, error: null, loading: false }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error && error.message ? error.message : "The provider could not be read.";
        setState((previous) => ({ key, data: previous?.key === key ? previous.data : null, error: message, loading: false }));
      },
    );
    return () => { controller.abort(); };
  }, [key, revision]);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const current = key !== null && state?.key === key ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? null, loading: key !== null && (current?.loading ?? true), refresh };
}
