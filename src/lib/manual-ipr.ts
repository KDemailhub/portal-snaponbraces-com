import { createBlankIPRFromMovement, IPRData, UPPER_TEETH_ORDER, LOWER_TEETH_ORDER } from './csv-parser';

export function blankManualIPR(): IPRData {
  return createBlankIPRFromMovement({
    maxilla: { teeth: UPPER_TEETH_ORDER, parameters: {} },
    mandible: { teeth: LOWER_TEETH_ORDER, parameters: {} },
  });
}

export function contactSurfaces(arch: 'maxilla' | 'mandible', left: string, right: string): [string, string] {
  const teeth = arch === 'maxilla' ? UPPER_TEETH_ORDER : LOWER_TEETH_ORDER;
  const index = teeth.indexOf(left);
  if (index < 0 || teeth[index + 1] !== right) throw new Error('Choose two neighbouring teeth.');
  return [`${left}${index <= 7 ? 'm' : 'd'}`, `${right}${index < 7 ? 'd' : 'm'}`];
}

export function setManualContact(data: IPRData, arch: 'maxilla' | 'mandible', stage: number, left: string, right: string, a: number, b: number): IPRData {
  if (![a, b].every(value => Number.isFinite(value) && value >= 0)) throw new Error('Enter a valid IPR value of zero or more.');
  const [keyA, keyB] = contactSurfaces(arch, left, right);
  const next = structuredClone(data);
  const step = next[arch]?.steps[stage];
  if (!step) throw new Error('Choose an existing stage.');
  step.values[keyA] = a;
  step.values[keyB] = b;
  return next;
}

export function markingList<T extends string>(value: T | T[] | undefined): T[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function toggleMarking<T extends string>(value: T | T[] | undefined, marking: T): T[] {
  const current = markingList(value);
  return current.includes(marking) ? current.filter(item => item !== marking) : [...current, marking];
}