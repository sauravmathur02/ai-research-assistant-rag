import { Fragment, useMemo } from 'react';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Wrap whole-word, case-insensitive matches of `terms` in <mark>. */
export default function Highlight({ text = '', terms = [] }) {
  const parts = useMemo(() => {
    const clean = terms.filter((t) => t && t.length > 1);
    if (!clean.length) return [text];
    const re = new RegExp(`\\b(${clean.map(escape).join('|')})\\w*`, 'gi');
    const out = [];
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push(text.slice(last, m.index));
      out.push(<mark key={m.index}>{m[0]}</mark>);
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }, [text, terms]);
  return parts.map((p, i) => <Fragment key={i}>{p}</Fragment>);
}
