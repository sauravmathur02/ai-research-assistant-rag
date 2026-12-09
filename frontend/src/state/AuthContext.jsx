import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as api from '../api/client';
import { useToast } from './ToastContext';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const toast = useToast();
  const [user, setUser] = useState(() => (api.isAuthenticated() ? api.getStoredUser() : null));
  // null | 'login' | 'register' | 'guest' (guest is only used when a bot check is configured)
  const [dialog, setDialog] = useState(null);

  useEffect(
    () =>
      api.onAuthChange((tokens, reason) => {
        setUser(tokens?.user || null);
        if (!tokens && reason === 'expired') toast.push({ kind: 'info', title: 'Your session expired. Please sign in again.' });
      }),
    [toast],
  );

  const signOut = useCallback(async () => {
    await api.logout();
    localStorage.removeItem('ara_session_id');
  }, []);

  const deleteAccount = useCallback(async () => {
    await api.deleteAccount();
    localStorage.removeItem('ara_session_id');
  }, []);

  const value = useMemo(
    () => ({
      user,
      dialog,
      openAuth: setDialog,
      closeAuth: () => setDialog(null),
      startGuest: api.startGuest,
      login: api.login,
      register: api.register,
      signOut,
      deleteAccount,
    }),
    [user, dialog, signOut, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
