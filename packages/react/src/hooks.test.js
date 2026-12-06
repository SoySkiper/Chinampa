import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDock } from './hooks.js';
import { Catch, cleanup, render } from './testing.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useDock', () => {
  it('fuera de un `<Dock>` lanza', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    function Fuera() {
      useDock();
      return null;
    }

    render(h(Catch, { onError }, h(Fuera)));

    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(onError.mock.calls[0][0].message).toContain('useDock');
  });
});
