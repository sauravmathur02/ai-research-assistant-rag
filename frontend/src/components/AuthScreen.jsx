import { useEffect, useRef, useState } from 'react';
import { AlertCircle, FlaskConical, LogIn, Rocket, UserPlus } from 'lucide-react';
import { login, register, startGuest } from '../api/client';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';

function useTurnstile(containerRef) {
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
  }, [containerRef]);
  return { token, required: Boolean(TURNSTILE_SITE_KEY) };
}

export default function AuthScreen({ onAuthenticated, initialMode = 'welcome', onCancel }) {
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const turnstileRef = useRef(null);
  const turnstile = useTurnstile(turnstileRef);

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      onAuthenticated(await action());
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  const needsBotCheck = turnstile.required && !turnstile.token && mode !== 'login';

  return (
    <div className="auth-shell">
      <div className="card auth-card">
        <div className="auth-brand">
          <div className="page-hdr-logo">
            <FlaskConical size={22} />
          </div>
          <div>
            <div className="page-hdr-t1">AI Research Assistant</div>
            <div className="page-hdr-t2">Multi-agent RAG · pgvector hybrid search · SQL sandbox</div>
          </div>
        </div>

        {mode === 'welcome' && (
          <>
            <p className="auth-lead">
              Ask questions across documents and datasets. A LangGraph planner routes each question to retrieval, SQL, or
              web agents and streams back a cited answer.
            </p>
            <button type="button" className="btn btn-primary auth-wide" disabled={busy || needsBotCheck} onClick={() => run(() => startGuest(turnstile.token))}>
              {busy ? <span className="spinner" /> : <Rocket size={16} />} Try the demo as a guest
            </button>
            <p className="auth-hint">No signup needed. The guest workspace comes with sample documents and is deleted after 72 hours.</p>
            <div className="auth-divider">or</div>
            <div className="auth-row">
              <button type="button" className="btn btn-secondary" onClick={() => setMode('login')}>
                <LogIn size={15} /> Sign in
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setMode('register')}>
                <UserPlus size={15} /> Create account
              </button>
            </div>
          </>
        )}

        {(mode === 'login' || mode === 'register') && (
          <form
            className="auth-form"
            onSubmit={(e) => {
              e.preventDefault();
              run(() =>
                mode === 'login'
                  ? login(email, password)
                  : register({ email, password, displayName, turnstileToken: turnstile.token }),
              );
            }}
          >
            {mode === 'register' && (
              <label className="auth-field">
                <span>Display name</span>
                <input className="text-input" value={displayName} maxLength={80} onChange={(e) => setDisplayName(e.target.value)} />
              </label>
            )}
            <label className="auth-field">
              <span>Email</span>
              <input className="text-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="auth-field">
              <span>Password</span>
              <input
                className="text-input"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary auth-wide" disabled={busy || needsBotCheck}>
              {busy && <span className="spinner" />}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
            <button type="button" className="btn btn-secondary auth-wide" onClick={() => (onCancel ? onCancel() : setMode('welcome'))}>
              Back
            </button>
          </form>
        )}

        <div ref={turnstileRef} className="auth-turnstile" />

        {error && (
          <div className="banner banner-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
