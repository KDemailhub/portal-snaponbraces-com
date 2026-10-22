import { describe, it, expect } from 'vitest';
import { splitCornerRow } from './TableSectionView';

const columns = [{ id: 'u', label: 'Upper Arch' }, { id: 'l', label: 'Lower Arch' }];

describe('splitCornerRow', () => {
  it('moves an empty leading "Stage / Step" row into the corner heading', () => {
    const r = splitCornerRow({ columns, rows: [{ id: '0', label: 'Stage / Step', cells: {} }, { id: '1', label: '1', cells: { u: 'Bond' } }] } as any);
    expect(r.corner).toBe('Stage / Step');
    expect(r.rows.map(x => x.id)).toEqual(['1']);
  });
  it('keeps a leading row that has values', () => {
    const r = splitCornerRow({ columns, rows: [{ id: '1', label: '1', cells: { u: 'Bond' } }] } as any);
    expect(r.corner).toBe('');
    expect(r.rows).toHaveLength(1);
  });
});
