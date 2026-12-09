import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Microscope, X } from 'lucide-react';
import SqlTable from '../../components/SqlTable';
import { getSimilarityClass } from '../../components/fileMeta';
import Highlight from '../../ui/Highlight';
import { EmptyState, formatMs } from '../../ui/primitives';
import { queryTerms } from './citations';
import AgentTimeline from './AgentTimeline';
import { stageLabel } from './suggestions';

function Section({ title, children, aside }) {
  return (
    <section className="insp-sec">
      <div className="insp-sec-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function SourceItem({ n, source, active, terms }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (active) {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      setOpen(true);
    }
  }, [active]);
  const text = source.content || '';
  const shown = open || text.length <= 220 ? text : `${text.slice(0, 220)}…`;
  return (
    <li ref={ref} className={`insp-src ${active ? 'active' : ''}`}>
      <div className="insp-src-head">
        <span className="cite-chip static">{n}</span>
        <FileText size={13} />
        <span className="insp-src-file" title={source.source}>
          {source.source}
        </span>
        <span className="muted mono small">#{source.chunk_index}</span>
        <span className={`sim-badge ${getSimilarityClass(source.similarity)}`}>{source.similarity}%</span>
      </div>
      {(source.page != null || source.section || source.rerank_score != null || source.rrf_score != null) && (
        <div className="insp-src-meta mono">
          {source.page != null && <span>p.{source.page}</span>}
          {source.section && <span title={source.section}>{source.section}</span>}
          {source.rerank_score != null && <span>rerank {source.rerank_score.toFixed(3)}</span>}
          {source.rrf_score != null && <span>rrf {source.rrf_score.toFixed(3)}</span>}
        </div>
      )}
      <p className="insp-src-text">
        <Highlight text={shown} terms={terms} />
      </p>
      {text.length > 220 && (
        <button type="button" className="link-btn small" onClick={() => setOpen((v) => !v)}>
          {open ? 'Show less' : 'Show full passage'}
        </button>
      )}
    </li>
  );
}

export default function Inspector({ message, live, activeCite, onClose }) {
  const header = (
    <div className="insp-head">
      <div className="insp-title">
        <Microscope size={15} /> Inspector
      </div>
      {onClose && (
        <button type="button" className="icon-btn" aria-label="Close inspector" onClick={onClose}>
          <X size={16} />
        </button>
      )}
    </div>
  );

  if (live) {
    return (
      <div className="insp">
        {header}
        <Section title="Pipeline" aside={<span className="badge badge-sql">running</span>}>
          <AgentTimeline steps={live.steps} runningLabel={stageLabel(live.steps, Boolean(live.text))} />
        </Section>
        <p className="muted small">Sources, SQL and timings appear here when the answer is complete.</p>
      </div>
    );
  }

  if (!message) {
    return (
      <div className="insp">
        {header}
        <EmptyState icon={Microscope} title="Nothing to inspect yet">
          Ask a question to see each agent step, its latency, the retrieved passages and any SQL that ran.
        </EmptyState>
      </div>
    );
  }

  const total = (message.retrieval_time + message.generation_time) * 1000;
  const stats = message.stats || {};
  const rewritten = message.standalone_query && message.standalone_query.trim() !== message.question.trim();
  const terms = queryTerms(message.standalone_query || message.question || '');
  const totalTokens = (stats.input_tokens || 0) + (stats.output_tokens || 0);
  const stages = Object.entries(stats.stage_timings_ms || {});

  return (
    <div className="insp">
      {header}

      <div className="insp-kpis">
        <div>
          <span className="mono">{formatMs(total)}</span>
          <label>total</label>
        </div>
        <div>
          <span className="mono">{formatMs(message.retrieval_time * 1000)}</span>
          <label>retrieval</label>
        </div>
        <div>
          <span className="mono">{formatMs(message.generation_time * 1000)}</span>
          <label>generation</label>
        </div>
      </div>

      {(totalTokens > 0 || stages.length > 0) && (
        <div className="insp-scores mono">
          {totalTokens > 0 && (
            <span>
              {stats.input_tokens || 0} in / {stats.output_tokens || 0} out tok
              {stats.estimated_cost_usd != null && ` · $${stats.estimated_cost_usd.toFixed(4)}`}
            </span>
          )}
          {stages.map(([k, v]) => (
            <span key={k}>
              {k.replace(/_ms$/, '')} {Math.round(v)}ms
            </span>
          ))}
        </div>
      )}

      {message.agent_trace.length > 0 && (
        <Section title="Pipeline" aside={stats.intent && <span className="badge badge-chunks">{stats.intent}</span>}>
          <AgentTimeline steps={message.agent_trace} />
        </Section>
      )}

      {(rewritten || message.plan_steps.length > 0) && (
        <Section title="Plan">
          {rewritten && (
            <p className="insp-rewrite">
              <span className="muted small">Rewritten query</span>
              <br />
              {message.standalone_query}
            </p>
          )}
          {message.plan_steps.length > 0 && (
            <ol className="insp-plan">
              {message.plan_steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
        </Section>
      )}

      {message.sources.length > 0 && (
        <Section title={`Sources (${message.sources.length})`}>
          <ol className="insp-srcs">
            {message.sources.map((s, i) => (
              <SourceItem key={`${s.source}-${s.chunk_index}`} n={i + 1} source={s} active={activeCite === i + 1} terms={terms} />
            ))}
          </ol>
        </Section>
      )}

      {message.sql_result && (
        <Section title="SQL">
          <SqlTable sqlResult={message.sql_result} compact />
        </Section>
      )}

      {message.web_results.length > 0 && (
        <Section title={`Web (${message.web_results.length})`}>
          <ul className="insp-web">
            {message.web_results.map((w) => (
              <li key={w.url}>
                <a href={w.url} target="_blank" rel="noreferrer">
                  {w.title} <ExternalLink size={11} />
                </a>
                <p className="muted small">{w.snippet}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {stats.verification_notes && <p className="muted small">{stats.verification_notes}</p>}
    </div>
  );
}
