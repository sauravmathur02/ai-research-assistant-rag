import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

vi.mock('../../src/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/api/client')>();
  return {
    ...actual,
    createSession: vi.fn(async () => ({ session: { id: 's1' } })),
    fetchSession: vi.fn(async () => ({ session: { id: 's1' }, messages: [] })),
    queryAssistant: vi.fn(),
    sendFeedback: vi.fn(async () => ({ ok: true })),
    streamQuery: vi.fn(),
  };
});

import * as api from '../../src/api/client';
import { useChat } from '../../src/features/chat/useChat';

const finalPayload = {
  answer: 'Ownership [Source: a.txt (Chunk 0)]',
  sources: [{ source: 'a.txt', chunk_index: 0, content: 'c', similarity: 90 }],
  agent_trace: [{ agent: 'Planner', status: 'completed', latency_ms: 3 }],
  retrieval_time: 0.05,
  generation_time: 0.4,
  stats: {},
  message_id: 42,
};

describe('useChat', () => {
  beforeEach(() => vi.clearAllMocks());

  it('streams steps and tokens, then stores the final message', async () => {
    let release: () => void = () => undefined;
    vi.mocked(api.streamQuery).mockImplementation(async (_params, handlers) => {
      handlers?.onStep?.({ agent: 'Planner', status: 'completed', latency_ms: 3 });
      handlers?.onToken?.('Owner');
      handlers?.onToken?.('ship');
      await new Promise<void>((r) => {
        release = r;
      });
      return finalPayload as never;
    });
    const onSessionCreated = vi.fn();
    const { result } = renderHook(() => useChat({ sessionId: null, onSessionCreated }));

    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => {
      pending = result.current.send('What prevents data races?');
    });
    await waitFor(() => expect(result.current.live?.text).toBe('Ownership'));
    expect(result.current.live?.steps).toHaveLength(1);
    expect(result.current.phase).toBe('running');

    let ok = false;
    await act(async () => {
      release();
      ok = await pending;
    });

    expect(ok).toBe(true);
    expect(onSessionCreated).toHaveBeenCalledWith('s1');
    expect(result.current.live).toBeNull();
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.selected?.id).toBe(42);
    expect(vi.mocked(api.streamQuery).mock.calls[0][0]).toMatchObject({ sessionId: 's1', useMultiAgent: true });
  });

  it('turns a 429 into a quota card instead of an error', async () => {
    vi.mocked(api.streamQuery).mockRejectedValue(new api.ApiError('Daily limit', 429, { kind: 'daily_queries' }));
    const onError = vi.fn();
    const { result } = renderHook(() => useChat({ sessionId: 's1', onError }));
    await waitFor(() => expect(result.current.phase).toBe('idle'));

    let ok = true;
    await act(async () => {
      ok = await result.current.send('again?');
    });
    expect(ok).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.blocked).toMatchObject({ kind: 'daily_queries', question: 'again?' });
  });

  it('rates optimistically and rolls back on failure', async () => {
    vi.mocked(api.streamQuery).mockResolvedValue(finalPayload as never);
    vi.mocked(api.sendFeedback).mockRejectedValueOnce(new Error('offline'));
    const onError = vi.fn();
    const { result } = renderHook(() => useChat({ sessionId: 's1', onError }));
    await waitFor(() => expect(result.current.phase).toBe('idle'));
    await act(async () => {
      await result.current.send('q');
    });

    await act(async () => {
      await result.current.rate(result.current.messages[0], 1);
    });
    expect(result.current.messages[0].feedback).toBeNull();
    expect(onError).toHaveBeenCalled();

    await act(async () => {
      await result.current.rate(result.current.messages[0], 1);
    });
    expect(result.current.messages[0].feedback).toBe(1);
    expect(api.sendFeedback).toHaveBeenLastCalledWith(42, 1, null);

    await act(async () => {
      await result.current.rate(result.current.messages[0], -1, 'Wrong citation');
    });
    expect(result.current.messages[0].feedback).toBe(-1);
    expect(result.current.messages[0].feedback_reason).toBe('Wrong citation');
    expect(api.sendFeedback).toHaveBeenLastCalledWith(42, -1, 'Wrong citation');
  });
});
