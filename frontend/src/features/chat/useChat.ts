import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, createSession, fetchSession, queryAssistant, sendFeedback, streamQuery } from '../../api/client';
import type { AgentStep, ChatMessage, SendOptions } from '../../types';

export interface LiveAnswer {
  question: string;
  text: string;
  steps: AgentStep[];
}

export interface Blocked {
  kind: string;
  message: string;
  question: string;
  options: SendOptions;
}

type ErrorHandler = (err: unknown, title?: string) => void;

export function toMessage(m: Record<string, any>, fallbackId?: string): ChatMessage {
  return {
    id: m.id ?? m.message_id ?? fallbackId ?? `local-${Date.now()}`,
    question: m.question,
    answer: m.answer || '',
    sources: m.sources || [],
    stats: m.stats || {},
    agent_trace: m.agent_trace || [],
    plan_steps: m.plan_steps || [],
    sql_result: m.sql_result || null,
    web_results: m.web_results || [],
    standalone_query: m.standalone_query || '',
    retrieval_time: m.retrieval_time || 0,
    generation_time: m.generation_time || 0,
    created_at: m.created_at || new Date().toISOString(),
    feedback: m.feedback ?? null,
  };
}

/**
 * Chat state for one session.
 * phase: 'loading' (fetching history) | 'idle' | 'running' (answer in flight)
 * live:  question, streamed text and completed agent steps while running
 */
export function useChat({
  sessionId,
  onSessionCreated,
  onTurnDone,
  onError,
}: {
  sessionId: string | null;
  onSessionCreated?: (id: string) => void;
  onTurnDone?: () => void;
  onError?: ErrorHandler;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [phase, setPhase] = useState<'loading' | 'idle' | 'running'>('idle');
  const [live, setLive] = useState<LiveAnswer | null>(null);
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  const [selectedId, setSelectedId] = useState<ChatMessage['id'] | null>(null);
  const lastOptions = useRef<SendOptions>({});
  const createdHere = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      setSelectedId(null);
      return undefined;
    }
    if (createdHere.current === sessionId) {
      createdHere.current = null; // just created by send(): we already hold its messages
      return undefined;
    }
    let cancelled = false;
    setPhase('loading');
    fetchSession(sessionId)
      .then((data) => {
        if (cancelled) return;
        const msgs = (data.messages || []).map((m) => toMessage(m));
        setMessages(msgs);
        setSelectedId(msgs.at(-1)?.id ?? null);
      })
      .catch((err) => !cancelled && onError?.(err, 'Could not open this chat.'))
      .finally(() => !cancelled && setPhase('idle'));
    return () => {
      cancelled = true;
    };
  }, [sessionId, onError]);

  const send = useCallback(
    async (question: string, options: SendOptions = {}): Promise<boolean> => {
      if (phase === 'running') return false;
      const { compare = false, web = false, singlePass = false } = options;
      lastOptions.current = options;
      setBlocked(null);
      setPhase('running');
      setLive({ question, text: '', steps: [] });
      let sid = sessionId;
      try {
        if (!sid) {
          const created = await createSession(question.slice(0, 48));
          sid = created.session.id;
          createdHere.current = sid;
          onSessionCreated?.(sid);
        }
        const params = {
          question,
          chatHistory: messages,
          forceComparison: compare,
          useMultiAgent: !singlePass,
          enableWebSearch: web && !singlePass,
          sessionId: sid,
        };
        let res;
        if (singlePass) {
          res = await queryAssistant(params);
        } else {
          const ctrl = new AbortController();
          abortRef.current = ctrl;
          res = await streamQuery(params, {
            signal: ctrl.signal,
            onStep: (step) => setLive((l) => l && { ...l, steps: [...l.steps, step] }),
            onToken: (t) => setLive((l) => l && { ...l, text: l.text + t }),
            onReset: () => setLive((l) => l && { ...l, text: '' }),
            onReplace: (t) => setLive((l) => l && { ...l, text: t }),
          });
        }
        const msg = toMessage({ ...res, question });
        setMessages((prev) => [...prev, msg]);
        setSelectedId(msg.id);
        return true;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return false;
        if (err instanceof ApiError && err.status === 429) {
          setBlocked({ kind: err.kind || 'llm_quota', message: err.message, question, options });
        } else {
          onError?.(err, 'The question could not be answered.');
        }
        return false;
      } finally {
        abortRef.current = null;
        setLive(null);
        setPhase('idle');
        onTurnDone?.();
      }
    },
    [phase, sessionId, messages, onSessionCreated, onTurnDone, onError],
  );

  /** Ask the same question again (adds a new answer below). */
  const regenerate = useCallback(
    (message: ChatMessage) => send(message.question, { ...lastOptions.current, compare: Boolean(message.stats?.comparison_mode) }),
    [send],
  );

  /** Optimistically record 👍/👎 and optional failure tag; clicking active value clears it. */
  const rate = useCallback(
    async (message: ChatMessage, value: 1 | -1, reason?: string | null) => {
      if (typeof message.id !== 'number') return;
      const next = reason !== undefined ? value : message.feedback === value ? null : value;
      const nextReason =
        reason !== undefined
          ? message.feedback_reason === reason
            ? null
            : reason
          : next === -1
            ? (message.feedback_reason ?? null)
            : null;
      const patch = (fb: ChatMessage['feedback'], fbReason: string | null) =>
        setMessages((prev) =>
          prev.map((m) => (m.id === message.id ? { ...m, feedback: fb, feedback_reason: fbReason } : m)),
        );
      patch(next, nextReason);
      try {
        await sendFeedback(message.id, next ?? 0, nextReason);
      } catch (err) {
        patch(message.feedback, message.feedback_reason ?? null);
        onError?.(err, 'Could not save feedback.');
      }
    },
    [onError],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const clearBlocked = useCallback(() => setBlocked(null), []);
  const selected = messages.find((m) => m.id === selectedId) || messages.at(-1) || null;

  return { messages, phase, live, blocked, clearBlocked, selected, setSelectedId, send, regenerate, rate, stop };
}
