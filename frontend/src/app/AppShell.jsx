import { useEffect, useState } from 'react';
import {
  BarChart3,
  Compass,
  FolderOpen,
  KeyRound,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Plus,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { getUserApiKey, setUserApiKey } from '../api/client';
import { useTheme } from '../hooks/useTheme';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { Logo } from '../ui/primitives';
import { href, navigate } from './routes';

const NAV = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'knowledge', label: 'Knowledge', icon: FolderOpen },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
];

function hoursLeft(expiresAt) {
  if (!expiresAt) return null;
  return Math.max(0, (new Date(expiresAt).getTime() - Date.now()) / 3600000);
}

function AccountPanel() {
  const { user, openAuth, signOut, deleteAccount } = useAuth();
  const { quota } = useWorkspace();
  const toast = useToast();
  const [theme, toggleTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(getUserApiKey());
  const usingOwnKey = Boolean(getUserApiKey());
  const used = quota?.daily_queries_used ?? 0;
  const limit = quota?.daily_queries_limit ?? 0;

  return (
    <div className="account">
      {!usingOwnKey && limit > 0 && (
        <div className="quota" title="Questions answered with the demo's shared Gemini key today">
          <div className="quota-row">
            <span>Questions today</span>
            <span className="mono">
              {used}/{limit}
            </span>
          </div>
          <div className="quota-track">
            <span style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} className={used >= limit ? 'full' : ''} />
          </div>
        </div>
      )}
      {usingOwnKey && <div className="muted small">Using your own Gemini key · no daily limit</div>}

      <div className="account-row">
        <span className="avatar" data-guest={user?.is_guest ? 'true' : 'false'}>
          {(user?.display_name || user?.email || 'G').slice(0, 1).toUpperCase()}
        </span>
        <div className="account-name">
          <strong>{user?.is_guest ? 'Guest' : user?.display_name || user?.email}</strong>
          <span className="muted small">{user?.is_guest ? 'Temporary workspace' : user?.email}</span>
        </div>
        <button type="button" className="icon-btn" aria-label="Account menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <MoreHorizontal size={16} />
        </button>
      </div>

      {user?.is_guest && (
        <button type="button" className="btn btn-primary btn-sm w-full" onClick={() => openAuth('register')}>
          Save this workspace
        </button>
      )}

      {open && (
        <div className="popover account-pop">
          <label className="field">
            <span>
              <KeyRound size={12} /> Your Gemini API key (optional)
            </span>
            <div className="row">
              <input className="text-input" type="password" placeholder="AIza…" value={key} onChange={(e) => setKey(e.target.value)} />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setUserApiKey(key);
                  toast.success(key ? 'Key saved for this tab.' : 'Key removed.');
                }}
              >
                Save
              </button>
            </div>
            <span className="muted small">Kept in this browser tab only. Removes the daily limit.</span>
          </label>
          <button type="button" className="menu-item" onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />} {theme === 'dark' ? 'Light' : 'Dark'} theme
          </button>
          <a className="menu-item" href={href('/about')}>
            How it's built
          </a>
          <button type="button" className="menu-item" onClick={signOut}>
            <LogOut size={14} /> Sign out
          </button>
          <button
            type="button"
            className="menu-item danger"
            onClick={async () => {
              if (window.confirm('Delete this workspace and all of its documents, datasets and chats?')) await deleteAccount();
            }}
          >
            <Trash2 size={14} /> Delete workspace
          </button>
        </div>
      )}
    </div>
  );
}

function ChatList({ onPick }) {
  const ws = useWorkspace();
  return (
    <div className="chats">
      <div className="chats-head">
        <span>Chats</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="New chat"
          title="New chat"
          onClick={() => {
            ws.setActiveSessionId(null);
            navigate('/app/chat');
            onPick();
          }}
        >
          <Plus size={15} />
        </button>
      </div>
      {ws.sessions.length === 0 && <div className="muted small chats-empty">Your chats will appear here.</div>}
      <ul>
        {ws.sessions.map((s) => (
          <li key={s.id} className={s.id === ws.activeSessionId ? 'active' : ''}>
            <button
              type="button"
              className="chat-link"
              onClick={() => {
                ws.setActiveSessionId(s.id);
                navigate('/app/chat');
                onPick();
              }}
            >
              {s.title}
            </button>
            <button type="button" className="icon-btn chat-del" aria-label={`Delete chat ${s.title}`} onClick={() => ws.removeSession(s.id)}>
              <X size={13} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AppShell({ section, children }) {
  const { user, openAuth } = useAuth();
  const ws = useWorkspace();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => setDrawer(false), [section]);

  const left = user?.is_guest ? hoursLeft(user.expires_at) : null;

  return (
    <div className="shell">
      <aside className={`nav ${drawer ? 'open' : ''}`}>
        <div className="nav-top">
          <a className="brand" href={href('/')}>
            <Logo size={18} />
            <span>Research Assistant</span>
          </a>
          <button type="button" className="icon-btn nav-close" aria-label="Close menu" onClick={() => setDrawer(false)}>
            <X size={16} />
          </button>
        </div>
        <nav className="nav-links" aria-label="Sections">
          {NAV.map((n) => (
            <a key={n.id} href={href(`/app/${n.id}`)} className={section === n.id ? 'active' : ''} aria-current={section === n.id ? 'page' : undefined}>
              <n.icon size={16} />
              <span>{n.label}</span>
              {n.id === 'knowledge' && ws.loaded && <span className="count">{ws.documents.length + ws.datasets.length}</span>}
            </a>
          ))}
        </nav>
        <ChatList onPick={() => setDrawer(false)} />
        <AccountPanel />
      </aside>
      {drawer && <div className="sheet-backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />}

      <div className="shell-main">
        <div className="topbar">
          <button type="button" className="icon-btn" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Menu size={18} />
          </button>
          <a className="brand" href={href('/')}>
            <Logo size={16} />
            <span>Research Assistant</span>
          </a>
        </div>
        {left != null && left < 12 && (
          <div className="expiry">
            This guest workspace expires in {left < 1 ? 'less than an hour' : `${Math.round(left)} h`}.
            <button type="button" className="link-btn" onClick={() => openAuth('register')}>
              Save it
            </button>
          </div>
        )}
        <main className="shell-content">{children}</main>
      </div>

      <nav className="bottom-nav" aria-label="Sections">
        {NAV.map((n) => (
          <a key={n.id} href={href(`/app/${n.id}`)} className={section === n.id ? 'active' : ''}>
            <n.icon size={18} />
            <span>{n.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
