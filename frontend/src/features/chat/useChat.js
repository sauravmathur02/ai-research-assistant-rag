import { useCallback, useEffect, useRef, useState } from 'react';
import { createSession, fetchSession, queryAssistant, streamQuery } from '../../api/client';

function toMessage(m, fallbackId) {
  return {
    id: m.id ?? m.message_id ?? fallbackId,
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
  };
}

/**
 * Chat state for one session.
 * phase: 'loading' (fetching history) | 'idle' | 'running' (answer in flight)
 * live:  { question, text, steps } while running, built from SSE step/token events
 */
export function useChat({ sessionId, onSessionCreated, onTurnDone, onError }) {
  const [messages, setMessages] = useState([]);
  const [phase, setPhase] = useState('idle');
  const [live, setLive] = useState(null);
  const [blocked, setBlocked] = useState(null); // { kind, message, retry } when a quota is hit
  const [selectedId, setSelectedId] = useState(null);
  const createdHere = useRef(null);
  const abortRef = useRef(null);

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
    async (question, { compare = false, web = false, singlePass = false } = {}) => {
      if (phase === 'running') return false;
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
        const msg = toMessage({ ...res, question }, `local-${Date.now()}`);
        setMessages((prev) => [...prev, msg]);
        setSelectedId(msg.id);
        return true;
      } catch (err) {
        if (err?.name === 'AbortError') return false;
        if (err?.status === 429) {
          setBlocked({ kind: err.body?.kind || 'rate', message: err.message, question, options: { compare, web, singlePass } });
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

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const clearBlocked = useCallback(() => setBlocked(null), []);

  const selected = messages.find((m) => m.id === selectedId) || messages.at(-1) || null;

  return { messages, phase, live, blocked, clearBlocked, selected, setSelectedId, send, stop };
}
