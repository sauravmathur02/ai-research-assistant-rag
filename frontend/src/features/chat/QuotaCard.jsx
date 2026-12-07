import { useState } from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';
import { getUserApiKey, setUserApiKey } from '../../api/client';

const TITLES = {
  daily_queries: 'You have used today’s demo questions',
  global_llm: 'The demo’s shared AI budget is used up for today',
  llm_quota: 'The AI provider is rate-limiting the demo',
  rpm: 'Too many requests in a minute',
};

/** Shown in place of the composer when a quota or rate limit stops a question. */
export default function QuotaCard({ blocked, onRetry, onDismiss }) {
  const [key, setKey] = useState(getUserApiKey());
  const temporary = blocked.kind === 'rpm' || blocked.kind === 'llm_quota';

  return (
    <div className="quota-card" role="alert">
      <div className="quota-title">{TITLES[blocked.kind] || 'Limit reached'}</div>
      <p className="muted small">{blocked.message}</p>
      {temporary ? (
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            Try again
          </button>
          <button type="button" className="btn btn-secondary" onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      ) : (
        <>
          <p className="small">
            You can keep going with your own free Gemini API key. It stays in this browser tab and is sent only with your
            requests.{' '}
            <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">
              Get a key <ExternalLink size={11} />
            </a>
          </p>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              setUserApiKey(key);
              onRetry();
            }}
          >
            <KeyRound size={15} className="muted" />
            <input className="text-input" type="password" placeholder="AIza…" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Gemini API key" />
            <button type="submit" className="btn btn-primary" disabled={key.trim().length < 20}>
              Save and retry
            </button>
            <button type="button" className="btn btn-secondary" onClick={onDismiss}>
              Later
            </button>
          </form>
        </>
      )}
    </div>
  );
}
