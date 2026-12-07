import { useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Check,
  Scale,
  Search,
} from 'lucide-react';
import MarkdownView from './MarkdownView';
import SourceCard from './SourceCard';

const CAPABILITIES = [
  'Compare key findings across documents',
  'Compare methodologies and approaches',
  'Compare conclusions and outcomes',
  'Identify thematic similarities',
  'Identify substantive differences',
  'Generate structured Markdown comparison tables',
];

const SAMPLE_QUERIES = [
  'Compare the key differences between the uploaded documents.',
  'What are the similarities and differences across all files?',
  'How do the methodologies in these documents relate to each other?',
];

export default function CompareTab({
  chunksCount,
  processing,
  lastComparison,
  onRunComparison,
}) {
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  async function handleRun(e) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('Please enter a question to compare your documents.');
      return;
    }
    setError('');
    try {
      await onRunComparison(trimmed);
    } catch (err) {
      setError(err.message || 'Comparison failed.');
    }
  }

  return (
    <div>
      <h2 className="section-title">Cross-Document Analysis</h2>
      <p className="section-desc">
        Retrieve and synthesize information across multiple documents using partitioned multi-doc
        retrieval and structured Markdown comparison tables.
      </p>

      <div className="two-col">
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontWeight: 700,
              color: 'var(--doc-pill-text)',
              marginBottom: '0.75rem',
            }}
          >
            <Scale size={18} /> Analysis Capabilities
          </div>
          <div>
            {CAPABILITIES.map((cap) => (
              <div className="stat-row" key={cap} style={{ justifyContent: 'flex-start' }}>
                <Check size={14} style={{ color: 'var(--green)', flexShrink: 0 }} />
                <span className="stat-lbl" style={{ color: 'var(--text-2)' }}>
                  {cap}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 style={{ margin: '0 0 0.65rem', fontSize: '1rem' }}>Submit a Comparison Query</h3>

          {chunksCount === 0 ? (
            <div className="empty-state" style={{ padding: '1.5rem 0.5rem' }}>
              <div className="empty-icon">
                <BookOpen size={22} />
              </div>
              <div className="empty-title">Knowledge base is empty</div>
              <div className="empty-desc">
                Index at least two documents in the <strong>Documents</strong> tab to enable
                cross-document analysis.
              </div>
            </div>
          ) : (
            <form onSubmit={handleRun}>
              <div
                style={{
                  fontSize: '0.78rem',
                  color: 'var(--text-3)',
                  marginBottom: '0.5rem',
                }}
              >
                Examples — click to populate:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '0.85rem' }}>
                {SAMPLE_QUERIES.map((sq) => (
                  <button
                    type="button"
                    key={sq}
                    className="sample-btn"
                    disabled={processing}
                    onClick={() => setQuery(sq)}
                  >
                    <ArrowUpRight size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <span>{sq}</span>
                  </button>
                ))}
              </div>

              <textarea
                className="text-area"
                placeholder="e.g. Compare the methodologies in Document A vs Document B"
                value={query}
                disabled={processing}
                onChange={(e) => setQuery(e.target.value)}
              />

              {error && (
                <div className="banner banner-error">
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary btn-full"
                style={{ marginTop: '0.85rem' }}
                disabled={processing}
              >
                {processing ? (
                  <>
                    <span className="spinner" /> Comparing Documents…
                  </>
                ) : (
                  <>
                    <Search size={15} /> Run Comparison
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>

      {lastComparison && (
        <div className="card" style={{ marginTop: '1.5rem' }}>
          {lastComparison.stats?.comparison_mode && (
            <div className="banner banner-warn" style={{ marginTop: 0, marginBottom: '1rem' }}>
              <Scale size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>Comparison Mode activated — partitioned multi-document retrieval used</span>
            </div>
          )}

          <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>Analysis Result</h3>
          <MarkdownView content={lastComparison.answer} />

          {lastComparison.sources?.length > 0 && (
            <div style={{ marginTop: '1.25rem' }}>
              <div className="sources-hdr">
                {lastComparison.sources.length} Source Chunks Retrieved
              </div>
              {lastComparison.sources.map((src, idx) => (
                <SourceCard
                  key={`${src.source}-${src.chunk_index}-${idx}`}
                  source={src}
                  showFullToggle
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
