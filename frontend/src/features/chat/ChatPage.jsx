import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Download, Lightbulb, Microscope, Plus, Sparkles } from 'lucide-react';
import { href } from '../../app/routes';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { EmptyState, Skeleton } from '../../ui/primitives';
import Composer from './Composer';
import Inspector from './Inspector';
import MessageItem, { LiveMessage } from './MessageItem';
import QuotaCard from './QuotaCard';
import { chatToMarkdown } from './citations';
import { buildSuggestions } from './suggestions';
import { useChat } from './useChat';

export default function ChatPage() {
  const { user } = useAuth();
  const ws = useWorkspace();
  const toast = useToast();
  const [inspectorOpen, setInspectorOpen] = useState(false); // slide-over on narrow screens
  const [activeCite, setActiveCite] = useState(null);
  const composerRef = useRef(null);
  const endRef = useRef(null);

  const onError = useCallback((err, title) => toast.error(err, title), [toast]);
  const chat = useChat({
    sessionId: ws.activeSessionId,
    onSessionCreated: ws.setActiveSessionId,
    onTurnDone: ws.refresh,
    onError,
  });

  // "/" focuses the composer from anywhere on the page.
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        composerRef.current?.focus();
      }
      if (e.key === 'Escape') setInspectorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.messages.length, chat.live?.text?.length, chat.live?.steps?.length]);

  // A draft handed over from another page ("Ask about this document").
  const [initial, setInitial] = useState(null);
  useEffect(() => {
    if (ws.draft) {
      setInitial(ws.draft);
      ws.setDraft(null);
    }
  }, [ws]);

  const select = useCallback(
    (id) => {
      chat.setSelectedId(id);
      setActiveCite(null);
      setInspectorOpen(true);
    },
    [chat],
  );
  const cite = useCallback(
    (id, n) => {
      chat.setSelectedId(id);
      setActiveCite(n);
      setInspectorOpen(true);
    },
    [chat],
  );

  const running = chat.phase === 'running';
  const hasKnowledge = ws.chunksCount > 0 || ws.datasets.length > 0;
  const suggestions = buildSuggestions(ws.documents, ws.datasets);
  const session = ws.sessions.find((s) => s.id === ws.activeSessionId);

  function exportChat() {
    const md = chatToMarkdown(session?.title, chat.messages);
    const slug =
      (session?.title || 'research-chat')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'research-chat';
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  let body;
  if (!ws.loaded || chat.phase === 'loading') {
    body = (
      <div className="turns">
        <Skeleton lines={2} />
        <Skeleton lines={4} />
      </div>
    );
  } else if (chat.messages.length === 0 && !chat.live) {
    body = hasKnowledge ? (
      <div className="welcome">
        {user?.is_guest && (
          <div className="demo-pill">
            <Sparkles size={13} /> Demo Workspace · Pre-seeded corpus &amp; SQL benchmark
          </div>
        )}
        <h2>What would you like to know?</h2>
        <p className="muted">
          Your workspace has {ws.documents.length} document{ws.documents.length === 1 ? '' : 's'}
          {ws.datasets.length > 0 && ` and ${ws.datasets.length} dataset${ws.datasets.length === 1 ? '' : 's'}`}. Answers
          cite their sources, and the inspector shows how each one was produced.
        </p>
        {suggestions.length > 0 && (
          <div className="suggestions">
            {suggestions.map((s) => (
              <button key={s.text} type="button" className="suggestion" disabled={running} onClick={() => chat.send(s.text, s.options)}>
                <Lightbulb size={15} />
                <span>{s.text}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    ) : (
      <EmptyState
        icon={BookOpen}
        title="Your workspace is empty"
        action={
          <a className="btn btn-primary" href={href('/app/knowledge')}>
            <Plus size={15} /> Upload documents
          </a>
        }
      >
        Upload PDF, DOCX or TXT files to ask questions about them, or a CSV or SQLite file to query it in plain English.
      </EmptyState>
    );
  } else {
    body = (
      <div className="turns">
        {chat.messages.map((m, i) => (
          <MessageItem
            key={m.id}
            message={m}
            selected={!chat.live && chat.selected?.id === m.id}
            isLast={i === chat.messages.length - 1}
            busy={running}
            onSelect={select}
            onCite={cite}
            onRate={chat.rate}
            onRegenerate={chat.regenerate}
            onEdit={(msg) => {
              composerRef.current?.setText(msg.question);
              composerRef.current?.focus();
            }}
          />
        ))}
        {chat.live && <LiveMessage live={chat.live} />}
      </div>
    );
  }

  return (
    <div className="chat-page">
      <section className="chat-main">
        <header className="chat-head">
          <div className="chat-head-title">
            <h1>{session?.title || 'New chat'}</h1>
            <span className="muted small">Multi-agent research · answers stream as they are written</span>
          </div>
          <div className="row">
            {chat.messages.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={exportChat} title="Download this chat as Markdown">
                <Download size={14} /> Export
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm inspector-toggle" data-tour="inspector-toggle" onClick={() => setInspectorOpen(true)}>
              <Microscope size={14} /> Inspector
            </button>
          </div>
        </header>

        <div className="chat-scroll">
          {body}
          <div ref={endRef} />
        </div>

        {chat.blocked ? (
          <QuotaCard
            blocked={chat.blocked}
            onDismiss={chat.clearBlocked}
            onRetry={() => chat.send(chat.blocked.question, chat.blocked.options)}
          />
        ) : (
          <Composer ref={composerRef} running={running} onSend={chat.send} onStop={chat.stop} initial={initial} />
        )}
      </section>

      <aside className={`inspector ${inspectorOpen ? 'open' : ''}`} aria-label="Answer inspector" data-tour="inspector">
        <Inspector message={chat.selected} live={chat.live} activeCite={activeCite} onClose={() => setInspectorOpen(false)} />
      </aside>
      {inspectorOpen && <div className="sheet-backdrop" onClick={() => setInspectorOpen(false)} aria-hidden="true" />}
    </div>
  );
}
