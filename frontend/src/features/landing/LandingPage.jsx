import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, Code2, Database, FileText, Moon, PlayCircle, Sun } from 'lucide-react';
import { API_ROOT } from '../../api/client';
import { href, navigate } from '../../app/routes';
import { PROJECT, SAMPLE_WORKSPACES, STACK } from '../../content/projectFacts';
import { useServerStatus } from '../../hooks/useServerStatus';
import { useTheme } from '../../hooks/useTheme';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { Logo } from '../../ui/primitives';
import { BOT_CHECK_ENABLED } from '../auth/AuthDialog';
import FaqAccordion from './FaqAccordion';
import FeatureCarousel from './FeatureCarousel';
import HeroPreview from './HeroPreview';
import { HowItWorksDiagram, IsolationDiagram, WaveHighlight } from './LandingDiagrams';
import WakeUpScreen from './WakeUpScreen';
import './landing.css';

const FLOAT_CHIPS = [
  { pos: 'tl', title: 'rag_overview.txt', sub: 'Chunking & hybrid retrieval', isCsv: false },
  { pos: 'bl', title: 'vector_databases.txt', sub: 'pgvector · HNSW · ChromaDB', isCsv: false },
  { pos: 'tr', title: 'llm_agents.txt', sub: 'LangGraph state machine', isCsv: false },
  { pos: 'br', title: 'model_benchmarks.csv', sub: 'SQL sandbox dataset', isCsv: true },
];

function ServerPill({ status }) {
  const label = {
    ready: 'Demo server online',
    waking: 'Demo server waking up',
    checking: 'Checking demo server',
    down: 'Demo server offline',
  };
  return (
    <span className={`server-pill ${status}`}>
      <span className="server-dot" />
      {label[status] || 'Checking demo server'}
    </span>
  );
}

export function SiteHeader({ onTryDemo, user }) {
  const [theme, toggleTheme] = useTheme();
  return (
    <header className="site-head lp-header">
      <a className="brand" href={href('/')}>
        <Logo size={20} />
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
        {onTryDemo && (
          <button type="button" className="lp-nav-cta" onClick={onTryDemo}>
            {user ? 'Open workspace' : 'Launch demo'}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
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
    <div className="lp-page">
      <div className="lp-shell">
        <SiteHeader onTryDemo={tryDemo} user={user} />

        <main>
          {/* 1. Centered rounded showcase hero */}
          <section className="lp-hero-card">
            <ServerPill status={server.status} />
            <h1>
              Ask questions across your <span className="lp-grad">documents and data.</span>
            </h1>
            <p className="lp-hero-lead">{PROJECT.summary}</p>

            <div className="lp-hero-actions">
              <button type="button" className="lp-pill-cta" onClick={tryDemo} disabled={pending}>
                {pending ? <span className="spinner" /> : <PlayCircle size={18} />}
                {user ? 'Continue to your workspace' : 'Launch Demo Workspace'}
              </button>
              <div className="lp-hero-links">
                {!user ? (
                  <>
                    <button type="button" className="link-btn" onClick={() => openAuth('login')}>
                      Sign in
                    </button>
                    <span aria-hidden="true">·</span>
                    <button type="button" className="link-btn" onClick={() => openAuth('register')}>
                      Create an account
                    </button>
                    <span aria-hidden="true">·</span>
                    <span>No signup required</span>
                  </>
                ) : (
                  <span>Signed in · 4 sample files ready</span>
                )}
              </div>
            </div>

            <div className="lp-hero-stage">
              {FLOAT_CHIPS.map((c) => (
                <div className={`lp-float-chip ${c.pos}`} key={c.title} aria-hidden="true">
                  <span className={`lp-sample-ico ${c.isCsv ? 'csv' : ''}`}>
                    {c.isCsv ? <Database size={15} /> : <FileText size={15} />}
                  </span>
                  <div>
                    <strong>{c.title}</strong>
                    <span>{c.sub}</span>
                  </div>
                </div>
              ))}
              <div className="lp-stage-center">
                <HeroPreview />
              </div>
            </div>
          </section>

          {/* 2. Multi-source LangGraph workflow diagram */}
          <HowItWorksDiagram />

          {/* 3. Interactive feature showcase carousel */}
          <FeatureCarousel />

          {/* 4. Included demo workspace cards */}
          <section className="lp-section lp-samples-sec" aria-label="Included sample workspace">
            <div className="lp-samples-copy">
              <span className="lp-eyebrow">Ready out of the box</span>
              <h2>Explore the built-in research workspace</h2>
              <p className="lp-lead-sm">
                Every guest workspace starts pre-indexed with three technical reference documents and a benchmark CSV dataset
                so you can test hybrid search, cited synthesis, and Text-to-SQL immediately.
              </p>
              <div className="lp-samples-stack">
                {STACK.map((s) => (
                  <span className="stack-chip" key={s}>
                    {s}
                  </span>
                ))}
              </div>
              <div className="row" style={{ marginTop: '20px' }}>
                <a className="btn btn-secondary" href={href('/about')}>
                  <BookOpen size={15} /> Architecture & benchmarks
                </a>
                <a className="btn btn-secondary" href={PROJECT.githubUrl} target="_blank" rel="noreferrer">
                  <Code2 size={15} /> Source code
                </a>
              </div>
            </div>

            <div className="lp-samples-grid">
              {SAMPLE_WORKSPACES.map((item) => {
                const isCsv = item.tag === 'csv';
                return (
                  <button
                    key={item.file}
                    type="button"
                    className="lp-sample-card"
                    onClick={tryDemo}
                    aria-label={`Open demo workspace with ${item.file}`}
                  >
                    <div className="lp-sample-top">
                      <span className={`lp-sample-ico ${isCsv ? 'csv' : ''}`}>
                        {isCsv ? <Database size={18} /> : <FileText size={18} />}
                      </span>
                      <ArrowUpRight className="lp-sample-arrow" size={16} />
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.summary}</p>
                    <div className="lp-sample-meta">
                      <span className="mono">{item.file}</span>
                      <span>{item.kind}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. Ambient wave verified benchmark banner */}
          <WaveHighlight />

          {/* 6. Workspace isolation & security diagram */}
          <IsolationDiagram />

          {/* 7. FAQ accordion */}
          <FaqAccordion />
        </main>
      </div>

      <footer className="lp-footer-wrap">
        <div className="lp-footer">
          <span>
            <strong>{PROJECT.name}</strong> · FastAPI, LangGraph, pgvector, React 19
          </span>
          <div className="lp-footer-links">
            <a href={href('/about')}>How it works</a>
            <a href={`${API_ROOT}/api/docs`} target="_blank" rel="noreferrer">
              API docs
            </a>
            <a href={PROJECT.githubUrl} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
