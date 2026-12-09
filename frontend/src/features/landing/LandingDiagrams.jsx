import { useState } from 'react';
import { ArrowRight, Database, FileText, Globe, KeyRound, Lock, MessageSquare, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { href } from '../../app/routes';
import { METRICS, WORKFLOW_INPUTS } from '../../content/projectFacts';

const NODE_ICONS = {
  docs: FileText,
  sql: Database,
  hybrid: Search,
  web: Globe,
  history: MessageSquare,
};

const CURVE_PATHS = [
  'M 0 36 C 72 36, 86 155, 160 155',
  'M 0 96 C 68 96, 88 155, 160 155',
  'M 0 155 L 160 155',
  'M 0 214 C 68 214, 88 155, 160 155',
  'M 0 274 C 72 274, 86 155, 160 155',
];

export function HowItWorksDiagram() {
  const [selected, setSelected] = useState(2);
  const current = WORKFLOW_INPUTS[selected];

  return (
    <section className="lp-section lp-flow-sec">
      <div className="lp-flow-copy">
        <span className="lp-eyebrow">LangGraph orchestration</span>
        <h2>How it works</h2>
        <p className="lp-lead-sm">
          Upload documents, CSV tables, or SQLite files once. For every question, the Planner rewrites context, dispatches
          hybrid retrieval, read-only SQL, or optional web search, and verifies the grounded output before streaming.
        </p>
        <div className="lp-flow-detail" role="status">
          <div className="lp-flow-detail-head">
            <strong>{current.title}</strong>
            <span className="lp-pill-tag">{current.badge}</span>
          </div>
          <p>{current.detail}</p>
        </div>
      </div>

      <div className="lp-flow-diagram" aria-label="Multi-source LangGraph workflow">
        <div className="lp-flow-inputs">
          {WORKFLOW_INPUTS.map((node, i) => {
            const Icon = NODE_ICONS[node.id];
            const isActive = i === selected;
            return (
              <button
                key={node.id}
                type="button"
                className={`lp-flow-node ${isActive ? 'active' : ''}`}
                onMouseEnter={() => setSelected(i)}
                onFocus={() => setSelected(i)}
                onClick={() => setSelected(i)}
                aria-pressed={isActive}
              >
                <span className="lp-flow-ico">
                  <Icon size={15} />
                </span>
                <span className="lp-flow-txt">
                  <strong>{node.title}</strong>
                  <span>{node.sub}</span>
                </span>
              </button>
            );
          })}
        </div>

        <svg className="lp-flow-svg" viewBox="0 0 160 310" fill="none" aria-hidden="true">
          {CURVE_PATHS.map((d, i) => (
            <path
              key={d}
              d={d}
              className={`lp-flow-path ${i === selected ? 'active' : ''}`}
              strokeWidth={i === selected ? 2.2 : 1.3}
              strokeDasharray={i === selected ? 'none' : '4 4'}
            />
          ))}
        </svg>

        <div className="lp-flow-output">
          <div className="lp-flow-out-head">
            <span className="lp-flow-out-ico">
              <Sparkles size={14} />
            </span>
            <div>
              <strong>Synthesizer + Verifier</strong>
              <span>SSE cited answer</span>
            </div>
          </div>
          <div className="lp-flow-out-body">
            <div className="lp-flow-out-line">
              Every factual claim maps to a verified chunk <span className="cite-chip static">1</span> or SQL row{' '}
              <span className="cite-chip static">2</span>.
            </div>
            <div className="lp-flow-out-meta">
              <span>✓ Grounded</span>
              <span>✓ Citations checked</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function WaveHighlight() {
  const [idx, setIdx] = useState(0);
  const current = METRICS[idx];
  const shortLabels = ['Hit@1', 'CI tests', 'Load test', 'Free tier'];

  return (
    <section className="lp-wave-sec" aria-label="Measured system benchmarks">
      <svg className="lp-wave-bg" viewBox="0 0 1440 280" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M0 160 C 180 70, 310 250, 510 150 C 710 50, 860 240, 1080 135 C 1250 55, 1350 185, 1440 120"
          className="lp-wave-line a"
        />
        <path
          d="M0 190 C 210 245, 360 95, 560 175 C 760 255, 930 70, 1140 165 C 1290 230, 1380 110, 1440 155"
          className="lp-wave-line b"
        />
      </svg>

      <div className="lp-wave-inner">
        <div className="lp-wave-val mono">{current.value}</div>
        <h2 className="lp-wave-title">{current.label}</h2>
        <p className="lp-wave-detail">{current.detail}</p>

        <div className="lp-wave-tabs" role="tablist" aria-label="Verified benchmarks">
          {METRICS.map((m, i) => (
            <button
              key={m.label}
              type="button"
              role="tab"
              aria-selected={i === idx}
              className={`lp-wave-tab ${i === idx ? 'active' : ''}`}
              onClick={() => setIdx(i)}
            >
              <span className="mono">{m.value}</span> {shortLabels[i]}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function IsolationDiagram() {
  const badges = [
    { icon: Database, label: 'user_id row scoping in Postgres', pos: 'left' },
    { icon: Lock, label: 'Read-only SQLite sandbox (3s cap)', pos: 'bottom' },
    { icon: KeyRound, label: 'Tab-only BYO Gemini key support', pos: 'right' },
  ];

  return (
    <section className="lp-section">
      <div className="lp-privacy-card">
        <h2>Built for isolated, per-tenant workspaces</h2>
        <p className="lp-privacy-lead">
          Every guest or registered account stores documents, pgvector embeddings, and private SQLite datasets strictly
          under its own <code>user_id</code> — with rotating refresh tokens and optional tab-only Gemini API keys that are
          never saved on the server.
        </p>
        <a className="lp-inline-link" href={href('/about')}>
          Read architecture and security decisions <ArrowRight size={14} />
        </a>

        <div className="lp-rings-wrap" aria-label="Tenant isolation layers">
          <div className="lp-ring r3" />
          <div className="lp-ring r2" />
          <div className="lp-ring r1" />
          <div className="lp-ring-core">
            <ShieldCheck size={24} />
          </div>

          {badges.map((b) => {
            const Icon = b.icon;
            return (
              <div key={b.label} className={`lp-ring-badge ${b.pos}`} title={b.label}>
                <Icon size={14} />
                <span>{b.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
