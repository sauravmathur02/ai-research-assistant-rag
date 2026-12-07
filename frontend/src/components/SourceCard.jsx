import { FileText } from 'lucide-react';
import { getSimilarityClass } from './fileMeta';

export default function SourceCard({ source, showFullToggle = false }) {
  const sim = source.similarity ?? 0;
  const simCls = getSimilarityClass(sim);
  const excerpt =
    source.content.length > 320 ? `${source.content.slice(0, 320)}…` : source.content;

  return (
    <div className="src-card">
      <div className="src-head">
        <span className="src-file" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <FileText size={13} />
          {source.source}
        </span>
        <span className="src-chunk">Chunk #{source.chunk_index}</span>
        <span className={`sim-badge ${simCls}`}>{sim}% match</span>
      </div>
      <div className="src-text">{excerpt}</div>
      {showFullToggle && (
        <details className="custom-details">
          <summary>
            <span>
              Full text — {source.source} (Chunk #{source.chunk_index})
            </span>
          </summary>
          <div className="detail-body">
            <pre>{source.content}</pre>
          </div>
        </details>
      )}
    </div>
  );
}
