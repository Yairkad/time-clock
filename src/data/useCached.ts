import { useCallback, useEffect, useRef, useState } from 'react';
import { useDialogs } from '../components/Dialogs';
import { useSync } from './context';

const PREFIX = 'tc-cache:';

function read<T>(k: string): T | undefined {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** Drops every cached screen (e.g. on sign-out). */
export function clearScreenCache() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
}

/**
 * Online data with a local copy: shows the last result immediately (no empty screen on open),
 * then refreshes from the server. `loading` is true only when nothing is cached yet.
 */
export function useCached<T>(key: string | null, fetcher: () => Promise<T>, init: T) {
  const { sync } = useSync();
  const { toast } = useDialogs();
  const full = key && sync?.userId ? `${PREFIX}${sync.userId}:${key}` : null;
  const [data, setData] = useState<T>(() => (full ? read<T>(full) : undefined) ?? init);
  const [loading, setLoading] = useState(() => !(full && read<T>(full) !== undefined));
  const [error, setError] = useState<string | null>(null);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  // A different key (e.g. another month) starts from its own cached copy.
  const lastKey = useRef(full);
  if (lastKey.current !== full) {
    lastKey.current = full;
    const c = full ? read<T>(full) : undefined;
    setData(c ?? init);
    setLoading(c === undefined);
  }

  const reload = useCallback(async () => {
    if (!full) return;
    try {
      const v = await fetchRef.current();
      setData(v);
      setError(null);
      try {
        localStorage.setItem(full, JSON.stringify(v));
      } catch {
        /* storage full: still works, just without the copy */
      }
    } catch (e) {
      setError((e as Error).message);
      if (read<T>(full) === undefined) toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [full, toast]);

  useEffect(() => void reload(), [reload]);
  return { data, loading, error, reload };
}
