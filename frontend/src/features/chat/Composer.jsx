import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Globe, Scale, Send, Settings2, Square } from 'lucide-react';
import { Toggle } from '../../ui/primitives';

/** Message input with mode toggles. Enter sends, Shift+Enter adds a new line, "/" focuses it. */
const Composer = forwardRef(function Composer({ running, onSend, onStop, initial }, ref) {
  const [text, setText] = useState('');
  const [compare, setCompare] = useState(false);
  const [web, setWeb] = useState(false);
  const [singlePass, setSinglePass] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const inputRef = useRef(null);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus(), setText }), []);

  useEffect(() => {
    if (!initial) return;
    setText(initial.text);
    if (initial.options?.compare) setCompare(true);
    inputRef.current?.focus();
  }, [initial]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  async function submit() {
    const q = text.trim();
    if (!q || running) return;
    setText('');
    const ok = await onSend(q, { compare, web, singlePass });
    if (!ok) setText(q); // keep the question if it failed
  }

  return (
    <div className="composer">
      <div className="composer-box" data-tour="composer">
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          maxLength={2000}
          placeholder="Ask about your documents or datasets…"
          aria-label="Your question"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {running ? (
          <button type="button" className="send-btn stop" onClick={onStop} aria-label="Stop generating">
            <Square size={14} />
          </button>
        ) : (
          <button type="button" className="send-btn" onClick={submit} disabled={!text.trim()} aria-label="Send">
            <Send size={15} />
          </button>
        )}
      </div>
      <div className="composer-opts">
        <Toggle checked={compare} onChange={setCompare} icon={Scale} label="Compare documents" hint="Forces a side-by-side comparison table across documents" disabled={singlePass} />
        <Toggle checked={web} onChange={setWeb} icon={Globe} label="Web search" hint="Lets the agents search the web when your documents are not enough" disabled={singlePass} />
        <div className="opts-more">
          <button type="button" className="icon-btn" aria-label="More options" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
            <Settings2 size={15} />
          </button>
          {showSettings && (
            <div className="popover">
              <Toggle checked={singlePass} onChange={setSinglePass} label="Single-pass RAG (no agents)" />
              <p className="muted small">Skips the LangGraph planner and answers with one retrieval + generation step.</p>
            </div>
          )}
        </div>
        <span className="spacer" />
        <span className="muted small kbd-hint">
          <kbd>Enter</kbd> send · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line
        </span>
      </div>
    </div>
  );
});

export default Composer;
