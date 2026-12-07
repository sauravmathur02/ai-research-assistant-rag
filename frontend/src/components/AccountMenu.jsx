import { useState } from 'react';
import { KeyRound, LogOut, Trash2, UserPlus, X } from 'lucide-react';
import { deleteAccount, getUserApiKey, logout, setUserApiKey } from '../api/client';

export default function AccountMenu({ user, quota, onSignedOut, onUpgrade }) {
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState(getUserApiKey());
  const [saved, setSaved] = useState(false);

  const used = quota?.daily_queries_used ?? 0;
  const limit = quota?.daily_queries_limit ?? 0;
  const hasKey = Boolean(getUserApiKey());

  return (
    <div className="account-menu">
      <button type="button" className="theme-toggle-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="account-dot" data-guest={user?.is_guest ? 'true' : 'false'} />
        <span>{user?.is_guest ? 'Guest' : user?.display_name || user?.email}</span>
        {!hasKey && limit > 0 && (
          <span className="badge badge-chunks">
            {used}/{limit}
          </span>
        )}
      </button>

      {open && (
        <div className="card account-panel" role="dialog" aria-label="Account">
          <div className="account-panel-head">
            <strong>{user?.is_guest ? 'Guest workspace' : user?.email}</strong>
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={14} />
            </button>
          </div>

          {user?.is_guest && (
            <>
              <p className="auth-hint">
                Your workspace expires {user.expires_at ? new Date(user.expires_at).toLocaleString() : 'soon'}. Create an account
                to keep it.
              </p>
              <button type="button" className="btn btn-primary auth-wide" onClick={onUpgrade}>
                <UserPlus size={14} /> Save workspace
              </button>
            </>
          )}

          <div className="account-section">
            <div className="account-label">
              <KeyRound size={13} /> Your own Gemini API key (optional)
            </div>
            <p className="auth-hint">
              It's kept in this browser tab only and sent with each request. With your own key there's no daily question limit.
            </p>
            <div className="auth-row">
              <input
                className="text-input"
                type="password"
                placeholder="AIza..."
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setSaved(false);
                }}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setUserApiKey(apiKey);
                  setSaved(true);
                }}
              >
                {saved ? 'Saved' : 'Save'}
              </button>
            </div>
          </div>

          <div className="auth-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                await logout();
                onSignedOut();
              }}
            >
              <LogOut size={14} /> Sign out
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                if (window.confirm('Delete this account and all of its documents, datasets, and chats?')) {
                  await deleteAccount();
                  onSignedOut();
                }
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
