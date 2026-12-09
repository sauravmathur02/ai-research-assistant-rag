import { useEffect, useState } from 'react';
import { Activity, AlertCircle, Clock, Cpu, MessagesSquare, ThumbsUp } from 'lucide-react';
import { fetchAnalyticsHistory } from '../../api/client';
import { href, navigate } from '../../app/routes';
import { useToast } from '../../state/ToastContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { EmptyState, PageHeader, Skeleton, formatMs } from '../../ui/primitives';

function Kpi({ icon: Icon, label, value, sub }) {
  return (
    <div className="kpi">
      <Icon size={16} className="kpi-ico" />
      <div className="kpi-v mono">{value}</div>
      <div className="kpi-l">{label}</div>
      {sub && <div className="kpi-s">{sub}</div>}
    </div>
  );
}

export default function InsightsPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const [data, setData] = useState(null);

  useEffect(() => {
    fetchAnalyticsHistory()
      .then(setData)
      .catch((err) => toast.error(err, 'Could not load insights.'));
  }, [toast]);

  if (!data) {
    return (
      <div className="page">
        <PageHeader title="Insights" />
        <Skeleton lines={4} />
      </div>
    );
  }

  const agents = data.agent_breakdown || [];
  const maxLatency = Math.max(1, ...agents.map((a) => a.avg_latency_ms));
  const stages = data.stage_breakdown || [];
  const maxStageMs = Math.max(1, ...stages.map((s) => s.avg_ms));
  const reasons = data.feedback_reasons || [];
  const maxReasonCount = Math.max(1, ...reasons.map((r) => r.count));
  const totalTokens = (data.total_input_tokens || 0) + (data.total_output_tokens || 0);

  return (
    <div className="page">
      <PageHeader title="Insights" subtitle="Usage and latency for this workspace, read from the agent traces stored with every answer." />

      {data.total_queries === 0 ? (
        <EmptyState
          icon={Activity}
          title="No questions yet"
          action={
            <a className="btn btn-primary" href={href('/app/chat')}>
              Ask a question
            </a>
          }
        >
          Latency per agent and recent questions appear here after your first answer.
        </EmptyState>
      ) : (
        <>
          <div className="kpis">
            <Kpi icon={MessagesSquare} label="Questions" value={data.total_queries} sub={`${data.total_sessions} chats · avg ret ${formatMs(data.avg_retrieval_time * 1000)}`} />
            <Kpi
              icon={Clock}
              label="Avg. response"
              value={formatMs(data.avg_total_latency * 1000)}
              sub={
                data.p95_latency_ms
                  ? `p50 ${formatMs(data.p50_latency_ms)} · p95 ${formatMs(data.p95_latency_ms)}`
                  : undefined
              }
            />
            <Kpi
              icon={Cpu}
              label="Tokens & cost"
              value={totalTokens ? totalTokens.toLocaleString() : '0'}
              sub={`${data.total_input_tokens || 0} in · ${data.total_output_tokens || 0} out · $${(data.total_cost_usd || 0).toFixed(4)}`}
            />
            <Kpi
              icon={ThumbsUp}
              label="Rated helpful"
              value={data.feedback?.helpful + data.feedback?.not_helpful ? `${Math.round((100 * data.feedback.helpful) / (data.feedback.helpful + data.feedback.not_helpful))}%` : '–'}
              sub={`${data.feedback?.helpful ?? 0} up · ${data.feedback?.not_helpful ?? 0} down`}
            />
          </div>

          {stages.length > 0 && (
            <section className="card">
              <h2 className="lib-h">Pipeline stage latency</h2>
              <ul className="bars">
                {stages.map((s) => (
                  <li key={s.stage}>
                    <span className="bars-name mono">{s.stage.replace(/_ms$/, '')}</span>
                    <span className="bars-track">
                      <span style={{ width: `${Math.max(2, (s.avg_ms / maxStageMs) * 100)}%` }} />
                    </span>
                    <span className="mono bars-val">{formatMs(s.avg_ms)}</span>
                    <span className="muted small bars-runs">avg</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {reasons.length > 0 && (
            <section className="card">
              <h2 className="lib-h">
                <AlertCircle size={15} /> Reported failure modes
              </h2>
              <ul className="bars">
                {reasons.map((r) => (
                  <li key={r.reason}>
                    <span className="bars-name">{r.reason}</span>
                    <span className="bars-track">
                      <span style={{ width: `${Math.max(6, (r.count / maxReasonCount) * 100)}%` }} />
                    </span>
                    <span className="mono bars-val">{r.count}</span>
                    <span className="muted small bars-runs">reports</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <h2 className="lib-h">Average latency per agent</h2>
            <ul className="bars">
              {agents.map((a) => (
                <li key={a.agent}>
                  <span className="bars-name">{a.agent}</span>
                  <span className="bars-track">
                    <span style={{ width: `${Math.max(2, (a.avg_latency_ms / maxLatency) * 100)}%` }} />
                  </span>
                  <span className="mono bars-val">{formatMs(a.avg_latency_ms)}</span>
                  <span className="muted small bars-runs">{a.runs} runs</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <h2 className="lib-h">Recent questions</h2>
            <div className="table-wrap">
              <table className="data-table clickable">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>Retrieval</th>
                    <th>Generation</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.recent_queries || []).map((q) => (
                    <tr
                      key={q.id}
                      tabIndex={0}
                      onClick={() => {
                        ws.setActiveSessionId(q.session_id);
                        navigate('/app/chat');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          ws.setActiveSessionId(q.session_id);
                          navigate('/app/chat');
                        }
                      }}
                    >
                      <td>{q.question}</td>
                      <td className="mono">{formatMs(q.retrieval_time * 1000)}</td>
                      <td className="mono">{formatMs(q.generation_time * 1000)}</td>
                      <td className="muted">{new Date(q.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
