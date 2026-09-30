import { describe, it, expect } from 'vitest';
import { matchProjectsInText } from '../project-name-match';

const C = [
  { id: '8', patient_name: 'Test Patient Eight (TEST)' },
  { id: '7', patient_name: 'Test Patient Seven (TEST)' },
  { id: 'a', patient_name: 'Arjun Sharma' },
];

describe('matchProjectsInText', () => {
  it('matches lowercase dictation with digits against word-numbered names', () => {
    const r = matchProjectsInText('test patient 8 has caries on 16', C);
    expect(r[0].id).toBe('8');
    expect(r[0].score).toBe(1);
  });
  it('matches a spoken full name mid-sentence', () => {
    expect(matchProjectsInText('saw mr arjun sharma today', C)[0].id).toBe('a');
  });
  it('returns nothing when no name is spoken', () => {
    expect(matchProjectsInText('caries on 16, fill next week', C)).toEqual([]);
  });
});
