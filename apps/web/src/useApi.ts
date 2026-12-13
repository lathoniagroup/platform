import { useEffect, useState } from 'react';
import { api, describeError } from './api';

/** Fetches `path` whenever it or `version` changes. */
export function useApi<T>(path: string | null, version: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path)
      .then((d) => live && (setData(d), setError(null)))
      .catch((e: unknown) => live && setError(describeError(e)));
    return () => {
      live = false;
    };
  }, [path, version]);
  return { data, error };
}
