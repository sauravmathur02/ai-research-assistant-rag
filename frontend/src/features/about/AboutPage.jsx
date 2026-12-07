import { ArrowDown, ArrowRight, Code2, PlayCircle } from 'lucide-react';
import { API_ROOT } from '../../api/client';
import { href } from '../../app/routes';
import { DECISIONS, EVAL_ROWS, LOAD_TEST, PROJECT, STACK } from '../../content/projectFacts';
import { SiteHeader } from '../landing/LandingPage';

function Box({ title, items, tone }) {
  return (
    <div className={`arch-box ${tone || ''}`}>
      <div className="arch-ttl">{title}</div>
      {items && (
        <ul>
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ArchitectureDiagram() {
  return (
    <div className="arch" role="img" aria-label="Architecture: browser to Cloudflare Pages and a FastAPI service on Hugging Face, backed by Neon Postgres and the Gemini API">
      <div className="arch-col">
        <Box title="Browser" items={['React 19 + Vite', 'JWT in headers', 'SSE stream reader']} />
        <Box title="Cloudflare Pages" items={['Static UI', 'Turnstile bot check']} tone="soft" />
      </div>
      <ArrowRight className="arch-arrow" size={20} />
      <div className="arch-col wide">
        <div className="arch-group">
          <div className="arch-group-ttl">FastAPI on Hugging Face Spaces (Docker)</div>
          <div className="arch-grid">
            <Box title="LangGraph agents" items={['Planner', 'Retriever · SQL · Web', 'Synthesizer · Verifier']} tone="accent" />
            <Box title="Retrieval" items={['MiniLM embeddings', 'Hybrid scoring', 'Cross-encoder rerank']} />
            <Box title="SQL sandbox" items={['Per-user SQLite', 'Read-only, 3 s budget']} />
            <Box title="LLM gateway" items={['Prompt cache', 'Quota + retries', 'Langfuse traces']} />
          </div>
          <div className="arch-note">Auth (rotating refresh tokens) · rate limits · Prometheus /metrics · Sentry</div>
        </div>
      </div>
      <ArrowRight className="arch-arrow" size={20} />
      <div className="arch-col">
        <Box title="Neon Postgres" items={['pgvector + tsvector', 'Users, chats, traces', 'Quota counters, LLM cache']} tone="soft" />
        <ArrowDown className="arch-arrow-down" size={18} />
        <Box title="Gemini API" items={['gemini-2.5-flash-lite', 'or your own key']} />
      </div>
    </div>
  );
}

export default function AboutPage() {
  const repo = PROJECT.githubUrl;
  return (
    <div className="site">
      <SiteHeader />
      <main className="about">
        <section className="section">
          <h1 className="about-h1">How it's built</h1>
          <p className="hero-lead">
            A multi-tenant API: every guest or account gets an isolated workspace. A question goes through a LangGraph
            agent graph, and progress streams to the browser as Server-Sent Events.
          </p>
          <ArchitectureDiagram />
        </section>

        <section className="section">
          <h2 className="section-h">Design decisions</h2>
          <div className="decisions">
            {DECISIONS.map((d) => (
              <div className="decision" key={d.title}>
                <h3>{d.title}</h3>
                <p>{d.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section two-up">
          <div>
            <h2 className="section-h">Retrieval evaluation</h2>
            <p className="muted small">24 labelled questions over the sample corpus. The hybrid configuration is a CI quality gate.</p>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Configuration</th>
                  <th>Hit@1</th>
                  <th>Hit@5</th>
                  <th>MRR</th>
                  <th>p50</th>
                </tr>
              </thead>
              <tbody>
                {EVAL_ROWS.map((r) => (
                  <tr key={r.config}>
                    <td>{r.config}</td>
                    <td className="mono">{r.hit1}</td>
                    <td className="mono">{r.hit5}</td>
                    <td className="mono">{r.mrr}</td>
                    <td className="mono">{r.p50}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">The corpus is small, so these numbers show the pipeline works. They are not a benchmark.</p>
          </div>
          <div>
            <h2 className="section-h">Load test</h2>
            <p>{LOAD_TEST.summary}</p>
            <p className="muted small">{LOAD_TEST.caveat}</p>
          </div>
        </section>

        <section className="section">
          <h2 className="section-h">Stack</h2>
          <div className="stack">
            {STACK.map((s) => (
              <span className="stack-chip" key={s}>
                {s}
              </span>
            ))}
          </div>
          <div className="row-center" style={{ marginTop: '1.5rem' }}>
            <a className="btn btn-primary" href={href('/')}>
              <PlayCircle size={15} /> Try the demo
            </a>
            <a className="btn btn-secondary" href={repo} target="_blank" rel="noreferrer">
              <Code2 size={15} /> Source code
            </a>
            <a className="btn btn-secondary" href={`${API_ROOT}/api/docs`} target="_blank" rel="noreferrer">
              API docs
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
