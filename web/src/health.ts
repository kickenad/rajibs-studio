import { useCallback, useEffect, useRef, useState } from 'react';

export interface Health {
  status: 'ok' | 'unavailable';
  commit: string;
  checks: {
    database: { status: 'ok' | 'error'; latency_ms: number | null };
  };
}

export type HealthState =
  | { kind: 'loading' }
  | { kind: 'loaded'; health: Health; checkedAt: Date }
  /** No usable answer: the request failed, or the reply was not a health document. */
  | { kind: 'unreachable'; checkedAt: Date };

const REFRESH_MS = 15_000;

function isHealth(value: unknown): value is Health {
  if (typeof value !== 'object' || value === null) return false;
  const doc = value as { status?: unknown; commit?: unknown; checks?: { database?: { status?: unknown } } };
  return (
    (doc.status === 'ok' || doc.status === 'unavailable') &&
    typeof doc.commit === 'string' &&
    (doc.checks?.database?.status === 'ok' || doc.checks?.database?.status === 'error')
  );
}

async function fetchHealth(signal: AbortSignal): Promise<Health> {
  // A 503 still carries a health document saying which check failed.
  const response = await fetch('/v1/health', { signal, headers: { accept: 'application/json' } });
  const body: unknown = await response.json();
  if (!isHealth(body)) throw new Error('unexpected health response');
  return body;
}

export function useHealth(): { state: HealthState; refreshing: boolean; refresh: () => void } {
  const [state, setState] = useState<HealthState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setRefreshing(true);
    try {
      const health = await fetchHealth(controller.signal);
      setState({ kind: 'loaded', health, checkedAt: new Date() });
    } catch {
      if (controller.signal.aborted) return;
      setState({ kind: 'unreachable', checkedAt: new Date() });
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void load();
    };
    tick();
    const timer = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      inFlight.current?.abort();
    };
  }, [load]);

  return { state, refreshing, refresh: () => void load() };
}
