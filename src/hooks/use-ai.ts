import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';

/** Runs an AI request, tracks loading/error, and keeps the last request for Retry/Regenerate. */
export function useAiRequest<T = any>() {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<{ path: string; json: unknown } | null>(null);

  const run = useCallback(async (path: string, json: unknown): Promise<T | null> => {
    last.current = { path, json };
    setLoading(true);
    setError(null);
    try {
      const r = await api<T>(path, { json });
      setData(r);
      return r;
    } catch (e) {
      const msg = errorMessage(e);
      setError(msg);
      toast.error(msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const retry = useCallback(() => (last.current ? run(last.current.path, last.current.json) : Promise.resolve(null)), [run]);
  const reset = useCallback(() => {
    setData(null);
    setError(null);
  }, []);
  return { data, setData, loading, error, run, retry, reset };
}

export function useList<T>(path: string) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api<{ items: T[] }>(path);
      setItems(r.items);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [path]);
  return { items, setItems, loading, error, load };
}
