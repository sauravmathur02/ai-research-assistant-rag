import { buildSuggestions, groupByDate, stageLabel } from '../../src/features/chat/suggestions';
import type { AgentStep, Dataset, DocumentItem } from '../../src/types';

const doc = (name: string): DocumentItem => ({ name, chunks: 1, size_bytes: 10 });
const ds = (table_name: string): Dataset => ({ table_name, source_name: 'x.csv', row_count: 1, columns: [], uploaded_at: '' });
const step = (agent: string, status = 'completed'): AgentStep => ({ agent, status, latency_ms: 1 });

describe('buildSuggestions', () => {
  it('uses curated questions for the sample workspace', () => {
    const docs = ['rag_overview.txt', 'vector_databases.txt', 'llm_agents.txt'].map(doc);
    const out = buildSuggestions(docs, [ds('ds_model_benchmarks')]);
    expect(out).toHaveLength(4);
    expect(out[1].options?.compare).toBe(true);
  });

  it('builds questions from the user’s own files', () => {
    const out = buildSuggestions([doc('resume.pdf'), doc('job.docx')], [ds('ds_sales')]).map((s) => s.text);
    expect(out).toEqual([
      'Summarize the key points of resume',
      'Compare resume and job',
      'Show the top 5 rows of ds_sales',
      'What topics do my documents cover?',
    ]);
  });

  it('returns nothing for an empty workspace', () => {
    expect(buildSuggestions([], [])).toEqual([]);
  });
});

describe('stageLabel', () => {
  it('follows the pipeline', () => {
    expect(stageLabel([], false)).toBe('Planning');
    expect(stageLabel([step('Planner')], false)).toBe('Gathering evidence');
    expect(stageLabel([step('Planner'), step('RAG Retriever')], true)).toBe('Writing the answer');
    expect(stageLabel([step('Synthesizer')], true)).toBe('Verifying');
    expect(stageLabel([step('Verifier', 'retry')], true)).toBe('Searching the web');
  });
});

describe('groupByDate', () => {
  it('buckets by calendar day and drops empty groups', () => {
    const now = new Date('2026-12-08T15:00:00');
    const at = (iso: string) => ({ updated_at: iso });
    const groups = groupByDate([at('2026-12-08T09:00:00'), at('2026-12-07T23:00:00'), at('2026-12-03T10:00:00'), at('2026-10-01T10:00:00')], now);
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Today', 1],
      ['Yesterday', 1],
      ['Previous 7 days', 1],
      ['Older', 1],
    ]);
    expect(groupByDate([at('2026-12-08T09:00:00')], now).map((g) => g.label)).toEqual(['Today']);
  });
});
