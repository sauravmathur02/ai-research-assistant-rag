import { useState } from 'react';
import { Activity, ChevronLeft, ChevronRight, Database, FileText, Lock, Search, Sparkles } from 'lucide-react';
import { SHOWCASE_SLIDES } from '../../content/projectFacts';

function SearchPreview() {
  return (
    <div className="lp-mini">
      <div className="lp-mini-bar">
        <Search size={13} />
        <span className="mono">HNSW recall</span>
        <span className="lp-pill-tag">Hybrid</span>
      </div>
      <div className="lp-mini-hit">
        <div className="lp-mini-hit-head">
          <FileText size={13} />
          <strong>vector_databases.txt</strong>
          <span className="muted mono">Chunk 1</span>
        </div>
        <p>
          <mark>HNSW</mark> offers better <mark>recall</mark> and query speed at the cost of slower index builds and more memory.
        </p>
        <div className="lp-mini-bars">
          <span>Semantic</span>
          <div className="lp-track">
            <span style={{ width: '94%' }} />
          </div>
          <span className="mono">0.94</span>
          <span>Keyword</span>
          <div className="lp-track">
            <span className="kw" style={{ width: '88%' }} />
          </div>
          <span className="mono">0.88</span>
        </div>
      </div>
    </div>
  );
}

function SqlPreview() {
  const rows = [
    ['gemini-2.5-flash-lite', 'Google', '1000k', '$0.10'],
    ['gemini-2.5-flash', 'Google', '1000k', '$0.30'],
    ['llama-3.1-70b-instruct', 'Meta', '128k', '$0.35'],
  ];
  return (
    <div className="lp-mini">
      <div className="lp-mini-bar">
        <Database size={13} />
        <span className="mono">ds_model_benchmarks</span>
        <span className="lp-ro-tag">
          <Lock size={10} /> read-only · 3s cap
        </span>
      </div>
      <div className="lp-mini-sql mono">
        SELECT model, provider, context_window_k, input_price_per_mtok FROM ds_model_benchmarks ORDER BY input_price_per_mtok LIMIT 3;
      </div>
      <table className="lp-mini-tbl">
        <thead>
          <tr>
            <th>model</th>
            <th>provider</th>
            <th>ctx</th>
            <th>in/M</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              <td className="mono">{r[0]}</td>
              <td>{r[1]}</td>
              <td className="mono">{r[2]}</td>
              <td className="mono">{r[3]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CitationsPreview() {
  return (
    <div className="lp-mini">
      <div className="lp-mini-bar">
        <Sparkles size={13} />
        <span>Multi-Agent Synthesis</span>
        <span className="lp-pill-tag">SSE Stream</span>
      </div>
      <div className="lp-mini-chips">
        <span className="step-chip done">✓ Planner 14ms</span>
        <span className="step-chip done">✓ Retriever 61ms</span>
        <span className="step-chip done">✓ Verifier 1ms</span>
      </div>
      <div className="lp-mini-prose">
        <p>
          <strong>pgvector</strong> keeps embeddings inside Postgres with ACID transactions and <code>user_id</code> filtering{' '}
          <span className="cite-chip static">1</span>.
        </p>
        <p>
          Hybrid retrieval adds full-text <code>tsvector</code> overlap so exact identifiers are never missed{' '}
          <span className="cite-chip static">2</span>.
        </p>
      </div>
    </div>
  );
}

function TracesPreview() {
  const agents = [
    { name: 'Planner', ms: 14, pct: 12 },
    { name: 'RAG Retriever', ms: 61, pct: 34 },
    { name: 'Synthesizer', ms: 420, pct: 86 },
    { name: 'Verifier', ms: 1, pct: 6 },
  ];
  return (
    <div className="lp-mini">
      <div className="lp-mini-bar">
        <Activity size={13} />
        <span>Workspace Insights</span>
        <span className="lp-pill-tag">1.00 Hit@1</span>
      </div>
      <div className="lp-mini-kpis">
        <div>
          <span className="mono">1.00</span>
          <small>Hit@1</small>
        </div>
        <div>
          <span className="mono">61 ms</span>
          <small>p50 retrieval</small>
        </div>
        <div>
          <span className="mono">0 err</span>
          <small>50 users</small>
        </div>
      </div>
      <div className="lp-mini-traces">
        {agents.map((a) => (
          <div className="lp-trace-row" key={a.name}>
            <span>{a.name}</span>
            <div className="lp-track">
              <span style={{ width: `${a.pct}%` }} />
            </div>
            <span className="mono">{a.ms} ms</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const SLIDE_BODY = {
  search: SearchPreview,
  sql: SqlPreview,
  citations: CitationsPreview,
  traces: TracesPreview,
};

export default function FeatureCarousel() {
  const [active, setActive] = useState(1);
  const total = SHOWCASE_SLIDES.length;
  const prevIdx = (active - 1 + total) % total;
  const nextIdx = (active + 1) % total;
  const visible = [
    { idx: prevIdx, role: 'side' },
    { idx: active, role: 'center' },
    { idx: nextIdx, role: 'side' },
  ];

  const current = SHOWCASE_SLIDES[active];

  return (
    <section className="lp-section lp-carousel-sec" aria-label="Product capabilities">
      <div className="lp-carousel-viewport">
        {visible.map(({ idx, role }) => {
          const slide = SHOWCASE_SLIDES[idx];
          const Preview = SLIDE_BODY[slide.id];
          return (
            <div
              key={`${slide.id}-${role}`}
              className={`lp-carousel-card ${role}`}
              onClick={role === 'side' ? () => setActive(idx) : undefined}
              role={role === 'side' ? 'button' : undefined}
              tabIndex={role === 'side' ? 0 : undefined}
              aria-label={role === 'side' ? `Show ${slide.title}` : undefined}
              onKeyDown={
                role === 'side'
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActive(idx);
                      }
                    }
                  : undefined
              }
            >
              <Preview />
            </div>
          );
        })}
      </div>

      <div className="lp-carousel-meta">
        <div className="lp-carousel-caption">
          <h3>{current.title}</h3>
          <p>{current.description}</p>
        </div>

        <div className="lp-carousel-controls">
          <button
            type="button"
            className="lp-circle-btn"
            aria-label="Previous feature"
            onClick={() => setActive(prevIdx)}
          >
            <ChevronLeft size={16} />
          </button>
          <div className="lp-dots" role="tablist" aria-label="Feature slides">
            {SHOWCASE_SLIDES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={i === active}
                aria-label={s.title}
                className={`lp-dot ${i === active ? 'active' : ''}`}
                onClick={() => setActive(i)}
              />
            ))}
          </div>
          <button
            type="button"
            className="lp-circle-btn"
            aria-label="Next feature"
            onClick={() => setActive(nextIdx)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
