import {
  BarChart3,
  Clock,
  Cpu,
  Database,
  FileCheck2,
  Files,
  GitBranch,
  Layers,
  Scale,
  Zap,
} from 'lucide-react';

export default function AnalyticsTab({
  lastMetrics,
  historyAnalytics,
  chatHistory,
  documents,
  datasets,
  chunksCount,
  health,
}) {
  const hasHistory = (historyAnalytics?.total_queries || 0) > 0;

  if (!lastMetrics && !hasHistory) {
    return (
      <div className="card empty-state">
        <div className="empty-icon">
          <BarChart3 size={24} />
        </div>
        <div className="empty-title">No queries recorded yet</div>
        <div className="empty-desc">
          Ask a question in <strong>Research Assistant</strong> or{' '}
          <strong>Cross-Document Analysis</strong> — live metrics and persisted SQLite telemetry
          will populate automatically.
        </div>
      </div>
    );
  }

  const stats = lastMetrics?.stats || {};
  const chunksPerDoc = stats.chunks_per_doc || {};
  const totalSrc = lastMetrics?.sourcesCount || 0;
  const contribDocs = stats.contributing_docs || [];

  const kpis = lastMetrics
    ? [
        {
          icon: Zap,
          label: 'Retrieval Time',
          value: lastMetrics.retrievalTime.toFixed(3),
          unit: 'seconds',
        },
        {
          icon: Cpu,
          label: 'Generation Time',
          value: lastMetrics.generationTime.toFixed(3),
          unit: 'seconds',
        },
        {
          icon: Clock,
          label: 'End-to-End Latency',
          value: lastMetrics.totalResponseTime.toFixed(3),
          unit: 'seconds',
        },
        {
          icon: Layers,
          label: 'Retrieved Chunks',
          value: String(totalSrc),
          unit: 'passages',
        },
        {
          icon: Files,
          label: 'Documents Referenced',
          value: String(stats.docs_involved_count || 0),
          unit: 'files',
        },
      ]
    : [
        {
          icon: Database,
          label: 'Persisted Queries',
          value: String(historyAnalytics.total_queries),
          unit: 'SQLite rows',
        },
        {
          icon: Zap,
          label: 'Avg Retrieval',
          value: historyAnalytics.avg_retrieval_time.toFixed(3),
          unit: 'seconds',
        },
        {
          icon: Cpu,
          label: 'Avg Generation',
          value: historyAnalytics.avg_generation_time.toFixed(3),
          unit: 'seconds',
        },
        {
          icon: Clock,
          label: 'Avg End-to-End',
          value: historyAnalytics.avg_total_latency.toFixed(3),
          unit: 'seconds',
        },
        {
          icon: Files,
          label: 'SQL Datasets',
          value: String(datasets?.length || 0),
          unit: 'tables',
        },
      ];

  return (
    <div>
      <h2 className="section-title">RAG & Multi-Agent Analytics</h2>
      <p className="section-desc">
        Monitor latest query latency, LangGraph agent execution counts, and persisted SQLite
        telemetry across sessions.
      </p>

      <div className="kpi-grid">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div className="kpi-card" key={item.label}>
              <div className="kpi-icon">
                <Icon size={20} />
              </div>
              <div className="kpi-label">{item.label}</div>
              <div className="kpi-val">{item.value}</div>
              <div className="kpi-unit">{item.unit}</div>
            </div>
          );
        })}
      </div>

      <div className="two-col">
        <div className="card">
          <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem' }}>Latest Query Breakdown</h3>

          {stats.comparison_mode && (
            <div className="banner banner-warn" style={{ marginTop: 0, marginBottom: '0.9rem' }}>
              <Scale size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>Comparison analysis was active for this query.</span>
            </div>
          )}

          {lastMetrics?.standaloneQuery && (
            <div style={{ marginBottom: '1rem' }}>
              <div
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--text-3)',
                  marginBottom: '0.35rem',
                }}
              >
                Resolved Standalone Query
              </div>
              <div className="banner banner-info" style={{ marginTop: 0 }}>
                <span>{lastMetrics.standaloneQuery}</span>
              </div>
            </div>
          )}

          <div
            style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              color: 'var(--text-3)',
              marginBottom: '0.5rem',
            }}
          >
            Retrieved Chunks Per Document
          </div>

          {Object.keys(chunksPerDoc).length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {Object.entries(chunksPerDoc).map(([doc, cnt]) => {
                const pct = totalSrc ? Math.round((cnt / totalSrc) * 100) : 0;
                return (
                  <div key={doc}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.8rem',
                      }}
                    >
                      <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{doc}</span>
                      <span style={{ color: 'var(--text-3)' }}>
                        {cnt} chunk(s) ({pct}%)
                      </span>
                    </div>
                    <div className="dist-bar-wrap">
                      <div className="dist-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-4)' }}>
              No document chunk breakdown for this query.
            </p>
          )}

          <h3 style={{ margin: '1.25rem 0 0.65rem', fontSize: '1rem' }}>Sources Cited</h3>
          {contribDocs.length > 0 ? (
            <div className="doc-pill-list">
              {contribDocs.map((doc) => (
                <div className="doc-pill" key={doc}>
                  <div className="doc-pill-name">
                    <FileCheck2 size={14} style={{ flexShrink: 0 }} />
                    <span>{doc}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-4)' }}>
              No document citations in the latest response.
            </p>
          )}
        </div>

        <div className="card">
          <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 7 }}>
            <GitBranch size={16} style={{ color: 'var(--accent)' }} />
            Persisted SQLite Telemetry
          </h3>
          <div>
            <div className="stat-row">
              <span className="stat-lbl">Total Queries Logged</span>
              <span className="stat-val">{historyAnalytics?.total_queries ?? chatHistory.length}</span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">Saved Sessions</span>
              <span className="stat-val">{historyAnalytics?.total_sessions ?? 0}</span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">Documents / Chunks</span>
              <span className="stat-val">
                {documents.length} / {chunksCount}
              </span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">SQL Dataset Tables</span>
              <span className="stat-val">{datasets?.length || 0}</span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">Avg End-to-End Latency</span>
              <span className="stat-val">{(historyAnalytics?.avg_total_latency ?? 0).toFixed(3)}s</span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">LLM Model</span>
              <span className="stat-val">{health?.llm_model || 'gemini-2.5-flash-lite'}</span>
            </div>
          </div>

          {historyAnalytics?.agent_breakdown?.length > 0 && (
            <>
              <h3 style={{ margin: '1.25rem 0 0.65rem', fontSize: '1rem' }}>
                LangGraph Agent Runs
              </h3>
              <div>
                {historyAnalytics.agent_breakdown.map((ag) => (
                  <div className="stat-row" key={ag.agent}>
                    <span className="stat-lbl">{ag.agent}</span>
                    <span className="stat-val">
                      {ag.runs} runs · {ag.avg_latency_ms} ms avg
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
