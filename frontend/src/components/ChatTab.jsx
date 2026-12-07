import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  ExternalLink,
  GitBranch,
  Globe,
  Lightbulb,
  MessageSquare,
  Scale,
  Send,
  Trash2,
  User,
  Workflow,
} from 'lucide-react';
import MarkdownView from './MarkdownView';
import SourceCard from './SourceCard';
import SqlTable from './SqlTable';

function stripExt(name) {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

export default function ChatTab({
  documents,
  datasets,
  chunksCount,
  chatHistory,
  liveAnswer,
  processing,
  useMultiAgent,
  setUseMultiAgent,
  enableWebSearch,
  setEnableWebSearch,
  onSendMessage,
  onClearChat,
}) {
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const feedEndRef = useRef(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory.length, processing, liveAnswer?.text?.length, liveAnswer?.steps?.length]);

  const hasAnyKnowledge = chunksCount > 0 || (datasets?.length || 0) > 0 || enableWebSearch;

  if (!hasAnyKnowledge && chatHistory.length === 0) {
    return (
      <div className="card empty-state">
        <div className="empty-icon">
          <BookOpen size={24} />
        </div>
        <div className="empty-title">Knowledge base is empty</div>
        <div className="empty-desc">
          Upload documents or CSV/SQLite datasets in the <strong>Documents</strong> tab, or turn on
          Web Search below to ask live questions.
        </div>
        <label className="toggle-chip" style={{ marginTop: '0.6rem' }}>
          <input
            type="checkbox"
            checked={enableWebSearch}
            onChange={(e) => setEnableWebSearch(e.target.checked)}
          />
          <Globe size={14} />
          <span>Enable Web Search Mode</span>
        </label>
      </div>
    );
  }

  const docNames = documents.map((d) => stripExt(d.name));
  const exampleQuestions = [
    docNames[0] ? `Summarize ${docNames[0]}` : 'How many documents and datasets are stored in SQLite?',
    datasets?.[0]
      ? `Query ${datasets[0].table_name} and summarize top rows`
      : 'What are the key concepts in this document?',
    docNames.length >= 2
      ? `Compare ${docNames[0]} and ${docNames[1]}`
      : 'Show average retrieval and generation latency from SQL analytics',
    'Explain the methodology discussed in the documents',
  ];

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) {
      setError('Please enter a question.');
      return;
    }
    setError('');
    try {
      await onSendMessage(trimmed);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Failed to get response.');
    }
  }

  return (
    <div className="chat-shell">
      <div className="chat-toolbar">
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={useMultiAgent}
            onChange={(e) => setUseMultiAgent(e.target.checked)}
          />
          <Workflow size={14} />
          <span>LangGraph Multi-Agent</span>
        </label>

        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={enableWebSearch}
            onChange={(e) => setEnableWebSearch(e.target.checked)}
            disabled={!useMultiAgent}
          />
          <Globe size={14} />
          <span>Web Search Tool</span>
        </label>
      </div>

      <div className="chat-feed">
        {chatHistory.length === 0 ? (
          <div className="empty-state" style={{ margin: 'auto' }}>
            <div className="empty-icon">
              <MessageSquare size={24} />
            </div>
            <div className="empty-title">LangGraph Research Assistant Ready</div>
            <div className="empty-desc">
              Ask document questions, request multi-file comparisons, query uploaded CSV/SQLite
              tables, or enable Web Search for live augmentation.
            </div>
          </div>
        ) : (
          chatHistory.map((chat, idx) => (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="msg-row user">
                <div className="msg-avatar user">
                  <User size={16} />
                </div>
                <div className="msg-bubble">{chat.question}</div>
              </div>

              <div className="msg-row assistant">
                <div className="msg-avatar assistant">
                  <Bot size={16} />
                </div>
                <div className="msg-bubble">
                  <MarkdownView content={chat.answer} />

                  {chat.stats?.comparison_mode && (
                    <div className="banner banner-warn">
                      <Scale size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>Comparison mode was active for this query</span>
                    </div>
                  )}

                  {chat.agent_trace?.length > 0 && (
                    <details className="custom-details" style={{ marginTop: '0.75rem' }}>
                      <summary>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <GitBranch size={14} style={{ color: 'var(--accent)' }} />
                          Agent Plan & Execution Trace ({chat.agent_trace.length} steps)
                        </span>
                        <span className="badge badge-chunks">
                          {chat.stats?.intent || 'rag'}
                        </span>
                      </summary>
                      <div className="detail-body">
                        {chat.plan_steps?.length > 0 && (
                          <div style={{ marginBottom: '0.65rem' }}>
                            <strong style={{ fontSize: '0.74rem', textTransform: 'uppercase', color: 'var(--text-3)' }}>
                              Execution Plan
                            </strong>
                            <ol style={{ margin: '0.3rem 0 0', paddingLeft: '1.2rem' }}>
                              {chat.plan_steps.map((step, sIdx) => (
                                <li key={sIdx}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        )}
                        <div className="trace-list">
                          {chat.agent_trace.map((step, tIdx) => (
                            <div className="trace-item" key={tIdx}>
                              <div className="trace-item-head">
                                <strong>{step.agent}</strong>
                                <span className={`badge ${step.status === 'error' ? 'badge-pdf' : step.status === 'retry' ? 'badge-sql' : 'badge-txt'}`}>
                                  {step.status}
                                </span>
                                <span style={{ marginLeft: 'auto', fontSize: '0.72rem', color: 'var(--text-4)' }}>
                                  {step.latency_ms} ms
                                </span>
                              </div>
                              <div style={{ fontSize: '0.77rem', color: 'var(--text-3)' }}>{step.summary}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </details>
                  )}

                  {chat.sql_result && (
                    <div style={{ marginTop: '0.8rem' }}>
                      <SqlTable sqlResult={chat.sql_result} compact />
                    </div>
                  )}

                  {chat.web_results?.length > 0 && (
                    <div style={{ marginTop: '0.8rem' }}>
                      <div className="sources-hdr">
                        {chat.web_results.length} Web Sources Retrieved
                      </div>
                      <div className="file-list">
                        {chat.web_results.map((w, wIdx) => (
                          <a
                            key={wIdx}
                            href={w.url}
                            target="_blank"
                            rel="noreferrer"
                            className="web-card"
                          >
                            <div className="web-card-title">
                              <span>{w.title}</span>
                              <ExternalLink size={13} />
                            </div>
                            <div className="web-card-snippet">{w.snippet}</div>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {chat.sources?.length > 0 && (
                    <div>
                      <div className="sources-hdr">
                        {chat.sources.length} Source Chunks Retrieved
                      </div>
                      {chat.sources.map((src, sIdx) => (
                        <SourceCard
                          key={`${src.source}-${src.chunk_index}-${sIdx}`}
                          source={src}
                          showFullToggle
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))
        )}

        {processing && liveAnswer && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div className="msg-row user">
              <div className="msg-avatar user">
                <User size={16} />
              </div>
              <div className="msg-bubble">{liveAnswer.question}</div>
            </div>
            <div className="msg-row assistant">
              <div className="msg-avatar assistant">
                <Bot size={16} />
              </div>
              <div className="msg-bubble">
                <div className="live-steps">
                  {liveAnswer.steps.map((s, i) => (
                    <span key={i} className={`badge `} title={s.summary}>
                      {s.agent} · {s.latency_ms} ms
                    </span>
                  ))}
                  {!liveAnswer.text && <span className="spinner" style={{ color: 'var(--accent)' }} />}
                </div>
                {liveAnswer.text && <MarkdownView content={liveAnswer.text} />}
              </div>
            </div>
          </div>
        )}

        {processing && !liveAnswer && (
          <div className="msg-row assistant">
            <div className="msg-avatar assistant">
              <Bot size={16} />
            </div>
            <div className="msg-bubble" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="spinner" style={{ color: 'var(--accent)' }} />
              <span style={{ fontSize: '0.86rem', color: 'var(--text-3)' }}>
                {useMultiAgent
                  ? 'Running LangGraph multi-agent workflow…'
                  : 'Analyzing your documents and generating a response…'}
              </span>
            </div>
          </div>
        )}
        <div ref={feedEndRef} />
      </div>

      {chatHistory.length === 0 && (
        <div>
          <div
            style={{
              fontSize: '0.75rem',
              color: 'var(--text-3)',
              fontWeight: 600,
              marginBottom: '0.5rem',
            }}
          >
            Try asking:
          </div>
          <div className="sample-grid">
            {exampleQuestions.map((eq) => (
              <button
                type="button"
                className="sample-btn"
                key={eq}
                disabled={processing}
                onClick={() => setQuestion(eq)}
              >
                <Lightbulb size={15} style={{ color: 'var(--amber)', flexShrink: 0 }} />
                <span>{eq}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="banner banner-error" style={{ marginTop: 0 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      <form className="chat-input-bar" onSubmit={handleSubmit}>
        <input
          type="text"
          className="text-input"
          placeholder="Ask across documents, CSV/SQLite datasets, or the web…"
          value={question}
          disabled={processing}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={processing}>
          {processing ? <span className="spinner" /> : <Send size={15} />}
          Send
        </button>
      </form>

      {chatHistory.length > 0 && (
        <div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={processing}
            onClick={onClearChat}
          >
            <Trash2 size={14} /> Clear current view
          </button>
        </div>
      )}
    </div>
  );
}
