import { Download, Database } from 'lucide-react';

export default function SqlTable({ sqlResult, compact = false }) {
  if (!sqlResult) return null;

  const columns = sqlResult.columns || [];
  const rows = sqlResult.rows || [];

  function handleExportCsv() {
    if (!columns.length) return;
    const escapeCsv = (val) => {
      const s = val === null || val === undefined ? '' : String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      columns.map(escapeCsv).join(','),
      ...rows.map((r) => r.map(escapeCsv).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'query_result.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="sql-result-card">
      <div className="sql-result-hdr">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.8rem' }}>
          <Database size={14} style={{ color: 'var(--cyan)' }} />
          SQL Result · {sqlResult.row_count ?? rows.length} row(s)
          {sqlResult.mode ? ` · ${sqlResult.mode}` : ''}
        </span>
        {columns.length > 0 && rows.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.26rem 0.65rem', fontSize: '0.73rem' }}
            onClick={handleExportCsv}
          >
            <Download size={13} /> Export CSV
          </button>
        )}
      </div>

      {sqlResult.sql && (
        <pre className="sql-code-preview">{sqlResult.sql}</pre>
      )}

      {sqlResult.error ? (
        <div className="banner banner-error" style={{ marginTop: '0.5rem' }}>
          <span>{sqlResult.error}</span>
        </div>
      ) : columns.length === 0 || rows.length === 0 ? (
        <div style={{ fontSize: '0.82rem', color: 'var(--text-4)', padding: '0.6rem 0' }}>
          Query executed cleanly and returned 0 rows.
        </div>
      ) : (
        <div className={`sql-table-scroll ${compact ? 'compact' : ''}`}>
          <table className="sql-table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>{cell === null || cell === undefined ? 'NULL' : String(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
