import { SAMPLE_FILES } from '../../content/projectFacts';
import type { AgentStep, Dataset, DocumentItem, SendOptions } from '../../types';

export interface Suggestion {
  text: string;
  options?: SendOptions;
}

const SAMPLE_SUGGESTIONS: Suggestion[] = [
  { text: 'How does hybrid retrieval avoid missing exact terms?' },
  { text: 'Compare pgvector and ChromaDB for a multi-tenant app', options: { compare: true } },
  { text: 'Which open-weight models in model_benchmarks have the largest context window?' },
  { text: 'When does the verifier decide to search the web?' },
];

export function stripExt(name = ''): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

/** Suggested first questions, built from what is actually in the workspace. */
export function buildSuggestions(documents: DocumentItem[] = [], datasets: Dataset[] = []): Suggestion[] {
  const names = documents.map((d) => d.name);
  const tables = datasets.map((d) => d.table_name);
  const hasSamples = SAMPLE_FILES.every((f) => names.includes(f) || tables.includes(`ds_${stripExt(f)}`));
  if (hasSamples) return SAMPLE_SUGGESTIONS;

  const out: Suggestion[] = [];
  if (names[0]) out.push({ text: `Summarize the key points of ${stripExt(names[0])}` });
  if (names.length >= 2) {
    out.push({ text: `Compare ${stripExt(names[0])} and ${stripExt(names[1])}`, options: { compare: true } });
  }
  if (tables[0]) out.push({ text: `Show the top 5 rows of ${tables[0]}` });
  if (names.length) out.push({ text: 'What topics do my documents cover?' });
  return out.slice(0, 4);
}

const NEXT_STAGE: Record<string, string> = {
  Planner: 'Gathering evidence',
  'RAG Retriever': 'Writing the answer',
  'SQL Analyst': 'Writing the answer',
  'Web Researcher': 'Writing the answer',
  Synthesizer: 'Verifying',
  Verifier: 'Finishing',
};

/** Label for what the pipeline is doing right now, given completed steps. */
export function stageLabel(steps: AgentStep[], hasText: boolean): string {
  if (!steps.length) return 'Planning';
  const last = steps[steps.length - 1];
  if (last.status === 'retry') return 'Searching the web';
  if (hasText && last.agent !== 'Synthesizer') return 'Writing the answer';
  return NEXT_STAGE[last.agent] || 'Working';
}

export type SessionGroup<T> = { label: string; items: T[] };

/** Group sessions into Today / Yesterday / Previous 7 days / Older by updated_at. */
export function groupByDate<T extends { updated_at: string }>(items: T[], now: Date = new Date()): SessionGroup<T>[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86400000;
  const buckets: SessionGroup<T>[] = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous 7 days', items: [] },
    { label: 'Older', items: [] },
  ];
  for (const item of items) {
    const t = new Date(item.updated_at).getTime();
    if (t >= startOfToday) buckets[0].items.push(item);
    else if (t >= startOfToday - day) buckets[1].items.push(item);
    else if (t >= startOfToday - 7 * day) buckets[2].items.push(item);
    else buckets[3].items.push(item);
  }
  return buckets.filter((b) => b.items.length);
}
