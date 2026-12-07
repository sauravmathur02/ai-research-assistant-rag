import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  FlaskConical,
  MessageSquarePlus,
  Moon,
  Search,
  Sparkles,
  Sun,
  Table2,
  Trash2,
  X,
} from 'lucide-react';

export default function Sidebar({
  health,
  documents,
  datasets,
  chunksCount,
  sessions,
  activeSessionId,
  processing,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onClearDatabase,
  theme,
  onToggleTheme,
  mobileOpen,
  onCloseMobile,
}) {
  const [width, setWidth] = useState(() => {
    const saved = parseInt(localStorage.getItem('rag_sidebar_width') || '288', 10);
    return Number.isFinite(saved) && saved >= 240 && saved <= 440 ? saved : 288;
  });
  const [dragging, setDragging] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const dragStateRef = useRef({ startX: 0, startWidth: 288 });

  useEffect(() => {
    if (!dragging) return;
    function handleMove(e) {
      const next = Math.min(
        440,
        Math.max(240, dragStateRef.current.startWidth + (e.clientX - dragStateRef.current.startX))
      );
      setWidth(next);
      localStorage.setItem('rag_sidebar_width', String(next));
    }
    function handleUp() {
      setDragging(false);
      document.body.classList.remove('dragging-sidebar');
    }
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragging]);

  function startResize(e) {
    dragStateRef.current = { startX: e.clientX, startWidth: width };
    setDragging(true);
    document.body.classList.add('dragging-sidebar');
    e.preventDefault();
  }

  const dbConnected = chunksCount > 0 || (datasets?.length || 0) > 0;
  const llmConfigured = Boolean(health?.llm_configured);
  const llmModel = health?.llm_model || 'gemini-2.5-flash-lite';

  return (
    <>
      <div
        className={`sidebar-backdrop ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
      />
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`} style={{ width: `${width}px` }}>
        <div className="sidebar-inner">
          <div className="sb-brand">
            <div className="sb-logo">
              <FlaskConical size={20} />
            </div>
            <div>
              <div className="sb-name">AI Research</div>
              <div className="sb-sub">LangGraph RAG & SQL</div>
            </div>
          </div>

          <div className="sec-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Research Sessions</span>
            <button
              type="button"
              className="sb-mini-btn"
              onClick={onCreateSession}
              disabled={processing}
              title="Start new session"
            >
              <MessageSquarePlus size={13} /> New
            </button>
          </div>
          <div className="doc-pill-list">
            {sessions.length === 0 ? (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-4)', padding: '2px 0' }}>
                No saved sessions yet
              </div>
            ) : (
              sessions.slice(0, 8).map((sess) => {
                const isActive = sess.id === activeSessionId;
                return (
                  <div
                    key={sess.id}
                    className={`session-pill ${isActive ? 'active' : ''}`}
                  >
                    <button
                      type="button"
                      className="session-select-btn"
                      onClick={() => onSelectSession(sess.id)}
                      title={sess.title}
                    >
                      <span>{sess.title}</span>
                      <small>{sess.message_count ?? 0}</small>
                    </button>
                    <button
                      type="button"
                      className="session-del-btn"
                      aria-label={`Delete session ${sess.title}`}
                      onClick={() => onDeleteSession(sess.id)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="sec-label">System Status</div>
          <div>
            <div className="stat-row">
              <span className="stat-lbl">
                <Database size={13} /> Chroma + SQLite
              </span>
              <span className="stat-val">
                <span className={`dot ${dbConnected ? 'dot-on' : 'dot-off'}`} />
                {dbConnected ? 'Connected' : 'Ready'}
              </span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">
                <Sparkles size={13} /> LLM
              </span>
              <span className="stat-val">
                <span className={`dot ${llmConfigured ? 'dot-on' : 'dot-warn'}`} />
                {llmModel}
              </span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">
                <Cpu size={13} /> Embeddings
              </span>
              <span className="stat-val">{health?.embedding_model || 'MiniLM-L6-v2'}</span>
            </div>
            <div className="stat-row">
              <span className="stat-lbl">
                <Search size={13} /> Engine
              </span>
              <span className="stat-val">LangGraph + SQL</span>
            </div>
          </div>

          <div className="sec-label">Knowledge Base</div>
          <div className="sb-metrics">
            <div className="sb-metric-card">
              <div className="sb-metric-lbl">Docs</div>
              <div className="sb-metric-val">{documents.length}</div>
            </div>
            <div className="sb-metric-card">
              <div className="sb-metric-lbl">Chunks</div>
              <div className="sb-metric-val">{chunksCount}</div>
            </div>
          </div>
          <div className="stat-row" style={{ marginTop: 6 }}>
            <span className="stat-lbl">
              <Table2 size={13} /> SQL Datasets
            </span>
            <span className="stat-val">{datasets?.length || 0}</span>
          </div>

          {documents.length > 0 && (
            <>
              <div className="sec-label">Indexed Documents</div>
              <div className="doc-pill-list">
                {documents.map((doc) => (
                  <div className="doc-pill" key={doc.name} title={doc.name}>
                    <div className="doc-pill-name">
                      <FileText size={13} style={{ flexShrink: 0 }} />
                      <span>{doc.name}</span>
                    </div>
                    <span className="doc-pill-count">{doc.chunks}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="sec-label">System Health</div>
          <div>
            <div className="stat-row">
              <span className="stat-lbl" style={{ color: 'var(--green)' }}>
                <CheckCircle2 size={13} /> LangGraph + SQLite
              </span>
              <span className="stat-val" style={{ color: 'var(--green)' }}>
                Active
              </span>
            </div>
            <div className="stat-row">
              <span
                className="stat-lbl"
                style={{ color: llmConfigured ? 'var(--green)' : 'var(--amber)' }}
              >
                {llmConfigured ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                {llmModel}
              </span>
              <span
                className="stat-val"
                style={{ color: llmConfigured ? 'var(--green)' : 'var(--amber)' }}
              >
                {llmConfigured ? 'Configured' : 'Offline Fallback'}
              </span>
            </div>
          </div>

          <div className="sb-footer">
            <button type="button" className="btn btn-secondary btn-full" onClick={onToggleTheme}>
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              Switch to {theme === 'dark' ? 'Light' : 'Dark'} Mode
            </button>

            {!confirmClear ? (
              <button
                type="button"
                className="btn btn-danger-outline btn-full"
                disabled={processing || (!dbConnected && sessions.length === 0)}
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 size={15} /> Clear Database
              </button>
            ) : (
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  style={{ flex: 1 }}
                  disabled={processing}
                  onClick={async () => {
                    await onClearDatabase();
                    setConfirmClear(false);
                  }}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => setConfirmClear(false)}
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="sb-version">AI Research Assistant · LangGraph + SQL · v3.0</div>
          </div>
        </div>

        <div
          className={`sidebar-resizer ${dragging ? 'active' : ''}`}
          onMouseDown={startResize}
          title="Drag to resize sidebar"
        />
      </aside>
    </>
  );
}
