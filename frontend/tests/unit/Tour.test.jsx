import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Tour from '../../src/features/tour/Tour';

function mockTarget(tourName, rect) {
  const el = document.createElement('div');
  el.setAttribute('data-tour', tourName);
  el.getBoundingClientRect = () => ({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
    toJSON: () => ({}),
  });
  document.body.appendChild(el);
  return el;
}

describe('Tour', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    });
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('positions step 2 inside the viewport next to a full-height inspector', () => {
    mockTarget('composer', { left: 300, top: 810, width: 700, height: 60 });
    mockTarget('inspector', { left: 1060, top: 0, width: 380, height: 900 });
    mockTarget('explore', { left: 12, top: 150, width: 220, height: 36 });

    render(<Tour />);
    act(() => vi.advanceTimersByTime(1000));

    expect(screen.getByRole('dialog', { name: 'Tour step 1 of 3' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    const step2 = screen.getByRole('dialog', { name: 'Tour step 2 of 3' });
    const card = step2.querySelector('.tour-card');
    expect(card.style.bottom).toBe('');
    expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(12);
    expect(parseFloat(card.style.left)).toBeLessThan(1060);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog', { name: 'Tour step 3 of 3' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(localStorage.getItem('ara_tour_done')).toBe('1');
  });
});
