import { useEffect, useState } from 'react';
import { ChevronRight, Code2, Loader2, Lock, MessageSquareText, Play, Table2 } from 'lucide-react';
import { fetchSqlSchema, runSql } from '../../api/client';
import SqlTable from '../../components/SqlTable';
import { useToast } from '../../state/ToastContext';
import { SegmentedTabs, Skeleton } from '../../ui/primitives';

const INPUT_MODES = [
  { id: 'nl', label: 'Plain English', icon: MessageSquareText },
  { id: 'sql', label: 'SQL editor', icon: Code2 },
];

export default function SqlPanel() {
  const toast = useToast();
  const [schema, setSchema] = useState(null);
  const [open, setOpen] = useState(null);
  const [mode, setMode] = useState('nl');
  const [question, setQuestion] = useState('');
  const [sql, setSql] = useState('SELECT * FROM documents LIMIT 20');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    fetchSqlSchema()
      .then((r) => {
        setSchema(r.schema);
        const firstDataset = r.schema.find((t) => t.kind === 'dataset');
        if (firstDataset) {
          setOpen(firstDataset.table_name);
          setSql(`SELECT * FROM "${firstDataset.table_name}" LIMIT 20`);
          setQuestion(`Show the top 5 rows of ${firstDataset.table_name}`);
        }
      })
      .catch((err) => toast.error(err, 'Could not load the schema.'));
  }, [toast]);

  async function run(e) {
    e?.preventDefault();
    setBusy(true);
    try {
      const r = await runSql(mode === 'sql' ? { sql } : { question });
      setResult(r);
      if (r.sql && mode === 'nl') setSql(r.sql);
    } catch (err) {
      toast.error(err, 'Query failed.');
    } finally {
      setBusy(false);
    }
  }

  const groups = schema
    ? [
        { label: 'Your datasets', items: schema.filter((t) => t.kind === 'dataset') },
        { label: 'App tables (yours only)', items: schema.filter((t) => t.kind !== 'dataset') },
      ]
    : [];

  return (
    <div className="sql-grid">
      <aside className="card schema">
        <div className="schema-head">
          <strong>Schema</strong>
          <span className="readonly" title="Queries run on a read-only copy of your own data, capped at 100 rows and 3 seconds">
            <Lock size={11} /> read-only
          </span>
        </div>
        {!schema ? (
          <Skeleton lines={5} />
        ) : (
          groups.map(
            (g) =>
              g.items.length > 0 && (
                <div key={g.label} className="schema-group">
                  <div className="schema-group-lbl">{g.label}</div>
                  {g.items.map((t) => (
                    <div key={t.table_name} className="schema-tbl">
                      <button type="button" className="schema-tbl-head" aria-expanded={open === t.table_name} onClick={() => setOpen(open === t.table_name ? null : t.table_name)}>
                        <ChevronRight size={13} className={open === t.table_name ? 'rot' : ''} />
                        <Table2 size={13} />
                        <span className="mono">{t.table_name}</span>
                        <span className="spacer" />
                        <span className="muted small mono">{t.row_count}</span>
                      </button>
                      {open === t.table_name && (
                        <div className="schema-cols">
                          {t.columns.map((c) => (
                            <div key={c.name} className="schema-col">
                              <span className="mono">{c.name}</span>
                              <span className="muted small">{c.type}</span>
                            </div>
                          ))}
                          <button
                            type="button"
                            className="link-btn small"
                            onClick={() => {
                              setMode('sql');
                              setSql(`SELECT * FROM "${t.table_name}" LIMIT 20`);
                            }}
                          >
                            Insert SELECT
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ),
          )
        )}
      </aside>

      <section className="sql-work">
        <form className="card sql-editor" onSubmit={run}>
          <div className="row">
            <SegmentedTabs tabs={INPUT_MODES} value={mode} onChange={setMode} label="Input mode" />
            <span className="spacer" />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !(mode === 'sql' ? sql.trim() : question.trim())}>
              {busy ? <Loader2 size={14} className="spin" /> : <Play size={14} />} Run
            </button>
          </div>
          {mode === 'nl' ? (
            <>
              <input className="text-input" value={question} maxLength={1000} placeholder="e.g. Which providers have more than one model?" onChange={(e) => setQuestion(e.target.value)} aria-label="Question about your data" />
              <p className="muted small hint">The SQL agent writes a read-only query from your schema and retries once if it fails. The generated SQL appears below.</p>
            </>
          ) : (
            <textarea
              className="code-input"
              spellCheck={false}
              value={sql}
              rows={6}
              maxLength={5000}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(e);
              }}
              aria-label="SQL query"
            />
          )}
        </form>
        {result && <SqlTable sqlResult={result} />}
      </section>
    </div>
  );
}
