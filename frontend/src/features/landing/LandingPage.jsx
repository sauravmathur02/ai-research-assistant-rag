import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Code2, Database, Moon, PlayCircle, SearchCheck, Sun } from 'lucide-react';
import { API_ROOT } from '../../api/client';
import { href, navigate } from '../../app/routes';
import { FEATURES, METRICS, PIPELINE, PROJECT, STACK } from '../../content/projectFacts';
import { useServerStatus } from '../../hooks/useServerStatus';
import { useTheme } from '../../hooks/useTheme';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { Logo } from '../../ui/primitives';
import { BOT_CHECK_ENABLED } from '../auth/AuthDialog';
import HeroPreview from './HeroPreview';
import WakeUpScreen from './WakeUpScreen';

const FEATURE_ICONS = [SearchCheck, Database, Code2];

function ServerPill({ status }) {
  const label = { ready: 'Demo server online', waking: 'Demo server waking up', checking: 'Checking demo server', down: 'Demo server offline' };
  return (
    <span className={`server-pill ${status}`}>
      <span className="server-dot" />
      {label[status] || 'Checking demo server'}
    </span>
  );
}

export function SiteHeader() {
  const [theme, toggleTheme] = useTheme();
  return (
    <header className="site-head">
      <a className="brand" href={href('/')}>
        <Logo size={18} />
        <span>{PROJECT.name}</span>
      </a>
      <nav className="site-nav">
        <a href={href('/about')}>How it works</a>
        <a href={`${API_ROOT}/api/docs`} target="_blank" rel="noreferrer">
          API docs
        </a>
        <a href={PROJECT.githubUrl} target="_blank" rel="noreferrer">
          GitHub
        </a>
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </nav>
    </header>
  );
}

export default function LandingPage() {
  const { user, startGuest, openAuth } = useAuth();
  const toast = useToast();
  const server = useServerStatus(); // starts waking the Space as soon as the page opens
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!pending || server.status !== 'ready') return;
    let cancelled = false;
    startGuest()
      .then(() => !cancelled && navigate('/app/chat'))
      .catch((err) => !cancelled && toast.error(err, 'Could not start the demo.'))
      .finally(() => !cancelled && setPending(false));
    return () => {
      cancelled = true;
    };
  }, [pending, server.status, startGuest, toast]);

  function tryDemo() {
    if (user) navigate('/app/chat');
    else if (BOT_CHECK_ENABLED) openAuth('guest');
    else setPending(true);
  }

  if (pending && server.status !== 'ready') return <WakeUpScreen onCancel={() => setPending(false)} />;

  return (
    <div className="site">
      <SiteHeader />

      <main>
        <section className="hero">
          <div className="hero-copy">
            <ServerPill status={server.status} />
            <h1>{PROJECT.tagline}</h1>
            <p className="hero-lead">{PROJECT.summary}</p>
            <div className="hero-cta">
              <button type="button" className="btn btn-primary btn-lg" onClick={tryDemo} disabled={pending}>
                {pending ? <span className="spinner" /> : <PlayCircle size={18} />}
                {user ? 'Continue to your workspace' : 'Try the live demo'}
              </button>
              {!user && (
                <span className="muted small">No signup. Sample documents included.</span>
              )}
            </div>
            {!user && (
              <div className="hero-secondary">
                <button type="button" className="link-btn" onClick={() => openAuth('login')}>
                  Sign in
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" className="link-btn" onClick={() => openAuth('register')}>
                  Create an account
                </button>
              </div>
            )}
          </div>
          <HeroPreview />
        </section>

        <section className="metrics" aria-label="Project results">
          {METRICS.map((m) => (
            <div className="metric" key={m.label} title={m.detail}>
              <div className="metric-val">{m.value}</div>
              <div className="metric-lbl">{m.label}</div>
              <div className="metric-src">{m.detail}</div>
            </div>
          ))}
        </section>

        <section className="section">
          <h2 className="section-h">How a question is answered</h2>
          <ol className="pipeline">
            {PIPELINE.map((p, i) => (
              <li key={p.name} className="pipeline-step">
                <span className="pipeline-n">{i + 1}</span>
                <div>
                  <div className="pipeline-name">{p.name}</div>
                  <div className="pipeline-txt">{p.text}</div>
                </div>
                {i < PIPELINE.length - 1 && <ArrowRight className="pipeline-arrow" size={16} aria-hidden="true" />}
              </li>
            ))}
          </ol>
        </section>

        <section className="section features">
          {FEATURES.map((f, i) => {
            const Icon = FEATURE_ICONS[i];
            return (
              <div className="feature" key={f.title}>
                <div className="feature-ico">
                  <Icon size={18} />
                </div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            );
          })}
        </section>

        <section className="section">
          <h2 className="section-h">Built with</h2>
          <div className="stack">
            {STACK.map((s) => (
              <span className="stack-chip" key={s}>
                {s}
              </span>
            ))}
          </div>
          <div className="row-center" style={{ marginTop: '1.5rem' }}>
            <a className="btn btn-secondary" href={href('/about')}>
              <BookOpen size={15} /> Architecture and design decisions
            </a>
            <a className="btn btn-secondary" href={PROJECT.githubUrl} target="_blank" rel="noreferrer">
              <Code2 size={15} /> Source code
            </a>
          </div>
        </section>
      </main>

      <footer className="site-foot">
        Deployed on free tiers: Hugging Face Spaces · Neon Postgres · Cloudflare Pages
      </footer>
    </div>
  );
}
