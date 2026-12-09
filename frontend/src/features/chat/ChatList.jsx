import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Search, X } from 'lucide-react';
import { navigate } from '../../app/routes';
import { useWorkspace } from '../../state/WorkspaceContext';
import { groupByDate } from './suggestions';

function ChatRow({ session, active, onOpen }) {
  const ws = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);

  async function save() {
    setEditing(false);
    if (title.trim() && title.trim() !== session.title) await ws.renameSession(session.id, title.trim());
    else setTitle(session.title);
  }

  if (editing) {
    return (
      <li className="active">
        <form
          className="chat-rename"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            autoFocus
            value={title}
            maxLength={120}
            aria-label="Chat title"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setTitle(session.title);
                setEditing(false);
              }
            }}
          />
          <button type="submit" className="icon-btn" aria-label="Save title">
            <Check size={13} />
          </button>
        </form>
      </li>
    );
  }

  return (
    <li className={active ? 'active' : ''}>
      <button type="button" className="chat-link" onClick={onOpen} onDoubleClick={() => setEditing(true)} title={session.title}>
        {session.title}
      </button>
      <button type="button" className="icon-btn chat-act" aria-label={`Rename chat ${session.title}`} onClick={() => setEditing(true)}>
        <Pencil size={12} />
      </button>
      <button type="button" className="icon-btn chat-act" aria-label={`Delete chat ${session.title}`} onClick={() => ws.removeSession(session.id)}>
        <X size={13} />
      </button>
    </li>
  );
}

export default function ChatList({ onPick }) {
  const ws = useWorkspace();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = needle ? ws.sessions.filter((s) => s.title.toLowerCase().includes(needle)) : ws.sessions;
    return groupByDate(filtered);
  }, [ws.sessions, q]);

  const open = (id) => {
    ws.setActiveSessionId(id);
    navigate('/app/chat');
    onPick();
  };

  return (
    <div className="chats">
      <div className="chats-head">
        <span>Chats</span>
        <button type="button" className="icon-btn" aria-label="New chat" title="New chat" onClick={() => open(null)}>
          <Plus size={15} />
        </button>
      </div>
      {ws.sessions.length > 4 && (
        <label className="chats-search">
          <Search size={13} />
          <input value={q} placeholder="Search chats" aria-label="Search chats" onChange={(e) => setQ(e.target.value)} />
        </label>
      )}
      {ws.sessions.length === 0 && <div className="muted small chats-empty">Your chats will appear here.</div>}
      {ws.sessions.length > 0 && groups.length === 0 && <div className="muted small chats-empty">No chats match “{q}”.</div>}
      <div className="chats-scroll">
        {groups.map((g) => (
          <div key={g.label} className="chats-group">
            <div className="chats-group-lbl">{g.label}</div>
            <ul>
              {g.items.map((s) => (
                <ChatRow key={s.id} session={s} active={s.id === ws.activeSessionId} onOpen={() => open(s.id)} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
