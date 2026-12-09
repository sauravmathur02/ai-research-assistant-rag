import { chatToMarkdown, numberCitations, queryTerms } from '../../src/features/chat/citations';
import type { ChatMessage, Source } from '../../src/types';

const src = (source: string, chunk_index: number): Source => ({ source, chunk_index, content: 'x', similarity: 80 });

describe('numberCitations', () => {
  it('numbers citations by their position in the source list', () => {
    const answer = 'A [Source: b.txt (Chunk 2)] and B [Source: a.txt (Chunk 0)].';
    expect(numberCitations(answer, [src('a.txt', 0), src('b.txt', 2)])).toBe('A [2](#cite-2) and B [1](#cite-1).');
  });

  it('gives unretrieved citations numbers after the retrieved ones, reusing repeats', () => {
    const answer = '[Source: x.txt (Chunk 9)] [Source: x.txt (Chunk 9)] [Source: a.txt (Chunk 0)]';
    expect(numberCitations(answer, [src('a.txt', 0)])).toBe('[2](#cite-2) [2](#cite-2) [1](#cite-1)');
  });

  it('tolerates spacing variants and leaves other links alone', () => {
    expect(numberCitations('[Source:  a.txt  (Chunk  3)] [Web: t](https://e.com)')).toBe('[1](#cite-1) [Web: t](https://e.com)');
    expect(numberCitations('')).toBe('');
  });
});

describe('queryTerms', () => {
  it('drops stop words, short tokens and duplicates', () => {
    expect(queryTerms('What is the HNSW recall of pgvector vs HNSW?')).toEqual(['hnsw', 'recall', 'pgvector']);
  });
});

describe('chatToMarkdown', () => {
  it('writes questions, answers and numbered sources', () => {
    const m = { question: 'Q1', answer: 'A1 ', sources: [src('a.txt', 1)] } as unknown as ChatMessage;
    const md = chatToMarkdown('My chat', [m]);
    expect(md).toContain('# My chat');
    expect(md).toContain('## Q1\n\nA1\n');
    expect(md).toContain('1. a.txt, chunk 1 (80% match)');
  });
});
