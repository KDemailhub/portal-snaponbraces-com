import { describe, expect, it } from 'vitest';
import { preferredEntityEmailRoute } from './recipient-resolution';

describe('linked record email routing', () => {
  it.each(['doctor', 'clinic', 'lab'])('uses the %s login route instead of the record address', () => {
    expect(preferredEntityEmailRoute(['Person@Example.com'], 'record@example.com')).toEqual([
      'person@example.com',
    ]);
  });

  it.each(['doctor', 'clinic', 'lab'])('uses the %s record address when no usable login email exists', () => {
    expect(preferredEntityEmailRoute([null, '  '], 'Record@Example.com')).toEqual([
      'record@example.com',
    ]);
  });

  it('deduplicates multiple login links without adding the fallback route', () => {
    expect(
      preferredEntityEmailRoute(
        ['doctor@example.com', 'DOCTOR@example.com', 'assistant@example.com'],
        'record@example.com',
      ),
    ).toEqual(['doctor@example.com', 'assistant@example.com']);
  });

  it('returns no route only when neither a login email nor record address exists', () => {
    expect(preferredEntityEmailRoute([], null)).toEqual([]);
  });
});