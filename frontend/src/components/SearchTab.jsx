import { useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  FileText,
  Filter,
  Globe,
  Search,
  Sparkles,
} from 'lucide-react';
import { searchDocuments } from '../api/client';
import { getSimilarityClass } from './fileMeta';

const MODES = [
  { id: 'hybrid', label: 'Hybrid (Semantic + Keyword)' },
  { id: 'semantic', label: 'Semantic Vector' },
  { id: 'keyword', label: 'Exact Keyword' },
];

function HighlightedText({ text, terms }) {
  if (!terms || terms.length === 0) return <>{text}</>;
  const escaped = terms
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return <>{text}</>;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = String(text).split(regex);
  const termSet = new Set(terms.map((t) => t.toLowerCase()));
  return (
    <>
      {parts.map((part, idx) =>
        termSet.has(part.toLowerCase()) ? (
          <mark className="search-mark" key={idx}>
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  );
}

export default function SearchTab({ documents }) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('hybrid');
  const [selectedDocs, setSelectedDocs] = useState([]);
  const [minSim, setMinSim] = useState(0);
  const [topK, setTopK] = useState(10);
  const [includeWeb, setIncludeWeb] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState(null);

  function toggleDocFilter(docName) {
    setSelectedDocs((prev) =>
      prev.includes(docName) ? prev.filter((d) => d !== docName) : [...prev, docName]
    );
  }

  async function handleSearch(e) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('Enter a search query.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const data = await searchDocuments({
        query: trimmed,
        mode,
        sourceFilter: selectedDocs,
        topK,
        minSimilarity: minSim,
        includeWeb,
      });
      setResponse(data);
    } catch (err) {
      setError(err.message || 'Search failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h2 className="section-title">Knowledge-Base & Web Search</h2>
      <p className="section-desc">
        Search indexed document chunks directly using Hybrid, Semantic, or Keyword ranking, with
        optional live DuckDuckGo web results.
      </p>

      <div className="card">
        <form onSubmit={handleSearch}>
          <div className="chat-input-bar">
            <input
              type="text"
              className="text-input"
              placeholder="Search chunks, terms, concepts, or external topics…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? <span className="spinner" /> : <Search size={15} />}
              Search
            </button>
          </div>

          <div className="search-controls">
            <div className="pill-group">
              {MODES.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  className={`filter-pill ${mode === m.id ? 'active' : ''}`}
                  onClick={() => setMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="search-sliders">
              <label className="inline-control">
                <span>Top K: {topK}</span>
                <input
                  type="range"
                  min={3}
                  max={25}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                />
              </label>

              <label className="inline-control">
                <span>Min Score: {minSim}%</span>
                <input
                  type="range"
                  min={0}
                  max={85}
                  step={5}
                  value={minSim}
                  onChange={(e) => setMinSim(Number(e.target.value))}
                />
              </label>

              <label className="toggle-chip">
                <input
                  type="checkbox"
                  checked={includeWeb}
                  onChange={(e) => setIncludeWeb(e.target.checked)}
                />
                <Globe size={14} />
                <span>Include Web Search</span>
              </label>
            </div>
          </div>

          {documents.length > 0 && (
            <div style={{ marginTop: '0.85rem', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-3)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Filter size={13} /> Filter sources:
              </span>
              <button
                type="button"
                className={`filter-pill ${selectedDocs.length === 0 ? 'active' : ''}`}
                onClick={() => setSelectedDocs([])}
              >
                All ({documents.length})
              </button>
              {documents.map((doc) => (
                <button
                  type="button"
                  key={doc.name}
                  className={`filter-pill ${selectedDocs.includes(doc.name) ? 'active' : ''}`}
                  onClick={() => toggleDocFilter(doc.name)}
                >
                  {doc.name}
                </button>
              ))}
            </div>
          )}
        </form>

        {error && (
          <div className="banner banner-error">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}
      </div>

      {response && (
        <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Sparkles size={16} style={{ color: 'var(--accent)' }} />
                {response.total} Matching Chunk(s)
              </div>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-3)' }}>
                Mode: <strong>{response.mode}</strong> · {response.retrieval_time}s
              </span>
            </div>

            {response.results.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-4)' }}>
                No local document chunks matched your query/filters.
              </p>
            ) : (
              response.results.map((item, idx) => (
                <div className="src-card" key={`${item.source}-${item.chunk_index}-${idx}`}>
                  <div className="src-head">
                    <span className="src-file" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <FileText size={13} /> {item.source}
                    </span>
                    <span className="src-chunk">Chunk #{item.chunk_index}</span>
                    {item.matched_terms?.length > 0 && (
                      <span className="badge badge-chunks">
                        Matched: {item.matched_terms.join(', ')}
                      </span>
                    )}
                    <span className={`sim-badge ${getSimilarityClass(item.similarity)}`}>
                      {item.similarity}% match
                    </span>
                  </div>
                  <div className="src-text" style={{ whiteSpace: 'pre-wrap' }}>
                    <HighlightedText text={item.content} terms={response.query_terms} />
                  </div>
                </div>
              ))
            )}
          </div>

          {(includeWeb || response.web_results?.length > 0 || response.web_error) && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Globe size={16} style={{ color: 'var(--cyan)' }} />
                  Web Search Results ({response.web_results?.length || 0})
                </div>
                <span style={{ fontSize: '0.76rem', color: 'var(--text-3)' }}>
                  {response.web_latency}s
                </span>
              </div>

              {response.web_error && (
                <div className="banner banner-warn" style={{ marginTop: 0 }}>
                  <span>Web search note: {response.web_error}</span>
                </div>
              )}

              <div className="file-list">
                {response.web_results?.map((w, idx) => (
                  <a
                    key={idx}
                    href={w.url}
                    target="_blank"
                    rel="noreferrer"
                    className="web-card"
                  >
                    <div className="web-card-title">
                      <span>{w.title}</span>
                      <ExternalLink size={13} />
                    </div>
                    <div className="web-card-url">{w.url}</div>
                    <div className="web-card-snippet">{w.snippet}</div>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
