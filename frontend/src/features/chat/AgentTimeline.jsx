import { formatMs } from '../../ui/primitives';

/** Horizontal latency bars, one per agent step; the running stage pulses at the end. */
export default function AgentTimeline({ steps, runningLabel }) {
  const max = Math.max(1, ...steps.map((s) => s.latency_ms || 0));
  return (
    <ol className="timeline">
      {steps.map((s, i) => (
        <li key={`${s.agent}-${i}`} className={`tl-row ${s.status}`} title={s.summary}>
          <span className="tl-dot" />
          <span className="tl-name">{s.agent}</span>
          <span className="tl-bar">
            <span style={{ width: `${Math.max(3, ((s.latency_ms || 0) / max) * 100)}%` }} />
          </span>
          <span className="tl-ms mono">{formatMs(s.latency_ms)}</span>
          {s.summary && <span className="tl-sum">{s.summary}</span>}
        </li>
      ))}
      {runningLabel && (
        <li className="tl-row running">
          <span className="tl-dot" />
          <span className="tl-name">{runningLabel}…</span>
          <span className="tl-bar">
            <span className="indeterminate" />
          </span>
          <span className="tl-ms mono" />
        </li>
      )}
    </ol>
  );
}
