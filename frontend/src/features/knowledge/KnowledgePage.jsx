import { useState } from 'react';
import { Database, FileText, Layers, MessageSquare, Table2, Trash2 } from 'lucide-react';
import { deleteDataset, deleteDocument, fetchDocumentChunks } from '../../api/client';
import { href, navigate } from '../../app/routes';
import { getFileMeta } from '../../components/fileMeta';
import { SAMPLE_FILES } from '../../content/projectFacts';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { Dialog, EmptyState, PageHeader, Skeleton, stripExt } from '../../ui/primitives';
import UploadPanel from './UploadPanel';

function formatSize(bytes) {
  if (!bytes) return '–';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function KnowledgePage() {
  const ws = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const [processing, setProcessing] = useState(false);
  const [chunkDoc, setChunkDoc] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [chunksLoading, setChunksLoading] = useState(false);

  async function openChunks(name) {
    setChunkDoc(name);
    setChunks([]);
    setChunksLoading(true);
    try {
      const res = await fetchDocumentChunks(name);
      setChunks(res.chunks || []);
    } catch (err) {
      toast.error(err, `Could not load chunks for ${name}.`);
      setChunkDoc(null);
    } finally {
      setChunksLoading(false);
    }
  }

  function ask(text, options) {
    ws.setDraft({ text, options });
    navigate('/app/chat');
  }

  async function removeDocument(name) {
    setProcessing(true);
    try {
      ws.applyDocuments(await deleteDocument(name));
    } catch (err) {
      toast.error(err, `Could not delete ${name}.`);
    } finally {
      setProcessing(false);
    }
  }

  async function removeDataset(table) {
    setProcessing(true);
    try {
      await deleteDataset(table);
      await ws.refresh();
    } catch (err) {
      toast.error(err, `Could not delete ${table}.`);
    } finally {
      setProcessing(false);
    }
  }

  const limits = user?.is_guest
    ? 'Up to 5 files per upload · 5 MB each · 10 documents per guest workspace'
    : 'Up to 5 files per upload · 5 MB each · 50 documents';

  return (
    <div className="page">
      <PageHeader title="Knowledge" subtitle="Documents are chunked and embedded for chat and search. CSV and SQLite files become SQL tables." />

      <div className="card">
        <UploadPanel
          onUploaded={(payload) => {
            ws.applyDocuments(payload);
            ws.refresh();
          }}
        />
        <p className="muted small" style={{ marginTop: '0.75rem' }}>
          {limits}
        </p>
      </div>

      <section className="lib">
        <h2 className="lib-h">
          <FileText size={16} /> Documents <span className="count">{ws.documents.length}</span>
        </h2>
        {!ws.loaded ? (
          <Skeleton lines={3} />
        ) : ws.documents.length === 0 ? (
          <EmptyState title="No documents yet">Upload a PDF, DOCX or TXT file above.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Chunks</th>
                  <th>Size</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {ws.documents.map((d) => {
                  const meta = getFileMeta(d.name);
                  return (
                    <tr key={d.name}>
                      <td>
                        <span className="cell-name">
                          <span className={`badge ${meta.badgeCls}`}>{meta.ext}</span>
                          {d.name}
                          {SAMPLE_FILES.includes(d.name) && <span className="badge badge-chunks">sample</span>}
                        </span>
                      </td>
                      <td className="mono">{d.chunks}</td>
                      <td className="mono">{formatSize(d.size_bytes)}</td>
                      <td className="cell-actions">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openChunks(d.name)}>
                          <Layers size={13} /> Chunks
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => ask(`Summarize the key points of ${stripExt(d.name)}`)}>
                          <MessageSquare size={13} /> Ask
                        </button>
                        <button type="button" className="icon-btn danger" disabled={processing} aria-label={`Delete ${d.name}`} onClick={() => removeDocument(d.name)}>
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="lib">
        <h2 className="lib-h">
          <Database size={16} /> Datasets <span className="count">{ws.datasets.length}</span>
        </h2>
        {!ws.loaded ? (
          <Skeleton lines={2} />
        ) : ws.datasets.length === 0 ? (
          <EmptyState title="No datasets yet">Upload a CSV or SQLite file to query it with SQL or plain English.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Rows</th>
                  <th>Columns</th>
                  <th>Source</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {ws.datasets.map((ds) => (
                  <tr key={ds.table_name}>
                    <td>
                      <span className="cell-name mono">
                        <Table2 size={14} /> {ds.table_name}
                      </span>
                    </td>
                    <td className="mono">{ds.row_count}</td>
                    <td className="mono" title={(ds.columns || []).map((c) => c.name).join(', ')}>
                      {ds.columns?.length || 0}
                    </td>
                    <td className="muted">{ds.source_name}</td>
                    <td className="cell-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => ask(`Show the top 5 rows of ${ds.table_name}`)}>
                        <MessageSquare size={13} /> Ask
                      </button>
                      <a className="btn btn-secondary btn-sm" href={href('/app/explore/sql')}>
                        SQL
                      </a>
                      <button type="button" className="icon-btn danger" disabled={processing} aria-label={`Delete ${ds.table_name}`} onClick={() => removeDataset(ds.table_name)}>
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {chunkDoc && (
        <Dialog title={`Indexed chunks · ${chunkDoc}`} width={760} onClose={() => setChunkDoc(null)}>
          {chunksLoading ? (
            <Skeleton lines={4} />
          ) : chunks.length === 0 ? (
            <EmptyState title="No chunks indexed">This document has no extractable text chunks.</EmptyState>
          ) : (
            <div className="chunk-list">
              {chunks.map((c) => (
                <article key={c.chunk_index} className="chunk-card">
                  <div className="chunk-head">
                    <span className="badge badge-chunks mono">Chunk #{c.chunk_index}</span>
                    {c.page != null && <span className="muted mono">Page {c.page}</span>}
                    {c.section && <span className="muted">{c.section}</span>}
                  </div>
                  <p className="chunk-body">{c.content}</p>
                </article>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
