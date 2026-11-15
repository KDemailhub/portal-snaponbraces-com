// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import PdfEmbed from './PdfEmbed';

const RealURL = globalThis.URL;

beforeEach(() => {
  class TestURL extends RealURL {
    static override createObjectURL() { return 'blob:rendered-pdf'; }
    static override revokeObjectURL() {}
  }
  vi.stubGlobal('URL', TestURL);
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    arrayBuffer: async () => new TextEncoder().encode('%PDF-test').buffer,
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PdfEmbed local file previews', () => {
  it('renders a newly selected blob: PDF instead of treating it as missing', async () => {
    const { container } = render(<PdfEmbed src="blob:selected-pdf" title="Model Analysis" />);

    await waitFor(() => {
      expect(container.querySelector('iframe')?.getAttribute('src')).toBe('blob:rendered-pdf');
    });
    expect(container.textContent).not.toContain('No PDF uploaded yet');
  });
});
