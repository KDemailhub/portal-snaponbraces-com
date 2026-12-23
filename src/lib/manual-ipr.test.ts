import { describe, expect, it } from 'vitest';
import { blankManualIPR, contactSurfaces, markingList, setManualContact, toggleMarking } from './manual-ipr';
import { parseCombinedCSV, parseIPRCSV, parseToothMovementCSV } from './csv-parser';

describe('manual IPR', () => {
  it('starts with all 32 teeth and a Total stage', () => {
    const data = blankManualIPR();
    expect(data.maxilla.headers).toHaveLength(32);
    expect(data.mandible.headers).toHaveLength(32);
    expect(data.maxilla.steps[0].step).toBe('Total');
  });
  it('stores a common 0.2 contact as two 0.1 surfaces without changing its source', () => {
    const original = blankManualIPR();
    const next = setManualContact(original, 'maxilla', 0, '11', '21', 0.1, 0.1);
    expect(next.maxilla.steps[0].values['11m']).toBe(0.1);
    expect(next.maxilla.steps[0].values['21m']).toBe(0.1);
    expect(original.maxilla.steps[0].values['11m']).toBeNull();
  });
  it('maps both quadrants and the lower midline to the correct surfaces', () => {
    expect(contactSurfaces('maxilla', '18', '17')).toEqual(['18m', '17d']);
    expect(contactSurfaces('maxilla', '21', '22')).toEqual(['21d', '22m']);
    expect(contactSurfaces('mandible', '41', '31')).toEqual(['41m', '31m']);
  });
  it('allows single-sided reduction and clearing, retaining other stages and metadata', () => {
    const data = { ...blankManualIPR(), toothAnnotations: { 'maxilla:11': ['button'] } };
    data.maxilla.steps.push({ step: 'Stage 3', values: { '11m': 0.15 } });
    const next = setManualContact(data, 'maxilla', 0, '11', '21', 0.2, 0);
    expect(next.maxilla.steps[0].values['11m']).toBe(0.2);
    expect(next.maxilla.steps[0].values['21m']).toBe(0);
    expect(next.maxilla.steps[1]).toEqual(data.maxilla.steps[1]);
    expect(next).toHaveProperty('toothAnnotations', data.toothAnnotations);
    expect(setManualContact(next, 'maxilla', 0, '11', '21', 0, 0).maxilla.steps[0].values['11m']).toBe(0);
  });
  it('rejects invalid values and non-neighbouring teeth', () => {
    for (const value of [-0.1, NaN, Infinity]) expect(() => setManualContact(blankManualIPR(), 'maxilla', 0, '11', '21', value, 0)).toThrow();
    expect(() => contactSurfaces('maxilla', '11', '22')).toThrow();
  });
  it('retains legacy markings while adding and independently removing multiple markings', () => {
    expect(markingList('attachment')).toEqual(['attachment']);
    expect(toggleMarking('attachment', 'button')).toEqual(['attachment', 'button']);
    expect(toggleMarking(['attachment', 'button'], 'button')).toEqual(['attachment']);
  });
  it('preserves IPR CSV stages and asymmetric surface values when manually editing another contact', () => {
    const imported = parseIPRCSV('Maxilla\nIPR [mm]\t11m\t21m\t21d\t22m\nTotal\t0.15\t0.05\t0.1\t0\nStep 3\t0.15\t0.05\t\t');
    const next = setManualContact(imported, 'maxilla', 0, '21', '22', 0.2, 0);
    expect(next.maxilla.steps[0].values['11m']).toBe(0.15);
    expect(next.maxilla.steps[0].values['21m']).toBe(0.05);
    expect(next.maxilla.steps[1]).toEqual(imported.maxilla.steps[1]);
    expect(imported.maxilla.steps[0].values['21d']).toBe(0.1);
  });
  it('keeps Combined and Tooth Movement CSV values unchanged', () => {
    const csv = 'Maxilla\nTooth\t11\t21\nStrip Mesial\t0.15\t0.05\nStrip Distal\t0\t0.1\nRotation\t2\t3';
    const combined = parseCombinedCSV(csv);
    expect(combined.ipr.maxilla.steps[0].values).toEqual({ '11m': 0.15, '21m': 0.05, '11d': 0, '21d': 0.1 });
    expect(combined.movement.maxilla.teeth).toEqual(['11', '21']);
    const movement = parseToothMovementCSV('Mandible\nTooth\t41\t31\nRotation\t2\t3');
    expect(movement.mandible.parameters['Rotation']).toEqual({ '41': 2, '31': 3 });
  });
});