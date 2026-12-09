import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, Copy, Eye, FileUp, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import { fetchDocuments, fetchUploadJobs, previewDocuments, uploadDocumentsAsync } from '../../api/client';
import { getFileMeta } from '../../components/fileMeta';
import { useToast } from '../../state/ToastContext';

const ACCEPT = '.pdf,.docx,.txt,.csv,.sqlite,.db';
const MAX_FILES = 5;
const MAX_BYTES = 5 * 1024 * 1024;
const ACTIVE_STATUSES = new Set(['queued', 'parsing', 'chunking', 'indexing']);

const STATUS = {
  queued: { icon: Loader2, cls: 'run', label: 'Queued', spin: true },
  parsing: { icon: Loader2, cls: 'run', label: 'Parsing…', spin: true },
  chunking: { icon: Loader2, cls: 'run', label: 'Chunking…', spin: true },
  indexing: { icon: Loader2, cls: 'run', label: 'Indexing…', spin: true },
  ready: { icon: CheckCircle2, cls: 'ok', label: 'Indexed' },
  indexed: { icon: CheckCircle2, cls: 'ok', label: 'Indexed' },
  replaced: { icon: RefreshCw, cls: 'ok', label: 'Replaced' },
  duplicate: { icon: Copy, cls: 'warn', label: 'Duplicate' },
  failed: { icon: CircleAlert, cls: 'err', label: 'Failed' },
  error: { icon: CircleAlert, cls: 'err', label: 'Failed' },
};

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Drop zone + per-file preview and indexing status. */
export default function UploadPanel({ onUploaded }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const pollRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);
  const [previews, setPreviews] = useState({});
  const [results, setResults] = useState({});
  const [busy, setBusy] = useState(null); // 'preview' | 'upload' | null

  useEffect(() => () => clearInterval(pollRef.current), []);

  function addFiles(list) {
    const incoming = [...list];
    const tooBig = incoming.filter((f) => f.size > MAX_BYTES);
    if (tooBig.length) toast.push({ kind: 'error', title: `${tooBig.map((f) => f.name).join(', ')} is over 5 MB.` });
    setFiles((prev) => {
      const byName = new Map(prev.map((f) => [f.name, f]));
      incoming.filter((f) => f.size <= MAX_BYTES).forEach((f) => byName.set(f.name, f));
      const next = [...byName.values()];
      if (next.length > MAX_FILES) toast.push({ kind: 'info', title: `Only the first ${MAX_FILES} files are kept per upload.` });
      return next.slice(0, MAX_FILES);
    });
    setResults({});
  }

  async function preview() {
    setBusy('preview');
    try {
      const res = await previewDocuments(files);
      setPreviews(Object.fromEntries(res.previews.map((p) => [p.name, p])));
    } catch (err) {
      toast.error(err, 'Preview failed.');
    } finally {
      setBusy(null);
    }
  }

  async function finishJobs(finalJobs) {
    clearInterval(pollRef.current);
    pollRef.current = null;
    const byName = new Map(finalJobs.map((j) => [j.name, j]));
    const ok = finalJobs.filter((j) => j.status === 'ready' || j.status === 'duplicate').length;
    if (ok) toast.success(`${ok} file${ok === 1 ? '' : 's'} processed in your workspace.`);
    setFiles((prev) => prev.filter((f) => byName.get(f.name)?.status === 'failed'));
    try {
      onUploaded(await fetchDocuments());
    } finally {
      setBusy(null);
    }
  }

  async function upload() {
    clearInterval(pollRef.current);
    setBusy('upload');
    try {
      const { jobs } = await uploadDocumentsAsync(files);
      setResults(Object.fromEntries(jobs.map((j) => [j.name, j])));
      const trackedIds = new Set(jobs.map((j) => j.id));
      if (!jobs.some((j) => ACTIVE_STATUSES.has(j.status))) {
        await finishJobs(jobs);
        return;
      }
      pollRef.current = setInterval(async () => {
        try {
          const latest = await fetchUploadJobs();
          const tracked = latest.jobs.filter((j) => trackedIds.has(j.id));
          if (!tracked.length) return;
          setResults(Object.fromEntries(tracked.map((j) => [j.name, j])));
          if (!tracked.some((j) => ACTIVE_STATUSES.has(j.status))) {
            await finishJobs(tracked);
          }
        } catch {
          // Transient poll error; next tick retries.
        }
      }, 650);
    } catch (err) {
      toast.error(err, 'Upload failed.');
      setBusy(null);
    }
  }

  const shown = [...files.map((f) => f.name), ...Object.keys(results).filter((n) => !files.some((f) => f.name === n))];

  return (
    <div className="upload">
      <div
        className={`drop ${over ? 'over' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <FileUp size={26} />
        <div className="drop-title">Drop files here or click to browse</div>
        <div className="muted small">PDF, DOCX, TXT for documents · CSV, SQLite for datasets · up to 5 files, 5 MB each</div>
        <input ref={inputRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => addFiles(e.target.files)} />
      </div>

      {shown.length > 0 && (
        <ul className="file-rows">
          {shown.map((name) => {
            const file = files.find((f) => f.name === name);
            const meta = getFileMeta(name);
            const pv = previews[name];
            const result = results[name];
            const st = result && STATUS[result.status];
            return (
              <li key={name} className="file-row">
                <div className="file-row-head">
                  <span className={`badge ${meta.badgeCls}`}>{meta.ext}</span>
                  <span className="file-name">{name}</span>
                  {file && <span className="muted small mono">{kb(file.size)}</span>}
                  <span className="spacer" />
                  {st && (
                    <span className={`file-status ${st.cls}`}>
                      <st.icon size={14} className={st.spin ? 'spin' : undefined} /> {st.label}
                      {result.chunks > 0 && ` · ${result.chunks} chunks`}
                      {result.rows > 0 && ` · ${result.rows} rows`}
                    </span>
                  )}
                  {file && !busy && (
                    <button type="button" className="icon-btn" aria-label={`Remove ${name}`} onClick={() => setFiles((p) => p.filter((f) => f.name !== name))}>
                      <X size={14} />
                    </button>
                  )}
                </div>
                {result?.error && <div className="file-err">{result.error}</div>}
                {result?.duplicate_of && <div className="muted small">Same content as {result.duplicate_of}, so it was skipped.</div>}
                {pv && !result && (pv.error ? <div className="file-err">{pv.error}</div> : <pre className="file-preview">{pv.preview}</pre>)}
              </li>
            );
          })}
        </ul>
      )}

      {files.length > 0 && (
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={upload} disabled={Boolean(busy)}>
            {busy === 'upload' ? <Loader2 size={15} className="spin" /> : <Upload size={15} />} Add {files.length} file
            {files.length === 1 ? '' : 's'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={preview} disabled={Boolean(busy)}>
            {busy === 'preview' ? <Loader2 size={15} className="spin" /> : <Eye size={15} />} Preview text
          </button>
          <button type="button" className="link-btn" onClick={() => setFiles([])} disabled={Boolean(busy)}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
