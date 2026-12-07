const CITE_RE = /\[Source:\s*([^\]]+?)\s*\(Chunk\s*(\d+)\)\]/g;

const keyOf = (file, chunk) => `${String(file).trim()}#${chunk}`;

/**
 * Replace "[Source: file (Chunk N)]" with numbered markdown links "[n](#cite-n)".
 * Numbers follow the order of `sources` (what the inspector lists), so chip n is source n.
 * Citations to chunks that were not retrieved get numbers after the retrieved ones.
 */
export function numberCitations(answer, sources = []) {
  const order = sources.map((s) => keyOf(s.source, s.chunk_index));
  const text = (answer || '').replace(CITE_RE, (_m, file, chunk) => {
    const key = keyOf(file, chunk);
    let idx = order.indexOf(key);
    if (idx === -1) {
      order.push(key);
      idx = order.length - 1;
    }
    return `[${idx + 1}](#cite-${idx + 1})`;
  });
  return text;
}

/** Plain-text version for copying: keeps "[Source: …]" readable. */
export function plainAnswer(answer) {
  return (answer || '').trim();
}
