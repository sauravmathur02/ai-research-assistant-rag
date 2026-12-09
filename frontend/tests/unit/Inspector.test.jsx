import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import Inspector from '../../src/features/chat/Inspector';

describe('Inspector', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('highlights matching query terms and renders page, section, and scores for sources', () => {
    const message = {
      id: 1,
      question: 'How does hybrid search combine pgvector?',
      standalone_query: 'How does hybrid search combine pgvector?',
      answer: 'Hybrid search combines dense vectors with FTS [Source: rag.pdf (Chunk 2)].',
      retrieval_time: 0.08,
      generation_time: 0.25,
      plan_steps: ['Retrieve chunks'],
      agent_trace: [{ agent: 'RAG Retriever', status: 'completed', latency_ms: 80 }],
      sources: [
        {
          source: 'rag.pdf',
          chunk_index: 2,
          page: 4,
          section: 'Retrieval Architecture',
          similarity: 91,
          rerank_score: 0.875,
          rrf_score: 0.032,
          content: 'Hybrid search merges pgvector cosine similarity with full-text ranking.',
        },
      ],
      sql_result: null,
      web_results: [],
      stats: {
        intent: 'rag',
        input_tokens: 180,
        output_tokens: 45,
        estimated_cost_usd: 0.0003,
        stage_timings_ms: { retrieve_ms: 80, synthesize_ms: 210 },
      },
      created_at: '2026-12-09T10:00:00Z',
      feedback: null,
    };

    const { container } = render(<Inspector message={message} live={null} activeCite={1} />);

    expect(screen.getByText('p.4')).toBeInTheDocument();
    expect(screen.getByText('Retrieval Architecture')).toBeInTheDocument();
    expect(screen.getByText('rerank 0.875')).toBeInTheDocument();
    expect(screen.getByText('rrf 0.032')).toBeInTheDocument();
    expect(screen.getByText(/180 in \/ 45 out tok/i)).toBeInTheDocument();
    const marked = [...container.querySelectorAll('mark')].map((el) => el.textContent.toLowerCase());
    expect(marked).toEqual(expect.arrayContaining(['hybrid', 'search', 'pgvector']));
  });
});
