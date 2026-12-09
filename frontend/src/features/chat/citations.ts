import type { ChatMessage, Source } from '../../types';

const CITE_RE = /\[Source:\s*([^\]]+?)\s*\(Chunk\s*(\d+)\)\]/g;

const keyOf = (file: string, chunk: string | number): string => `${String(file).trim()}#${chunk}`;

/**
 * Replace "[Source: file (Chunk N)]" with numbered markdown links "[n](#cite-n)".
 * Numbers follow the order of `sources` (what the inspector lists), so chip n is source n.
 * Citations to chunks that were not retrieved get numbers after the retrieved ones.
 */
export function numberCitations(answer: string, sources: Source[] = []): string {
  const order = sources.map((s) => keyOf(s.source, s.chunk_index));
  return (answer || '').replace(CITE_RE, (_m, file: string, chunk: string) => {
    const key = keyOf(file, chunk);
    let idx = order.indexOf(key);
    if (idx === -1) {
      order.push(key);
      idx = order.length - 1;
    }
    return `[${idx + 1}](#cite-${idx + 1})`;
  });
}

export function plainAnswer(answer: string): string {
  return (answer || '').trim();
}

/** Export a chat as Markdown: each question, its answer, and a numbered source list. */
export function chatToMarkdown(title: string, messages: ChatMessage[]): string {
  const parts = [`# ${title || 'Research chat'}`, ''];
  for (const m of messages) {
    parts.push(`## ${m.question}`, '', m.answer.trim(), '');
    if (m.sources.length) {
      parts.push('**Sources**', '');
      m.sources.forEach((s, i) => parts.push(`${i + 1}. ${s.source}, chunk ${s.chunk_index} (${s.similarity}% match)`));
      parts.push('');
    }
  }
  return parts.join('\n');
}

const STOP = new Set(
  'what is are the a an and or in on at to for with of about its it my your his her their this that these those how why where who when which does do did can could should would vs'.split(
    ' ',
  ),
);

/** Meaningful words of a question, used to highlight matches inside passages. */
export function queryTerms(question: string): string[] {
  const seen = new Set<string>();
  for (const tok of (question || '').toLowerCase().match(/[a-z0-9][a-z0-9_-]{2,}/g) || []) {
    if (!STOP.has(tok)) seen.add(tok);
  }
  return [...seen];
}
