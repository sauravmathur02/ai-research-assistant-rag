import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Info, X } from 'lucide-react';

const ToastContext = createContext(null);
const ICONS = { error: AlertCircle, success: CheckCircle2, info: Info };

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const push = useCallback(
    (toast) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { id, kind: 'info', ...toast }]);
      setTimeout(() => dismiss(id), toast.kind === 'error' ? 9000 : 4500);
    },
    [dismiss],
  );

  const api = useMemo(
    () => ({
      push,
      success: (title) => push({ kind: 'success', title }),
      error: (err, title) =>
        push({
          kind: 'error',
          title: title || err?.message || 'Something went wrong.',
          detail: title ? err?.message : undefined,
          requestId: err?.requestId,
        }),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = ICONS[t.kind] || Info;
          return (
            <div key={t.id} className={`toast toast-${t.kind}`}>
              <Icon size={16} className="toast-icon" />
              <div className="toast-body">
                <div className="toast-title">{t.title}</div>
                {t.detail && <div className="toast-detail">{t.detail}</div>}
                {t.requestId && (
                  <button
                    type="button"
                    className="toast-rid"
                    title="Copy request ID"
                    onClick={() => navigator.clipboard?.writeText(t.requestId)}
                  >
                    <Copy size={11} /> request {t.requestId}
                  </button>
                )}
              </div>
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
