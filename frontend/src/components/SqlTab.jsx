import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Database,
  Play,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { deleteDataset, fetchSqlSchema, runSql } from '../api/client';
import SqlTable from './SqlTable';

const SAMPLE_NL_QUERIES = [
  'Show all uploaded documents and their chunk counts',
  'What is the average retrieval and generation latency?',
  'Summarize agent runs and average execution time per agent',
  'List uploaded datasets and row counts',
];

export default function SqlTab({ onDatasetDeleted }) {
  const [schema, setSchema] = useState([]);
  const [mode, setMode] = useState('nl'); // 'nl' | 'raw'
  const [question, setQuestion] = useState('');
  const [rawSql, setRawSql] = useState('SELECT source_name, file_type, chunk_count, uploaded_at FROM documents ORDER BY id DESC');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  async function loadSchema() {
    try {
      const data = await fetchSqlSchema();
      setSchema(data.schema || []);
    } catch {
      // ignore initial schema fetch failure
    }
  }

  useEffect(() => {
    loadSchema();
  }, []);

  async function handleRun(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload =
        mode === 'nl'
          ? { question: question.trim() }
          : { sql: rawSql.trim() };
      if ((mode === 'nl' && !payload.question) || (mode === 'raw' && !payload.sql)) {
        setError(mode === 'nl' ? 'Enter a natural-language question.' : 'Enter a SELECT SQL query.');
        setLoading(false);
        return;
      }
      const res = await runSql(payload);
      setResult(res);
      if (res.sql && mode === 'nl') {
        setRawSql(res.sql);
      }
    } catch (err) {
      setError(err.message || 'SQL execution failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePreviewTable(tableName) {
    setMode('raw');
    const previewSql = `SELECT * FROM "${tableName}" LIMIT 25`;
    setRawSql(previewSql);
    setError('');
    setLoading(true);
    try {
      const res = await runSql({ sql: previewSql });
      setResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDropDataset(tableName) {
    try {
      await deleteDataset(tableName);
      await loadSchema();
      onDatasetDeleted?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h2 className="section-title">SQL Explorer & Text-to-SQL</h2>
      <p className="section-desc">
        Query uploaded CSV/SQLite datasets and persisted app telemetry (`documents`, `messages`,
        `agent_runs`) using natural language or read-only `SELECT` SQL.
      </p>

      <div className="sql-layout">
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
            <span style={{ fontWeight: 700, fontSize: '0.92rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Database size={16} style={{ color: 'var(--cyan)' }} />
              SQLite Schema ({schema.length})
            </span>
          </div>

          <div className="file-list">
            {schema.map((tbl) => (
              <div className="schema-card" key={tbl.table_name}>
                <div className="schema-card-hdr">
                  <button
                    type="button"
                    className="schema-tbl-btn"
                    onClick={() => handlePreviewTable(tbl.table_name)}
                    title={`Preview ${tbl.table_name}`}
                  >
                    <Table2 size={14} />
                    <span>{tbl.table_name}</span>
                  </button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`badge ${tbl.kind === 'dataset' ? 'badge-sql' : 'badge-chunks'}`}>
                      {tbl.row_count} rows
                    </span>
                    {tbl.kind === 'dataset' && (
                      <button
                        type="button"
                        className="btn btn-icon-danger"
                        style={{ width: 24, height: 24 }}
                        title={`Delete dataset ${tbl.table_name}`}
                        onClick={() => handleDropDataset(tbl.table_name)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="schema-cols">
                  {tbl.columns.map((c) => (
                    <span className="col-chip" key={c.name}>
                      {c.name}: <em>{c.type}</em>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem', minWidth: 0 }}>
          <div className="card">
            <div className="pill-group" style={{ marginBottom: '0.9rem' }}>
              <button
                type="button"
                className={`filter-pill ${mode === 'nl' ? 'active' : ''}`}
                onClick={() => setMode('nl')}
              >
                <Sparkles size={13} /> Natural Language (Text-to-SQL)
              </button>
              <button
                type="button"
                className={`filter-pill ${mode === 'raw' ? 'active' : ''}`}
                onClick={() => setMode('raw')}
              >
                <Database size={13} /> Read-Only SQL Editor
              </button>
            </div>

            <form onSubmit={handleRun}>
              {mode === 'nl' ? (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: '0.75rem' }}>
                    {SAMPLE_NL_QUERIES.map((sq) => (
                      <button
                        type="button"
                        key={sq}
                        className="filter-pill"
                        onClick={() => setQuestion(sq)}
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Ask a question about your CSV datasets or query analytics…"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                  />
                </>
              ) : (
                <textarea
                  className="text-area"
                  style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.83rem' }}
                  placeholder="SELECT * FROM documents LIMIT 20"
                  value={rawSql}
                  onChange={(e) => setRawSql(e.target.value)}
                />
              )}

              {error && (
                <div className="banner banner-error">
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary"
                style={{ marginTop: '0.85rem' }}
                disabled={loading}
              >
                {loading ? <span className="spinner" /> : <Play size={14} />}
                {mode === 'nl' ? 'Generate & Run SQL' : 'Run Read-Only SQL'}
              </button>
            </form>
          </div>

          {result && (
            <div className="card">
              <SqlTable sqlResult={result} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
