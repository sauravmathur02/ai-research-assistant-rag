import { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { navigate } from '../../app/routes';
import { useAuth } from '../../state/AuthContext';
import { Dialog } from '../../ui/primitives';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
export const BOT_CHECK_ENABLED = Boolean(TURNSTILE_SITE_KEY);

function useTurnstile(containerRef, active) {
  const [token, setToken] = useState(null);
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !containerRef.current) return undefined;
    let widgetId = null;
    const render = () => {
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: setToken,
        'expired-callback': () => setToken(null),
      });
    };
    if (window.turnstile) render();
    else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      script.async = true;
      script.onload = render;
      document.head.appendChild(script);
    }
    return () => widgetId && window.turnstile?.remove(widgetId);
  }, [containerRef, active]);
  return token;
}

const TITLES = { login: 'Sign in', register: 'Create an account', guest: 'Start the demo' };

export default function AuthDialog() {
  const { user, dialog, closeAuth, openAuth, login, register, startGuest } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const turnstileRef = useRef(null);
  const botToken = useTurnstile(turnstileRef, dialog);

  if (!dialog) return null;
  const upgrading = dialog === 'register' && user?.is_guest;
  const needsBotCheck = BOT_CHECK_ENABLED && !botToken && dialog !== 'login';

  async function submit(e) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (dialog === 'login') await login(email, password);
      else if (dialog === 'register') await register({ email, password, displayName, turnstileToken: botToken });
      else await startGuest(botToken);
      closeAuth();
      if (!window.location.hash.startsWith('#/app')) navigate('/app/chat');
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={upgrading ? 'Save your workspace' : TITLES[dialog]} onClose={closeAuth}>
      {dialog === 'guest' ? (
        <div className="form">
          <p className="muted">Complete the quick check to open a guest workspace with sample documents.</p>
          <div ref={turnstileRef} />
          <button type="button" className="btn btn-primary w-full" disabled={busy || needsBotCheck} onClick={submit}>
            {busy && <span className="spinner" />} Open the demo
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={submit}>
          {upgrading && (
            <p className="muted">Your documents, datasets and chats stay. The workspace stops expiring.</p>
          )}
          {dialog === 'register' && (
            <label className="field">
              <span>Name (optional)</span>
              <input className="text-input" value={displayName} maxLength={80} onChange={(e) => setDisplayName(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input className="text-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Password{dialog === 'register' && ' (8+ characters)'}</span>
            <input
              className="text-input"
              type="password"
              required
              minLength={dialog === 'register' ? 8 : 1}
              autoComplete={dialog === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {dialog === 'register' && <div ref={turnstileRef} />}
          <button type="submit" className="btn btn-primary w-full" disabled={busy || needsBotCheck}>
            {busy && <span className="spinner" />}
            {dialog === 'login' ? 'Sign in' : upgrading ? 'Save workspace' : 'Create account'}
          </button>
          <button type="button" className="link-btn" onClick={() => openAuth(dialog === 'login' ? 'register' : 'login')}>
            {dialog === 'login' ? 'No account yet? Create one' : 'Already have an account? Sign in'}
          </button>
        </form>
      )}
      {error && (
        <div className="banner banner-error">
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}
    </Dialog>
  );
}
