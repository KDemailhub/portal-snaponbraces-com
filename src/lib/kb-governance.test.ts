import { describe, expect, it } from 'vitest';
import { kbIsLive, kbReviewWarning, kbUseLabel, kbStateLabel } from '@/lib/kb-governance';

const base = {
  publication_state: 'published',
  status: 'ready',
  archived_at: null,
  superseded_by: null,
  effective_from: '2020-01-01',
};

describe('kbIsLive — only governed content may answer', () => {
  it('accepts a published, indexed, effective document', () => {
    expect(kbIsLive(base)).toBe(true);
  });

  it('refuses a draft, however well indexed', () => {
    expect(kbIsLive({ ...base, publication_state: 'draft' })).toBe(false);
    expect(kbIsLive({ ...base, publication_state: 'submitted' })).toBe(false);
    expect(kbIsLive({ ...base, publication_state: 'approved' })).toBe(false);
  });

  it('refuses unindexed, archived or superseded content', () => {
    expect(kbIsLive({ ...base, status: 'pending' })).toBe(false);
    expect(kbIsLive({ ...base, archived_at: '2026-01-01T00:00:00Z' })).toBe(false);
    expect(kbIsLive({ ...base, superseded_by: 'some-id' })).toBe(false);
  });

  it('refuses content that is not yet effective', () => {
    expect(kbIsLive({ ...base, effective_from: '2999-01-01' })).toBe(false);
  });
});

describe('kbReviewWarning', () => {
  it('stays silent without a review date or when far away', () => {
    expect(kbReviewWarning(null)).toBeNull();
    expect(kbReviewWarning('2999-01-01')).toBeNull();
  });

  it('warns when overdue', () => {
    expect(kbReviewWarning('2020-01-01')).toMatch(/overdue/i);
  });
});

describe('labels', () => {
  it('names uses and states in plain words', () => {
    expect(kbUseLabel('reference_answer')).toBe('Knowledge answers');
    expect(kbUseLabel('clinical_reference')).toBe('Clinical references');
    expect(kbStateLabel('published')).toBe('Published');
    expect(kbStateLabel(undefined)).toBe('Draft');
  });
});
