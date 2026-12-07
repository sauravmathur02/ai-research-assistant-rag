import { useEffect, useState } from 'react';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { href } from '../../app/routes';
import { PROJECT } from '../../content/projectFacts';
import { useServerStatus } from '../../hooks/useServerStatus';
import { Logo } from '../../ui/primitives';

function useElapsed(startedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function WakeUpScreen({ onCancel }) {
  const { status, startedAt, retry } = useServerStatus();
  const elapsed = useElapsed(startedAt);
  const down = status === 'down';

  return (
    <div className="wake" role="status" aria-live="polite">
      <div className="wake-card">
        <Logo size={26} />
        {down ? (
          <>
            <h2>The demo server is not responding</h2>
            <p className="muted">
              It may be redeploying. Try again in a minute, or read how the project is built in the meantime.
            </p>
            <div className="row-center">
              <button type="button" className="btn btn-primary" onClick={retry}>
                <RotateCw size={15} /> Try again
              </button>
              <a className="btn btn-secondary" href={PROJECT.githubUrl} target="_blank" rel="noreferrer">
                View on GitHub
              </a>
            </div>
          </>
        ) : (
          <>
            <h2>{status === 'checking' ? 'Connecting to the demo server…' : 'Waking up the demo server…'}</h2>
            <p className="muted">
              Free hosting puts the server to sleep when nobody is using it. Waking it takes up to a minute. This page
              continues on its own.
            </p>
            <div className="progress" aria-hidden="true">
              <div className="progress-bar" />
            </div>
            <div className="wake-time mono">{elapsed}</div>
            <a className="link-btn" href={href('/about')}>
              Meanwhile, read how it's built →
            </a>
          </>
        )}
        {onCancel && (
          <button type="button" className="link-btn" onClick={onCancel}>
            <ArrowLeft size={13} /> Back
          </button>
        )}
      </div>
    </div>
  );
}
