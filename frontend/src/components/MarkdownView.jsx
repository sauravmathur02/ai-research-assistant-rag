import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Markdown renderer. Links of the form "#cite-N" render as clickable citation chips. */
export default function MarkdownView({ content, onCite }) {
  const components = useMemo(
    () => ({
      a({ href = '', children }) {
        if (href.startsWith('#cite-')) {
          const n = Number(href.slice(6));
          return (
            <button type="button" className="cite-chip" onClick={() => onCite?.(n)} aria-label={`Show source ${n}`}>
              {n}
            </button>
          );
        }
        return (
          <a href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        );
      },
    }),
    [onCite],
  );
  return (
    <div className="md-body">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content || ''}
      </ReactMarkdown>
    </div>
  );
}
