import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

const DONE_KEY = 'ara_tour_done';

const STEPS = [
  {
    target: 'composer',
    title: 'Ask a question',
    text: 'Pick a suggestion or type your own. The answer streams in while you watch each agent step finish.',
  },
  {
    target: ['inspector', 'inspector-toggle'],
    title: 'See how it was answered',
    text: 'The Inspector shows each agent’s latency, the rewritten query, the sources with their scores, and any SQL. Click a numbered citation to jump to its passage.',
  },
  {
    target: 'explore',
    title: 'Query your data directly',
    text: 'Explore compares hybrid, semantic and keyword search, and runs read-only SQL on your datasets without the language model.',
  },
];

function findTarget(target) {
  const names = Array.isArray(target) ? target : [target];
  for (const name of names) {
    for (const el of document.querySelectorAll(`[data-tour="${name}"]`)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth) return r;
    }
  }
  return null;
}

/** Three-step coach marks, shown once per browser on the first visit to chat. */
export default function Tour() {
  const [step, setStep] = useState(() => (localStorage.getItem(DONE_KEY) ? -1 : null));
  const [rect, setRect] = useState(null);

  useEffect(() => {
    if (step !== null) return undefined;
    const t = setTimeout(() => setStep(0), 900); // let the layout settle first
    return () => clearTimeout(t);
  }, [step]);

  const measure = useCallback(() => {
    if (step == null || step < 0) return;
    setRect(findTarget(STEPS[step].target));
  }, [step]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  const finish = useCallback(() => {
    localStorage.setItem(DONE_KEY, '1');
    setStep(-1);
  }, []);

  useEffect(() => {
    if (step == null || step < 0) return undefined;
    const onKey = (e) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, finish]);

  if (step == null || step < 0) return null;
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  const pad = 6;
  const margin = 12;
  const cardW = Math.min(320, window.innerWidth - margin * 2);
  const estH = 190;
  let style = { left: margin, top: margin, width: cardW };
  let ringStyle = null;
  if (rect) {
    const rLeft = Math.max(3, rect.left - pad);
    const rTop = Math.max(3, rect.top - pad);
    const rRight = Math.min(window.innerWidth - 3, rect.right + pad);
    const rBottom = Math.min(window.innerHeight - 3, rect.bottom + pad);
    ringStyle = {
      left: rLeft,
      top: rTop,
      width: Math.max(0, rRight - rLeft),
      height: Math.max(0, rBottom - rTop),
    };

    const clampLeft = (x) => Math.min(Math.max(margin, x), window.innerWidth - cardW - margin);
    const clampTop = (y) => Math.min(Math.max(margin, y), window.innerHeight - estH - margin);
    const canBelow = rect.bottom + margin + estH <= window.innerHeight;
    const canAbove = rect.top - margin - estH >= 0;
    const canLeft = rect.left - margin - cardW >= 0;
    const canRight = rect.right + margin + cardW <= window.innerWidth;

    if (canBelow) {
      style = { left: clampLeft(rect.left + rect.width / 2 - cardW / 2), top: rect.bottom + margin, width: cardW };
    } else if (canAbove) {
      style = {
        left: clampLeft(rect.left + rect.width / 2 - cardW / 2),
        bottom: window.innerHeight - rect.top + margin,
        width: cardW,
      };
    } else if (canLeft) {
      style = { left: rect.left - cardW - margin, top: clampTop(rect.top + 24), width: cardW };
    } else if (canRight) {
      style = { left: rect.right + margin, top: clampTop(rect.top + 24), width: cardW };
    } else {
      style = { left: clampLeft(rect.left + 16), top: clampTop(rect.top + 24), width: cardW };
    }
  }

  return (
    <div className="tour" role="dialog" aria-label={`Tour step ${step + 1} of ${STEPS.length}`}>
      {ringStyle && <div className="tour-ring" style={ringStyle} />}
      <div className="tour-card" style={style}>
        <div className="muted small mono">
          {step + 1} / {STEPS.length}
        </div>
        <strong>{s.title}</strong>
        <p>{s.text}</p>
        <div className="row">
          <button type="button" className="link-btn" onClick={finish}>
            Skip
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-primary btn-sm" onClick={() => (last ? finish() : setStep(step + 1))}>
            {last ? 'Got it' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
