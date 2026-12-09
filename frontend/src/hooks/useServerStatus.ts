import { useEffect, useSyncExternalStore } from 'react';
import { checkReady } from '../api/client';

// One shared poller for the whole app. The free Hugging Face Space sleeps when idle and takes
// up to a minute to wake, so the UI shows a "waking up" state instead of errors.
export type ServerStatus = 'idle' | 'checking' | 'waking' | 'ready' | 'down';

const POLL_MS = 3000;
const GIVE_UP_MS = 120000;

let state: { status: ServerStatus; startedAt: number | null } = { status: 'idle', startedAt: null };
let polling = false;
const listeners = new Set<() => void>();

function setState(patch: Partial<typeof state>): void {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

export function ensurePolling(): void {
  if (polling || state.status === 'ready') return;
  polling = true;
  setState({ status: 'checking', startedAt: Date.now() });
  const tick = async () => {
    if (await checkReady()) {
      polling = false;
      setState({ status: 'ready' });
      return;
    }
    if (Date.now() - (state.startedAt ?? 0) > GIVE_UP_MS) {
      polling = false;
      setState({ status: 'down' });
      return;
    }
    setState({ status: 'waking' });
    setTimeout(tick, POLL_MS);
  };
  void tick();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useServerStatus(autoStart = true) {
  const snapshot = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (autoStart) ensurePolling();
  }, [autoStart]);
  return {
    ...snapshot,
    retry: () => {
      polling = false;
      setState({ status: 'idle' });
      ensurePolling();
    },
  };
}
