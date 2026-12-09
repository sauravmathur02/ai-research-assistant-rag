import { memo, useState } from 'react';
import { AlertTriangle, Check, Copy, Microscope, Pencil, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react';
import MarkdownView from '../../components/MarkdownView';
import { formatMs } from '../../ui/primitives';
import { numberCitations, plainAnswer } from './citations';
import { stageLabel } from './suggestions';

const FAILURE_TAGS = ['Wrong citation', 'Hallucinated', 'SQL error', 'Incomplete'];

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

export default memo(function MessageItem({ message, selected, isLast, busy, onSelect, onCite, onRate, onRegenerate, onEdit }) {
  const total = (message.retrieval_time + message.generation_time) * 1000;
  const totalTokens = (message.stats?.input_tokens || 0) + (message.stats?.output_tokens || 0);
  const canRate = typeof message.id === 'number';
  return (
    <article className="turn">
      <div className="q-row">
        <button type="button" className="msg-act q-edit" onClick={() => onEdit(message)} disabled={busy} aria-label="Edit and resend this question">
          <Pencil size={12} />
        </button>
        <div className="q-bubble">{message.question}</div>
      </div>
      <div className={`a-block ${selected ? 'selected' : ''}`}>
        {message.stats?.fallback_used && (
          <div className="notice">
            <AlertTriangle size={14} /> The language model was unavailable, so this answer lists the most relevant passages
            instead.
          </div>
        )}
        <MarkdownView content={numberCitations(message.answer, message.sources)} onCite={(n) => onCite(message.id, n)} />
        <div className="msg-meta">
          {total > 0 && <span className="mono">{formatMs(total)}</span>}
          {totalTokens > 0 && <span className="mono">{totalTokens} tok</span>}
          {message.sources.length > 0 && <span>{message.sources.length} sources</span>}
          {message.stats?.comparison_mode && <span className="badge badge-sql">compare</span>}
          <span className="spacer" />
          {canRate && (
            <span className="rate" role="group" aria-label="Was this answer helpful?">
              <button type="button" className={`msg-act ${message.feedback === 1 ? 'on' : ''}`} aria-pressed={message.feedback === 1} aria-label="Helpful" onClick={() => onRate(message, 1)}>
                <ThumbsUp size={13} />
              </button>
              <button type="button" className={`msg-act ${message.feedback === -1 ? 'on bad' : ''}`} aria-pressed={message.feedback === -1} aria-label="Not helpful" onClick={() => onRate(message, -1)}>
                <ThumbsDown size={13} />
              </button>
            </span>
          )}
          <CopyButton text={plainAnswer(message.answer)} />
          {isLast && (
            <button type="button" className="msg-act" onClick={() => onRegenerate(message)} disabled={busy}>
              <RotateCcw size={13} /> Regenerate
            </button>
          )}
          <button type="button" className="msg-act" onClick={() => onSelect(message.id)}>
            <Microscope size={13} /> Inspect
          </button>
        </div>
        {canRate && message.feedback === -1 && (
          <div className="feedback-reasons" role="group" aria-label="What went wrong?">
            <span className="muted small">What went wrong?</span>
            {FAILURE_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`reason-tag ${message.feedback_reason === tag ? 'active' : ''}`}
                aria-pressed={message.feedback_reason === tag}
                onClick={() => onRate(message, -1, tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
});
