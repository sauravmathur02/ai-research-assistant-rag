import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { deleteSession, fetchDocuments, fetchMe, fetchSessions, renameSession as apiRenameSession } from '../api/client';
import { useToast } from './ToastContext';

const WorkspaceContext = createContext(null);
const SESSION_KEY = 'ara_session_id';

const EMPTY = { documents: [], datasets: [], chunksCount: 0, sessions: [], quota: null, loaded: false };

export function WorkspaceProvider({ children }) {
  const toast = useToast();
  const [data, setData] = useState(EMPTY);
  const [activeSessionId, setActiveSessionIdState] = useState(() => localStorage.getItem(SESSION_KEY));
  const [draft, setDraft] = useState(null); // { text, options } handed to the chat composer

  const setActiveSessionId = useCallback((id) => {
    setActiveSessionIdState(id || null);
    if (id) localStorage.setItem(SESSION_KEY, id);
    else localStorage.removeItem(SESSION_KEY);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [docs, sess, me] = await Promise.all([fetchDocuments(), fetchSessions(), fetchMe()]);
      setData({
        documents: docs.documents || [],
        datasets: docs.datasets || [],
        chunksCount: docs.chunks_count || 0,
        sessions: sess.sessions || [],
        quota: me.quota || null,
        loaded: true,
      });
      return sess.sessions || [];
    } catch (err) {
      if (err?.status !== 401) toast.error(err, 'Could not load your workspace.');
      setData((d) => ({ ...d, loaded: true }));
      return null;
    }
  }, [toast]);

  useEffect(() => {
    refresh().then((sessions) => {
      if (!sessions) return;
      const saved = localStorage.getItem(SESSION_KEY);
      if (saved && !sessions.some((s) => s.id === saved)) setActiveSessionId(sessions[0]?.id || null);
    });
  }, [refresh, setActiveSessionId]);

  const applyDocuments = useCallback((payload) => {
    setData((d) => ({
      ...d,
      documents: payload.documents || [],
      datasets: payload.datasets || [],
      chunksCount: payload.chunks_count || 0,
    }));
  }, []);

  const removeSession = useCallback(
    async (id) => {
      const previous = data.sessions;
      const remaining = previous.filter((s) => s.id !== id);
      setData((d) => ({ ...d, sessions: remaining }));
      if (id === activeSessionId) setActiveSessionId(remaining[0]?.id || null);
      try {
        await deleteSession(id);
      } catch (err) {
        setData((d) => ({ ...d, sessions: previous }));
        toast.error(err, 'Could not delete the chat.');
      }
    },
    [data.sessions, activeSessionId, setActiveSessionId, toast],
  );

  const renameSession = useCallback(
    async (id, title) => {
      const previous = data.sessions;
      setData((d) => ({ ...d, sessions: d.sessions.map((s) => (s.id === id ? { ...s, title } : s)) }));
      try {
        await apiRenameSession(id, title);
      } catch (err) {
        setData((d) => ({ ...d, sessions: previous }));
        toast.error(err, 'Could not rename the chat.');
      }
    },
    [data.sessions, toast],
  );

  const value = useMemo(
    () => ({ ...data, activeSessionId, setActiveSessionId, refresh, applyDocuments, removeSession, renameSession, draft, setDraft }),
    [data, activeSessionId, setActiveSessionId, refresh, applyDocuments, removeSession, renameSession, draft],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export const useWorkspace = () => useContext(WorkspaceContext);
