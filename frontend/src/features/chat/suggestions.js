import { SAMPLE_FILES } from '../../content/projectFacts';
import { stripExt } from '../../ui/primitives';

const SAMPLE_SUGGESTIONS = [
  { text: 'How does hybrid retrieval avoid missing exact terms?' },
  { text: 'Compare pgvector and ChromaDB for a multi-tenant app', options: { compare: true } },
  { text: 'Which open-weight models in model_benchmarks have the largest context window?' },
  { text: 'When does the verifier decide to search the web?' },
];

/** Suggested first questions, built from what is actually in the workspace. */
export function buildSuggestions(documents = [], datasets = []) {
  const names = documents.map((d) => d.name);
  const tables = datasets.map((d) => d.table_name);
  const hasSamples = SAMPLE_FILES.every((f) => names.includes(f) || tables.includes(`ds_${stripExt(f)}`));
  if (hasSamples) return SAMPLE_SUGGESTIONS;

  const out = [];
  if (names[0]) out.push({ text: `Summarize the key points of ${stripExt(names[0])}` });
  if (names.length >= 2) {
    out.push({ text: `Compare ${stripExt(names[0])} and ${stripExt(names[1])}`, options: { compare: true } });
  }
  if (tables[0]) out.push({ text: `Show the top 5 rows of ${tables[0]}` });
  if (names.length) out.push({ text: 'What topics do my documents cover?' });
  return out.slice(0, 4);
}

const NEXT_STAGE = {
  Planner: 'Gathering evidence',
  'RAG Retriever': 'Writing the answer',
  'SQL Analyst': 'Writing the answer',
  'Web Researcher': 'Writing the answer',
  Synthesizer: 'Verifying',
  Verifier: 'Finishing',
};

/** Label for what the pipeline is doing right now, given completed steps. */
export function stageLabel(steps, hasText) {
  if (!steps.length) return 'Planning';
  const last = steps[steps.length - 1];
  if (last.status === 'retry') return 'Searching the web';
  if (hasText && last.agent !== 'Synthesizer') return 'Writing the answer';
  return NEXT_STAGE[last.agent] || 'Working';
}
