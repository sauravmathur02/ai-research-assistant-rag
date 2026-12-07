import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileText,
  FolderOpen,
  Info,
  Rocket,
  UploadCloud,
  X,
} from 'lucide-react';
import { previewDocuments, uploadDocuments } from '../api/client';
import { formatBytes, getFileMeta } from './fileMeta';

export default function DocumentsTab({
  documents,
  datasets,
  processing,
  setProcessing,
  onDocumentsUpdated,
  onDeleteDocument,
  onDeleteDataset,
  showLibrary = true,
}) {
  const fileInputRef = useRef(null);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function handleFilesChosen(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setSelectedFiles(files);
    setFeedback(null);
    setPreviewLoading(true);
    try {
      const data = await previewDocuments(files);
      setPreviews(data.previews || []);
    } catch (err) {
      setFeedback({ errors: [err.message], warnings: [], notices: [], totalIndexed: 0, totalRows: 0 });
      setPreviews([]);
    } finally {
      setPreviewLoading(false);
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    if (processing) return;
    handleFilesChosen(e.dataTransfer.files);
  }

  async function handleIndexDocuments() {
    if (!selectedFiles.length || processing) return;
    setProcessing(true);
    setFeedback(null);
    try {
      const data = await uploadDocuments(selectedFiles);
      const errors = [];
      const warnings = [];
      const notices = [];

      for (const r of data.results || []) {
        if (r.status === 'error') {
          errors.push(`${r.name}: ${r.error}`);
        } else if (r.status === 'duplicate') {
          warnings.push(
            `Skipped '${r.name}' — identical content already indexed as '${r.duplicate_of}'.`
          );
        } else if (r.kind === 'dataset') {
          notices.push(
            `Loaded SQL dataset '${r.name}' into ${(r.tables || []).join(', ')} (${r.rows} rows).`
          );
        } else if (r.status === 'replaced') {
          notices.push(`Updated '${r.name}' (${r.chunks} chunks).`);
        }
      }

      setFeedback({
        totalIndexed: data.total_indexed || 0,
        totalRows: data.total_rows || 0,
        errors,
        warnings,
        notices,
      });

      onDocumentsUpdated(data);
      if (((data.total_indexed || 0) > 0 || (data.total_rows || 0) > 0) && errors.length === 0) {
        setSelectedFiles([]);
        setPreviews([]);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } catch (err) {
      setFeedback({ totalIndexed: 0, totalRows: 0, errors: [err.message], warnings: [], notices: [] });
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div>
      <div className="two-col">
        <div>
          <h2 className="section-title">Upload files</h2>
          <p className="section-desc">
            Upload <strong>PDF, DOCX, TXT</strong> documents for vector RAG, or{' '}
            <strong>CSV, SQLite, DB</strong> datasets for Text-to-SQL analysis.
          </p>

          <div
            className={`dropzone ${dragOver ? 'drag-over' : ''}`}
            onClick={() => !processing && fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !processing) {
                fileInputRef.current?.click();
              }
            }}
          >
            <UploadCloud size={34} className="dropzone-icon" />
            <div className="dropzone-title">Drag & drop files here, or click to browse</div>
            <div className="dropzone-sub">Documents: PDF, DOCX, TXT · Datasets: CSV, SQLITE, DB</div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.csv,.sqlite,.db"
              multiple
              disabled={processing}
              style={{ display: 'none' }}
              onChange={(e) => handleFilesChosen(e.target.files)}
            />
          </div>

          {selectedFiles.length > 0 && (
            <div style={{ marginTop: '0.9rem' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '0.65rem',
                  fontSize: '0.84rem',
                  color: 'var(--text-2)',
                }}
              >
                <span>
                  <strong>{selectedFiles.length}</strong> file(s) ready
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.32rem 0.7rem', fontSize: '0.76rem' }}
                  disabled={processing}
                  onClick={() => {
                    setSelectedFiles([]);
                    setPreviews([]);
                    setFeedback(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Clear selection
                </button>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={processing}
                onClick={handleIndexDocuments}
              >
                {processing ? (
                  <>
                    <span className="spinner" /> Indexing Files…
                  </>
                ) : (
                  <>
                    <Rocket size={16} /> Index Documents & Datasets
                  </>
                )}
              </button>
            </div>
          )}

          {feedback && (
            <div>
              {feedback.errors?.map((err, i) => (
                <div className="banner banner-error" key={`err-${i}`}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{err}</span>
                </div>
              ))}
              {feedback.warnings?.map((warn, i) => (
                <div className="banner banner-warn" key={`warn-${i}`}>
                  <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{warn}</span>
                </div>
              ))}
              {feedback.notices?.map((note, i) => (
                <div className="banner banner-info" key={`note-${i}`}>
                  <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{note}</span>
                </div>
              ))}
              {feedback.totalIndexed > 0 && (
                <div className="banner banner-success">
                  <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    Successfully indexed <strong>{feedback.totalIndexed}</strong> document chunk(s).
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          {selectedFiles.length > 0 ? (
            <>
              <h2 className="section-title">Preview before indexing</h2>
              <p className="section-desc">
                Inspect extracted document text or dataset rows before indexing.
              </p>
              {previewLoading ? (
                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="spinner" style={{ color: 'var(--accent)' }} />
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-3)' }}>
                    Extracting file previews…
                  </span>
                </div>
              ) : (
                <div className="file-list">
                  {previews.map((item) => {
                    const meta = getFileMeta(item.name);
                    return (
                      <div key={item.name}>
                        <div className="fc">
                          <div className={`fc-icon ${meta.iconCls}`}>
                            {item.kind === 'dataset' ? <Database size={18} /> : <FileText size={18} />}
                          </div>
                          <div className="fc-body">
                            <div className="fc-name-row">
                              <span className="fc-name">{item.name}</span>
                              <span className={`badge ${meta.badgeCls}`}>{meta.ext}</span>
                            </div>
                            <div className="fc-meta">
                              {formatBytes(item.size)}
                              {item.char_count ? ` · ${item.char_count.toLocaleString()} chars` : ''}
                            </div>
                          </div>
                        </div>
                        <details className="custom-details">
                          <summary>
                            <span>Preview — {item.name}</span>
                          </summary>
                          <div className="detail-body">
                            {item.error ? (
                              <span style={{ color: 'var(--amber)' }}>{item.error}</span>
                            ) : (
                              <pre>{item.preview}</pre>
                            )}
                          </div>
                        </details>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="card empty-state">
              <div className="empty-icon">
                <FolderOpen size={24} />
              </div>
              <div className="empty-title">No files selected</div>
              <div className="empty-desc">
                Select PDF, DOCX, TXT documents or CSV/SQLite datasets on the left to preview them
                before indexing.
              </div>
            </div>
          )}
        </div>
      </div>

      {showLibrary && documents.length > 0 && (
        <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border)' }}>
          <h2 className="section-title">Indexed Vector Documents</h2>
          <p className="section-desc">
            Documents indexed in pgvector for chat and search.
          </p>
          <div className="file-list">
            {documents.map((doc) => {
              const meta = getFileMeta(doc.name);
              return (
                <div className="fc-row" key={doc.name}>
                  <div className="fc">
                    <div className={`fc-icon ${meta.iconCls}`}>
                      <FileText size={18} />
                    </div>
                    <div className="fc-body">
                      <div className="fc-name-row">
                        <span className="fc-name">{doc.name}</span>
                        <span className={`badge ${meta.badgeCls}`}>{meta.ext}</span>
                        <span className="badge badge-chunks">{doc.chunks} chunk(s)</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-icon-danger"
                    title={`Remove ${doc.name} from the index`}
                    aria-label={`Remove ${doc.name}`}
                    disabled={processing}
                    onClick={() => onDeleteDocument(doc.name)}
                  >
                    <X size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showLibrary && datasets?.length > 0 && (
        <div style={{ marginTop: '1.75rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border)' }}>
          <h2 className="section-title">Indexed SQL Datasets</h2>
          <p className="section-desc">
            Structured CSV/SQLite tables available to the SQL Analyst agent and SQL Explorer.
          </p>
          <div className="file-list">
            {datasets.map((ds) => {
              const meta = getFileMeta(ds.source_name);
              return (
                <div className="fc-row" key={ds.table_name}>
                  <div className="fc">
                    <div className="fc-icon fc-icon-sql">
                      <Database size={18} />
                    </div>
                    <div className="fc-body">
                      <div className="fc-name-row">
                        <span className="fc-name">{ds.table_name}</span>
                        <span className={`badge ${meta.badgeCls}`}>{meta.ext}</span>
                        <span className="badge badge-chunks">{ds.row_count} rows</span>
                        <span className="badge badge-chunks">{ds.columns?.length || 0} cols</span>
                      </div>
                      <div className="fc-meta">Source: {ds.source_name}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-icon-danger"
                    title={`Remove dataset ${ds.table_name}`}
                    aria-label={`Remove dataset ${ds.table_name}`}
                    disabled={processing}
                    onClick={() => onDeleteDataset(ds.table_name)}
                  >
                    <X size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
