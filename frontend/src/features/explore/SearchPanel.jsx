import { useState } from 'react';
import { ExternalLink, FileText, Globe, Loader2, Search } from 'lucide-react';
import { searchDocuments } from '../../api/client';
import { getSimilarityClass } from '../../components/fileMeta';
import { useToast } from '../../state/ToastContext';
import Highlight from '../../ui/Highlight';
import { EmptyState, SegmentedTabs, Toggle, formatMs } from '../../ui/primitives';

const MODES = [
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'semantic', label: 'Semantic' },
  { id: 'keyword', label: 'Keyword' },
];
const MODE_HINT = {
  hybrid: 'Meaning plus exact words: 60% embedding similarity, 40% keyword overlap. This is what the chat uses.',
  semantic: 'Meaning only: cosine similarity between the query embedding and each chunk (pgvector).',
  keyword: 'Exact words only: Postgres full-text search with English stemming.',
};

function ScoreBar({ semantic, keyword }) {
  return (
    <div className="score" title={`Semantic ${semantic}% · keyword ${keyword}%`}>
      <span className="score-lbl">semantic</span>
      <span className="score-track">
        <span className="sem" style={{ width: `${semantic}%` }} />
      </span>
      <span className="mono score-val">{semantic}%</span>
      <span className="score-lbl">keyword</span>
      <span className="score-track">
        <span className="kw" style={{ width: `${keyword}%` }} />
      </span>
      <span className="mono score-val">{keyword}%</span>
    </div>
  );
}

export default function SearchPanel({ documents }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('hybrid');
  const [filter, setFilter] = useState([]);
  const [minSim, setMinSim] = useState(0);
  const [web, setWeb] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);

  async function run(e) {
    e?.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      setRes(await searchDocuments({ query, mode, sourceFilter: filter, topK: 10, minSimilarity: minSim, includeWeb: web }));
    } catch (err) {
      toast.error(err, 'Search failed.');
    } finally {
      setBusy(false);
    }
  }

  const toggleDoc = (name) => setFilter((f) => (f.includes(name) ? f.filter((x) => x !== name) : [...f, name]));

  return (
    <div className="explore">
      <form className="card search-form" onSubmit={run}>
        <div className="search-input">
          <Search size={16} className="muted" />
          <input className="bare-input" placeholder="Search your documents…" value={query} maxLength={500} onChange={(e) => setQuery(e.target.value)} aria-label="Search query" />
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !query.trim()}>
            {busy ? <Loader2 size={14} className="spin" /> : 'Search'}
          </button>
        </div>
        <div className="search-opts">
          <SegmentedTabs tabs={MODES} value={mode} onChange={setMode} label="Retrieval mode" />
          <label className="range">
            <span className="small muted">Min. similarity</span>
            <input type="range" min={0} max={90} step={5} value={minSim} onChange={(e) => setMinSim(Number(e.target.value))} />
            <span className="mono small">{minSim}%</span>
          </label>
          <Toggle checked={web} onChange={setWeb} icon={Globe} label="Include web" />
        </div>
        <p className="muted small hint">{MODE_HINT[mode]}</p>
        {documents.length > 1 && (
          <div className="chip-row" aria-label="Limit to documents">
            {documents.map((d) => (
              <button key={d.name} type="button" className={`filter-chip ${filter.includes(d.name) ? 'on' : ''}`} onClick={() => toggleDoc(d.name)}>
                {d.name}
              </button>
            ))}
            {filter.length > 0 && (
              <button type="button" className="link-btn small" onClick={() => setFilter([])}>
                All documents
              </button>
            )}
          </div>
        )}
      </form>

      {res && (
        <section className="results">
          <div className="results-head muted small">
            {res.total} result{res.total === 1 ? '' : 's'} · {res.mode} · <span className="mono">{formatMs(res.retrieval_time * 1000)}</span>
          </div>
          {res.total === 0 ? (
            <EmptyState icon={Search} title="No matching passages">
              Try different words, lower the similarity threshold, or switch modes.
            </EmptyState>
          ) : (
            <ol className="hits">
              {res.results.map((h, i) => (
                <li key={`${h.source}-${h.chunk_index}`} className="hit">
                  <div className="hit-head">
                    <span className="mono muted small">#{i + 1}</span>
                    <FileText size={14} className="muted" />
                    <strong className="hit-file">{h.source}</strong>
                    <span className="muted small mono">chunk {h.chunk_index}</span>
                    <span className="spacer" />
                    <span className={`sim-badge ${getSimilarityClass(h.similarity)}`}>{h.similarity}%</span>
                  </div>
                  <p className="hit-text">
                    <Highlight text={h.content} terms={res.query_terms} />
                  </p>
                  <ScoreBar semantic={mode === 'keyword' ? 0 : h.similarity} keyword={Math.round((h.keyword_score || 0) * 100)} />
                </li>
              ))}
            </ol>
          )}
          {res.web_results?.length > 0 && (
            <>
              <h3 className="lib-h">
                <Globe size={15} /> Web
              </h3>
              <ul className="insp-web">
                {res.web_results.map((w) => (
                  <li key={w.url}>
                    <a href={w.url} target="_blank" rel="noreferrer">
                      {w.title} <ExternalLink size={11} />
                    </a>
                    <p className="muted small">{w.snippet}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}
