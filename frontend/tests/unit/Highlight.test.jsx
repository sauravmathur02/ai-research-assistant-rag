import { render } from '@testing-library/react';
import Highlight from '../../src/ui/Highlight';

describe('Highlight', () => {
  it('marks whole-word, case-insensitive matches including suffixes', () => {
    const { container } = render(<Highlight text="Indexes and HNSW index scans" terms={['index', 'hnsw']} />);
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['Indexes', 'HNSW', 'index']);
  });

  it('escapes regex characters and renders plain text without terms', () => {
    const { container } = render(<Highlight text="a+b (c)" terms={['a+b']} />);
    expect(container.querySelectorAll('mark')).toHaveLength(1);
    expect(render(<Highlight text="plain" terms={[]} />).container.textContent).toBe('plain');
  });
});
