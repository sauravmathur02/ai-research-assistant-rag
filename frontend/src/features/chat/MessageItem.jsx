import { memo, useState } from 'react';
import { AlertTriangle, Check, Copy, Microscope } from 'lucide-react';
import MarkdownView from '../../components/MarkdownView';
import { formatMs } from '../../ui/primitives';
import { numberCitations, plainAnswer } from './citations';
import { stageLabel } from './suggestions';

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="msg-act"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export const LiveMessage = memo(function LiveMessage({ live }) {
  const label = stageLabel(live.steps, Boolean(live.text));
  return (
    <article className="turn">
      <div className="q-bubble">{live.question}</div>
      <div className="a-block selected" aria-live="polite" aria-busy="true">
        <div className="step-chips">
          {live.steps.map((s, i) => (
            <span key={i} className={`step-chip ${s.status === 'retry' ? 'retry' : 'done'}`} title={s.summary}>
              ✓ {s.agent} <span className="mono">{formatMs(s.latency_ms)}</span>
            </span>
          ))}
          <span className="step-chip running">{label}…</span>
        </div>
        {live.text && <MarkdownView content={numberCitations(live.text)} />}
      </div>
    </article>
  );
});

export default memo(function MessageItem({ message, selected, onSelect, onCite }) {
  const total = (message.retrieval_time + message.generation_time) * 1000;
  return (
    <article className="turn">
      <div className="q-bubble">{message.question}</div>
      <div className={`a-block ${selected ? 'selected' : ''}`}>
        {message.stats?.fallback_used && (
          <div className="notice">
            <AlertTriangle size={14} /> The language model was unavailable, so this answer lists the most relevant
            passages instead.
          </div>
        )}
        <MarkdownView content={numberCitations(message.answer, message.sources)} onCite={(n) => onCite(message.id, n)} />
        <div className="msg-meta">
          {total > 0 && <span className="mono">{formatMs(total)}</span>}
          {message.sources.length > 0 && <span>{message.sources.length} sources</span>}
          {message.stats?.comparison_mode && <span className="badge badge-sql">compare</span>}
          <span className="spacer" />
          <CopyButton text={plainAnswer(message.answer)} />
          <button type="button" className="msg-act" onClick={() => onSelect(message.id)}>
            <Microscope size={13} /> Inspect
          </button>
        </div>
      </div>
    </article>
  );
});
