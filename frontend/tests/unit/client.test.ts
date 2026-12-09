import { ApiError, parseSseBlock } from '../../src/api/client';

describe('parseSseBlock', () => {
  it('parses event name and JSON data', () => {
    expect(parseSseBlock('event: token\ndata: {"type":"token","text":"Hi"}')).toEqual({
      event: 'token',
      data: { type: 'token', text: 'Hi' },
    });
  });

  it('ignores keep-alive comments', () => {
    expect(parseSseBlock(': keep-alive')).toBeNull();
  });
});

describe('ApiError', () => {
  it('exposes the quota kind and request id from the body', () => {
    const err = new ApiError('limit', 429, { detail: 'limit', kind: 'daily_queries', request_id: 'abc' });
    expect(err.kind).toBe('daily_queries');
    expect(err.requestId).toBe('abc');
    expect(new ApiError('x', 500, null, 'hdr').requestId).toBe('hdr');
  });
});
