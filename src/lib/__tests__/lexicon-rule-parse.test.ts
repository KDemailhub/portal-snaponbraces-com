import { describe, it, expect } from 'vitest';
import { ruleParseCapture, type RuleVocab } from '../lexicon-rule-parse';

// Built-in vocabulary only — no network, mirrors what loadRuleVocab seeds.
const vocab: RuleVocab = { terms: [], loadedAt: Date.now() };
// Re-create the built-ins the same way loadRuleVocab does by parsing a capture
// that only relies on them: the module ships them inside loadRuleVocab, so for
// the pure-function test we pass an explicit small vocabulary.
vocab.terms = [
  { term: 'Deep caries', variants: ['deep caries', 'deep decay'], kind: 'finding' },
  { term: 'Caries', variants: ['caries', 'cavity', 'decay'], kind: 'finding' },
  { term: 'Root canal treatment', variants: ['root canal', 'rct'], kind: 'procedure', fee: 200 },
  { term: 'Scaling & polishing', variants: ['scaling', 'cleaning'], kind: 'procedure', fee: 40 },
  { term: 'Amoxicillin', variants: ['amoxicillin', 'mox'], kind: 'drug' },
  { term: 'Paracetamol', variants: ['paracetamol', 'dolo'], kind: 'drug' },
].sort((a, b) => b.term.length - a.term.length) as RuleVocab['terms'];

describe('ruleParseCapture', () => {
  it('splits a dictated consultation into every section without AI', () => {
    const p = ruleParseCapture(
      {
        text:
          'Patient Ramesh Kumar. Deep caries in tooth 16 and 26, severe. ' +
          'Plan root canal treatment on 16. Scaling also needed. ' +
          'Amoxicillin 500mg TDS for 5 days. Paracetamol 650mg SOS after food. ' +
          'Total fee 8000 rupees, received 3000 cash. Follow up in two weeks for review.',
      },
      vocab,
    );

    expect(p.patient_detection?.spoken_name).toBe('Ramesh Kumar');
    expect(p.findings?.some((f) => f.description === 'Deep caries')).toBe(true);
    expect(p.findings?.[0]?.tooth_numbers).toEqual(['16', '26']);
    expect(p.findings?.[0]?.severity).toBe('severe');

    const procs = p.plan_suggestions?.[0]?.procedures.map((x) => x.procedure_name) ?? [];
    expect(procs).toContain('Root canal treatment');
    expect(procs).toContain('Scaling & polishing');

    const meds = p.prescriptions ?? [];
    expect(meds.find((m) => m.medication === 'Amoxicillin')).toMatchObject({
      dosage: '500mg', frequency: 'TDS', duration: '5 days',
    });
    expect(meds.find((m) => m.medication === 'Paracetamol')?.instructions).toBe('after food');

    expect(p.billing?.total_amount).toBe(8000);
    expect(p.billing?.paid_amount).toBe(3000);
    expect(p.billing?.currency).toBe('INR');
    expect(p.billing?.payment_method).toBe('cash');

    expect(p.followup?.days).toBe(14);
  });

  it('invents nothing when the capture is a plain note', () => {
    const p = ruleParseCapture({ text: 'Called the lab about the courier pickup.' }, vocab);
    expect(p.findings).toBeUndefined();
    expect(p.plan_suggestions).toBeUndefined();
    expect(p.prescriptions).toBeUndefined();
    expect(p.billing).toBeUndefined();
    expect(p.followup).toBeUndefined();
  });

  it('ignores stray two-digit numbers that are not teeth', () => {
    const p = ruleParseCapture({ text: 'Caries seen, patient is 34 years old.' }, vocab);
    expect(p.findings?.[0]?.tooth_numbers).toBeUndefined();
  });

  it('never guesses a currency that was not spoken', () => {
    const p = ruleParseCapture({ text: 'Scaling done. Total fee 1500, paid 1500 by card.' }, vocab);
    expect(p.billing?.currency).toBeUndefined();
    expect(p.billing?.payment_method).toBe('card');
  });
});
