import { useEffect, useState } from 'react';

// A scripted, offline replay of one real interaction. It needs no API, so the landing page shows
// the product instantly even while the server is asleep.
const STEPS = [
  { agent: 'Planner', ms: '14 ms', at: 2 },
  { agent: 'RAG Retriever', ms: '61 ms', at: 3 },
  { agent: 'Synthesizer', ms: '1.1 s', at: 9 },
  { agent: 'Verifier', ms: '1 ms', at: 10 },
];
const ROWS = [
  ['Storage', 'Inside Postgres', 'Local files'],
  ['Transactions', 'Yes', 'No'],
  ['Tenant isolation', 'WHERE user_id', 'Per collection'],
];
const FRAMES = 16;

export default function HeroPreview() {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [frame, setFrame] = useState(reduced ? FRAMES - 1 : 0);

  useEffect(() => {
    if (reduced) return undefined;
    const t = setInterval(() => setFrame((f) => (f + 1) % FRAMES), 650);
    return () => clearInterval(t);
  }, [reduced]);

  const visibleRows = Math.max(0, Math.min(ROWS.length, frame - 4));
  const writing = frame >= 4 && frame < 9;

  return (
    <div className="preview" aria-label="Example of a question being answered">
      <div className="preview-bar">
        <span className="dot-r" />
        <span className="dot-y" />
        <span className="dot-g" />
        <span className="preview-title">Research chat</span>
      </div>
      <div className="preview-body">
        <div className="pv-user">Compare pgvector and ChromaDB for a multi-tenant app</div>
        <div className="pv-steps">
          {STEPS.map((s) =>
            frame >= s.at ? (
              <span key={s.agent} className="step-chip done">
                ✓ {s.agent} <span className="mono">{s.ms}</span>
              </span>
            ) : null,
          )}
          {frame >= 1 && frame < 10 && (
            <span className="step-chip running">{frame < 3 ? 'Planning…' : writing ? 'Writing answer…' : 'Retrieving…'}</span>
          )}
        </div>
        {visibleRows > 0 && (
          <div className="pv-answer">
            <table>
              <thead>
                <tr>
                  <th>Aspect</th>
                  <th>pgvector</th>
                  <th>ChromaDB</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.slice(0, visibleRows).map((r) => (
                  <tr key={r[0]}>
                    {r.map((c) => (
                      <td key={c}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {frame >= 8 && (
              <p>
                pgvector keeps vectors next to your data <span className="cite-chip static">1</span>; ChromaDB is simpler
                for prototypes <span className="cite-chip static">2</span>.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
