/**
 * lexicon-rule-parse — ZERO-AI-CREDIT capture segmentation.
 *
 * A deterministic, rule + vocabulary parser that turns a dictated/typed capture
 * into the same proposal shape the AI review produces (findings, treatment plan
 * procedures, prescriptions, billing, follow-up, timeline note, spoken project
 * name). It runs entirely in the browser: no model call, no credits, no network
 * beyond one cached read of the practice vocabulary.
 *
 * Vocabulary sources (read with the caller's own permissions):
 *   kb_lexicon (admin-curated terms + spoken variants) — terminology only,
 *   presets / products (procedure + item names, with their fees),
 *   clinical_codes (code descriptions).
 * kb_documents and kb_internal_guidance are deliberately NOT read here: this is
 * terminology matching, not knowledge retrieval, so nothing citable or internal
 * is involved.
 *
 * Nothing is written by this module. The output is a *suggestion* that the
 * clinician confirms in the review dialog, which then calls the shared writers.
 */
import { supabase } from '@/integrations/supabase/client';

/* ------------------------------------------------------------------ types */

export interface RuleTerm {
  term: string;
  variants: string[];
  /** 'procedure' | 'finding' | 'drug' | 'general' */
  kind: 'procedure' | 'finding' | 'drug' | 'general';
  fee?: number;
  currency?: string;
}

export interface RuleVocab {
  terms: RuleTerm[];
  loadedAt: number;
}

export interface RuleProposal {
  summary: string;
  primary_intent: string;
  findings?: { description: string; tooth_numbers?: string[]; severity?: string }[];
  plan_suggestions?: {
    option_name: string;
    procedures: { procedure_name: string; tooth_numbers?: string[]; fee?: number; units?: number }[];
  }[];
  asset_tags?: string[];
  event_note?: string;
  prescriptions?: { medication: string; dosage?: string; frequency?: string; duration?: string; instructions?: string }[];
  billing?: { currency?: string; total_amount?: number; paid_amount?: number; payment_method?: string; note?: string };
  followup?: { days?: number; purpose?: string };
  patient_detection?: { spoken_name?: string; confidence?: string };
  /** Always empty for the rule parser — knowledge needs human authoring. */
  kb_candidate?: { is_generic: boolean; title?: string; summary?: string; tags?: string[] };
  /** Plain-language trace of what matched, shown in the review panel. */
  matched: string[];
}

/* ------------------------------------------------------- built-in dental vocabulary */

const BUILTIN_FINDINGS: [string, string[]][] = [
  ['Caries', ['caries', 'cavity', 'cavities', 'decay', 'decayed', 'carious']],
  ['Deep caries', ['deep caries', 'deep decay', 'deep cavity']],
  ['Pulpitis', ['pulpitis', 'irreversible pulpitis', 'reversible pulpitis']],
  ['Periapical abscess', ['abscess', 'periapical abscess', 'pus', 'swelling']],
  ['Pericoronitis', ['pericoronitis']],
  ['Gingivitis', ['gingivitis', 'bleeding gums', 'gums bleeding', 'inflamed gums']],
  ['Periodontitis', ['periodontitis', 'bone loss', 'pocket', 'pockets']],
  ['Calculus / stains', ['calculus', 'tartar', 'plaque', 'stains', 'staining']],
  ['Tooth mobility', ['mobility', 'mobile tooth', 'loose tooth']],
  ['Fractured tooth', ['fracture', 'fractured', 'broken tooth', 'chipped', 'crack', 'cracked']],
  ['Attrition / wear', ['attrition', 'abrasion', 'wear facet', 'worn']],
  ['Sensitivity', ['sensitivity', 'sensitive', 'cold sensitivity']],
  ['Malocclusion', ['malocclusion', 'crowding', 'crowded', 'spacing', 'overjet', 'overbite', 'crossbite', 'open bite']],
  ['Impacted tooth', ['impacted', 'impaction']],
  ['Missing tooth', ['missing tooth', 'edentulous', 'missing teeth']],
  ['Failed restoration', ['failed filling', 'broken filling', 'dislodged crown', 'leaking restoration']],
  ['Ulcer', ['ulcer', 'ulceration', 'aphthous']],
  ['Discolouration', ['discoloration', 'discolouration', 'dark tooth']],
];

const BUILTIN_PROCEDURES: [string, string[]][] = [
  ['Consultation', ['consultation', 'consult', 'check up', 'checkup', 'examination', 'opd']],
  ['Scaling & polishing', ['scaling', 'polishing', 'oral prophylaxis', 'cleaning', 'prophylaxis']],
  ['Composite filling', ['composite', 'composite filling', 'filling', 'restoration', 'tooth coloured filling']],
  ['GIC filling', ['gic', 'glass ionomer']],
  ['Root canal treatment', ['root canal', 'rct', 'endodontic', 'endo treatment']],
  ['Re-root canal treatment', ['re rct', 'retreatment', 're root canal']],
  ['Pulpectomy', ['pulpectomy']],
  ['Pulpotomy', ['pulpotomy']],
  ['Extraction', ['extraction', 'extract', 'removal of tooth', 'tooth removal']],
  ['Surgical extraction', ['surgical extraction', 'disimpaction', 'third molar surgery', 'wisdom tooth surgery']],
  ['Crown', ['crown', 'cap', 'zirconia crown', 'pfm crown', 'metal crown']],
  ['Bridge', ['bridge', 'fixed partial denture', 'fpd']],
  ['Veneer', ['veneer', 'veneers', 'laminate']],
  ['Implant', ['implant', 'implants']],
  ['Denture', ['denture', 'dentures', 'complete denture', 'partial denture', 'rpd']],
  ['Aligner therapy', ['aligner', 'aligners', 'clear aligner', 'snapon', 'snap on']],
  ['Fixed orthodontic treatment', ['braces', 'brackets', 'fixed ortho', 'orthodontic treatment']],
  ['Retainer', ['retainer', 'retainers']],
  ['Teeth whitening', ['whitening', 'bleaching']],
  ['Fluoride application', ['fluoride', 'fluoride application']],
  ['Pit & fissure sealant', ['sealant', 'pit and fissure sealant']],
  ['Night guard', ['night guard', 'nightguard', 'splint', 'occlusal guard']],
  ['Flap surgery', ['flap surgery', 'curettage', 'deep cleaning']],
  ['Post & core', ['post and core', 'post core']],
  ['Apicoectomy', ['apicoectomy']],
  ['X-ray (IOPA)', ['iopa', 'periapical x ray', 'x ray', 'xray', 'radiograph']],
  ['OPG', ['opg', 'panoramic']],
  ['CBCT', ['cbct']],
  ['Impression / scan', ['impression', 'intraoral scan', 'scan', 'stl']],
];

const BUILTIN_DRUGS: [string, string[]][] = [
  ['Amoxicillin', ['amoxicillin', 'amoxycillin', 'mox']],
  ['Amoxicillin + Clavulanate', ['augmentin', 'amoxiclav', 'clavulanate', 'clavam']],
  ['Metronidazole', ['metronidazole', 'metrogyl', 'flagyl']],
  ['Azithromycin', ['azithromycin', 'azithral', 'azee']],
  ['Cefixime', ['cefixime', 'taxim o']],
  ['Doxycycline', ['doxycycline']],
  ['Clindamycin', ['clindamycin', 'dalacin']],
  ['Paracetamol', ['paracetamol', 'acetaminophen', 'dolo', 'crocin', 'panadol', 'calpol']],
  ['Ibuprofen', ['ibuprofen', 'brufen', 'combiflam']],
  ['Diclofenac', ['diclofenac', 'voveran']],
  ['Aceclofenac', ['aceclofenac', 'zerodol', 'hifenac']],
  ['Ketorolac', ['ketorolac', 'ketorol']],
  ['Mefenamic acid', ['mefenamic', 'meftal']],
  ['Pantoprazole', ['pantoprazole', 'pan 40', 'pantop']],
  ['Omeprazole', ['omeprazole', 'omez']],
  ['Chlorhexidine mouthwash', ['chlorhexidine', 'hexidine', 'clohex', 'mouthwash']],
  ['Benzydamine gargle', ['benzydamine', 'tantum']],
  ['Lignocaine gel', ['lignocaine', 'lidocaine gel', 'mucopain']],
  ['Vitamin C', ['vitamin c', 'ascorbic acid', 'limcee']],
  ['Calcium supplement', ['calcium', 'shelcal']],
  ['Tranexamic acid', ['tranexamic', 'traxef']],
  ['Dexamethasone', ['dexamethasone', 'dexona']],
];

/* ------------------------------------------------------------------ helpers */

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, forty_five: 45, sixty: 60, ninety: 90,
  a: 1, an: 1, couple: 2, few: 3, half: 0.5,
};

const CURRENCY_HINTS: [RegExp, string][] = [
  [/(₹|\brs\.?\b|\brupees?\b|\binr\b)/i, 'INR'],
  [/(\bksh\b|\bkes\b|\bkenyan shillings?\b)/i, 'KES'],
  [/(\btsh\b|\btzs\b|\btanzanian shillings?\b)/i, 'TZS'],
  [/(\bush\b|\bugx\b|\bugandan shillings?\b)/i, 'UGX'],
  [/(\brwf\b|\brwandan francs?\b)/i, 'RWF'],
  [/(\baed\b|\bdirhams?\b)/i, 'AED'],
  [/(£|\bgbp\b|\bpounds?\b)/i, 'GBP'],
  [/(€|\beur\b|\beuros?\b)/i, 'EUR'],
  [/(\$|\busd\b|\bdollars?\b)/i, 'USD'],
];

const PAYMENT_METHODS: [RegExp, string][] = [
  [/\bcash\b/i, 'cash'],
  [/\b(upi|gpay|google pay|phonepe|paytm)\b/i, 'upi'],
  [/\b(m ?-? ?pesa|mpesa)\b/i, 'mpesa'],
  [/\b(card|credit card|debit card|swipe|pos)\b/i, 'card'],
  [/\b(bank|transfer|neft|imps|rtgs|eft)\b/i, 'bank_transfer'],
  [/\b(cheque|check)\b/i, 'cheque'],
];

/** Valid FDI permanent + deciduous tooth numbers. */
const VALID_TEETH = new Set<string>([
  ...range(11, 18), ...range(21, 28), ...range(31, 38), ...range(41, 48),
  ...range(51, 55), ...range(61, 65), ...range(71, 75), ...range(81, 85),
]);

function range(a: number, b: number): string[] {
  const out: string[] = [];
  for (let i = a; i <= b; i++) out.push(String(i));
  return out;
}

const TOOTH_CONTEXT = /\b(tooth|teeth|quadrant|molar|molars|premolar|premolars|incisor|incisors|canine|canines|fdi|upper|lower|distal|mesial|buccal|lingual|palatal|occlusal)\b/i;

function normalise(s: string): string {
  return s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+|\s+(?:and then|then|after that|also)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

function teethIn(sentence: string): string[] {
  const hits = new Set<string>();
  const hasContext = TOOTH_CONTEXT.test(sentence);
  // "tooth 16", "teeth 16 and 26", "16, 26, 36"
  const explicit = sentence.match(/\b(?:tooth|teeth|fdi)\s+((?:\d{2}[\s,and&/-]*)+)/gi) ?? [];
  for (const chunk of explicit) {
    for (const n of chunk.match(/\d{2}/g) ?? []) if (VALID_TEETH.has(n)) hits.add(n);
  }
  if (hasContext) {
    for (const n of sentence.match(/\b\d{2}\b/g) ?? []) if (VALID_TEETH.has(n)) hits.add(n);
  }
  // ranges "16 to 18"
  const ranges = sentence.match(/\b(\d{2})\s*(?:to|through|-|–)\s*(\d{2})\b/g) ?? [];
  for (const r of ranges) {
    const [a, b] = (r.match(/\d{2}/g) ?? []).map(Number);
    if (!a || !b || b <= a || b - a > 8) continue;
    for (let i = a; i <= b; i++) if (VALID_TEETH.has(String(i))) hits.add(String(i));
  }
  return [...hits].sort();
}

function severityIn(sentence: string): string | undefined {
  if (/\b(severe|acute|gross|extensive|advanced)\b/i.test(sentence)) return 'severe';
  if (/\b(moderate|deep)\b/i.test(sentence)) return 'moderate';
  if (/\b(mild|slight|early|initial|incipient)\b/i.test(sentence)) return 'mild';
  return undefined;
}

function num(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/,/g, '').trim();
  if (/^\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
  const w = WORD_NUMBERS[cleaned.toLowerCase()];
  return typeof w === 'number' ? w : undefined;
}

function matchesTerm(sentence: string, t: RuleTerm): boolean {
  const hay = ` ${sentence} `;
  const needles = [t.term, ...t.variants].map(normalise).filter((x) => x.length > 2);
  return needles.some((n) => hay.includes(` ${n} `) || hay.includes(` ${n}s `) || hay.includes(`${n},`) || hay.includes(`${n}.`));
}

/* ------------------------------------------------------------------ vocabulary loading */

let cache: RuleVocab | null = null;
const CACHE_MS = 10 * 60 * 1000;

function kindFromCategory(cat?: string | null): RuleTerm['kind'] {
  const c = (cat ?? '').toLowerCase();
  if (/(procedure|treatment|service|ortho|surgery)/.test(c)) return 'procedure';
  if (/(finding|diagnosis|condition|symptom|pathology)/.test(c)) return 'finding';
  if (/(drug|medicine|medication|pharma|prescription)/.test(c)) return 'drug';
  return 'general';
}

/** Loads the practice vocabulary once per 10 minutes. No AI, one cheap read. */
export async function loadRuleVocab(force = false): Promise<RuleVocab> {
  if (!force && cache && Date.now() - cache.loadedAt < CACHE_MS) return cache;

  const terms: RuleTerm[] = [];
  for (const [term, variants] of BUILTIN_FINDINGS) terms.push({ term, variants, kind: 'finding' });
  for (const [term, variants] of BUILTIN_PROCEDURES) terms.push({ term, variants, kind: 'procedure' });
  for (const [term, variants] of BUILTIN_DRUGS) terms.push({ term, variants, kind: 'drug' });

  const [lex, presets, products, codes] = await Promise.all([
    supabase.from('kb_lexicon').select('term, spoken_variants, category').eq('active', true).limit(400),
    supabase.from('presets').select('name, aliases, fee_usd, unit_price, currency, category, type').eq('active', true).eq('is_deleted', false).limit(400),
    supabase.from('products').select('name, base_price, kind').eq('is_active', true).limit(300),
    supabase.from('clinical_codes').select('code, description').limit(300),
  ]);

  for (const r of (lex.data ?? []) as { term: string; spoken_variants: string[] | null; category: string | null }[]) {
    if (!r.term) continue;
    terms.push({ term: r.term, variants: r.spoken_variants ?? [], kind: kindFromCategory(r.category) });
  }
  for (const r of (presets.data ?? []) as {
    name: string; aliases: string[] | null; fee_usd: number | null; unit_price: number | null; currency: string | null; category: string | null; type: string | null;
  }[]) {
    if (!r.name) continue;
    const kind = kindFromCategory(r.category ?? r.type);
    terms.push({
      term: r.name,
      variants: r.aliases ?? [],
      kind: kind === 'general' ? 'procedure' : kind,
      fee: r.unit_price ?? r.fee_usd ?? undefined,
      currency: r.currency ?? undefined,
    });
  }
  for (const r of (products.data ?? []) as { name: string; base_price: number | null; kind: string | null }[]) {
    if (!r.name) continue;
    terms.push({
      term: r.name,
      variants: [],
      kind: /(medicine|drug|pharma)/i.test(r.kind ?? '') ? 'drug' : 'procedure',
      fee: r.base_price ?? undefined,
    });
  }
  for (const r of (codes.data ?? []) as { code: string; description: string | null }[]) {
    if (!r.description) continue;
    terms.push({ term: r.description, variants: r.code ? [r.code] : [], kind: 'procedure' });
  }

  // Longest terms first so "deep caries" wins over "caries".
  terms.sort((a, b) => b.term.length - a.term.length);
  cache = { terms, loadedAt: Date.now() };
  return cache;
}

/* ------------------------------------------------------------------ the parser */

export interface RuleParseInput {
  text: string;
  /** Teeth already picked on the chart — always trusted over parsed ones. */
  teeth?: string[];
  labels?: string[];
  attachmentCount?: number;
}

export function ruleParseCapture(input: RuleParseInput, vocab: RuleVocab): RuleProposal {
  const raw = (input.text ?? '').trim();
  const matched: string[] = [];
  const chartTeeth = (input.teeth ?? []).filter((t) => VALID_TEETH.has(t));

  const parts = sentences(raw);
  const findings: RuleProposal['findings'] = [];
  const procedures: NonNullable<RuleProposal['plan_suggestions']>[number]['procedures'] = [];
  const prescriptions: RuleProposal['prescriptions'] = [];
  const seenFinding = new Set<string>();
  const seenProcedure = new Set<string>();
  const seenDrug = new Set<string>();

  for (const part of parts) {
    const s = normalise(part);
    const localTeeth = teethIn(part);
    const teeth = localTeeth.length ? localTeeth : chartTeeth;

    for (const t of vocab.terms) {
      if (!matchesTerm(s, t)) continue;

      if (t.kind === 'finding' && !seenFinding.has(t.term.toLowerCase())) {
        seenFinding.add(t.term.toLowerCase());
        findings.push({
          description: t.term,
          tooth_numbers: teeth.length ? teeth : undefined,
          severity: severityIn(s) ?? 'unspecified',
        });
        matched.push(`Finding “${t.term}”${teeth.length ? ` · teeth ${teeth.join(', ')}` : ''}`);
      }

      if (t.kind === 'procedure' && !seenProcedure.has(t.term.toLowerCase())) {
        seenProcedure.add(t.term.toLowerCase());
        const unitsM = s.match(/\b(?:x|×)\s*(\d+)\b|\b(\d+)\s*(?:units?|sittings?|visits?|teeth)\b/);
        const spokenFee = s.match(/\b(?:at|for|fee(?: of)?|charge(?: of)?|cost(?: of)?)\s*(?:₹|\$|£|€|rs\.?|ksh|tsh|ush)?\s*([\d,]+(?:\.\d+)?)\b/);
        procedures.push({
          procedure_name: t.term,
          tooth_numbers: teeth.length ? teeth : undefined,
          fee: num(spokenFee?.[1]) ?? t.fee ?? undefined,
          units: num(unitsM?.[1] ?? unitsM?.[2]) ?? (teeth.length > 1 ? teeth.length : undefined),
        });
        matched.push(`Procedure “${t.term}”${teeth.length ? ` · teeth ${teeth.join(', ')}` : ''}`);
      }

      if (t.kind === 'drug' && !seenDrug.has(t.term.toLowerCase())) {
        seenDrug.add(t.term.toLowerCase());
        const dosage = s.match(/\b(\d+(?:\.\d+)?)\s?(mg|mcg|ml|gm?|iu)\b/i);
        const freq = s.match(/\b(od|bd|bid|tds|tid|qid|qds|hs|sos|prn|stat|once daily|twice daily|thrice daily|three times a day|twice a day|once a day|every \d+ hours?)\b/i);
        const dur = s.match(/\bfor\s+(\d+|one|two|three|four|five|six|seven|ten|twelve)\s*(day|days|week|weeks|month|months)\b/i);
        const instr = s.match(/\b(after food|before food|after meals|before meals|empty stomach|at bedtime|with water|do not swallow|gargle|apply locally)\b/i);
        prescriptions.push({
          medication: t.term,
          dosage: dosage ? `${dosage[1]}${dosage[2].toLowerCase()}` : undefined,
          frequency: freq ? freq[1].toUpperCase() : undefined,
          duration: dur ? `${num(dur[1]) ?? dur[1]} ${dur[2].replace(/s$/, '')}${(num(dur[1]) ?? 2) > 1 ? 's' : ''}` : undefined,
          instructions: instr ? instr[1] : undefined,
        });
        matched.push(`Prescription “${t.term}”`);
      }
    }
  }

  /* ----------------------------------------------------------- billing */
  const lower = normalise(raw);
  let currency: string | undefined;
  for (const [re, code] of CURRENCY_HINTS) if (re.test(raw)) { currency = code; break; }

  const totalM = lower.match(/\b(?:total|fee|fees|bill|charge|charges|amount|cost|estimate)\s*(?:is|of|:)?\s*(?:₹|\$|£|€|rs\.?|ksh|tsh|ush|inr|usd)?\s*([\d,]+(?:\.\d+)?)/);
  const paidM = lower.match(/\b(?:paid|received|payment(?: of)?|advance|deposit|collected|settled)\s*(?:is|of|:)?\s*(?:₹|\$|£|€|rs\.?|ksh|tsh|ush|inr|usd)?\s*([\d,]+(?:\.\d+)?)/);
  const total = num(totalM?.[1]);
  const paid = num(paidM?.[1]);
  let method: string | undefined;
  for (const [re, m] of PAYMENT_METHODS) if (re.test(raw)) { method = m; break; }

  let billing: RuleProposal['billing'] | undefined;
  if (total || paid) {
    // Fee stated only for procedures? fall back to their sum.
    const procSum = procedures.reduce((a, p) => a + (p.fee ?? 0) * (p.units ?? 1), 0);
    const totalAmount = total ?? (paid && procSum >= paid ? procSum : paid);
    billing = {
      currency,
      total_amount: totalAmount,
      paid_amount: paid,
      payment_method: paid ? method ?? 'cash' : undefined,
      note: 'From dictated capture (rule-based)',
    };
    matched.push(`Billing · total ${totalAmount ?? '—'}${paid ? `, paid ${paid}` : ''}${currency ? ` ${currency}` : ''}`);
  }

  /* ---------------------------------------------------------- follow-up */
  let followup: RuleProposal['followup'] | undefined;
  const fu = lower.match(
    /\b(?:follow[\s-]?up|followup|review|recall|come back|next visit|revisit|see (?:her|him|them|patient) again|recheck)\b[^.;\n]{0,40}?\b(?:in|after)\s+(\d+|one|two|three|four|five|six|seven|eight|ten|twelve)\s*(day|days|week|weeks|month|months)\b/,
  ) ?? lower.match(/\b(?:in|after)\s+(\d+|one|two|three|four|five|six|seven|eight|ten|twelve)\s*(day|days|week|weeks|month|months)\b[^.;\n]{0,30}?\b(?:follow[\s-]?up|review|recall|revisit|next visit)\b/);
  if (fu) {
    const n = num(fu[1]) ?? 0;
    const unit = fu[2].toLowerCase();
    const days = unit.startsWith('week') ? n * 7 : unit.startsWith('month') ? n * 30 : n;
    if (days > 0) {
      const purposeM = lower.match(/\b(?:follow[\s-]?up|review|recall|revisit)\s+(?:for|to)\s+([^.;\n]{3,60})/);
      followup = { days: Math.round(days), purpose: purposeM?.[1]?.trim() || 'Review' };
      matched.push(`Follow-up in ${Math.round(days)} day(s)`);
    }
  }

  /* --------------------------------------------------- spoken project name */
  let patient_detection: RuleProposal['patient_detection'] | undefined;
  const nameM =
    raw.match(/\b(?:[Pp]atient|[Pp]roject|[Cc]ase)\s+(?:is\s+|for\s+|of\s+|name\s+is\s+)?((?:[Mm]r|[Mm]rs|[Mm]s|[Mm]iss|[Mm]aster|[Dd]r)\.?\s+)?([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)/) ??
    raw.match(/\b(?:[Mm]r|[Mm]rs|[Mm]s|[Mm]iss|[Mm]aster)\.?\s+([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)/) ??
    raw.match(/^([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)\s*[,:-]/);
  if (nameM) {
    const spoken = (nameM[2] ?? nameM[1] ?? '').trim();
    const strong = /\b(patient|project|case)\b/i.test(nameM[0]);
    if (spoken && spoken.length > 1) {
      patient_detection = { spoken_name: spoken, confidence: strong ? 'high' : 'medium' };
      matched.push(`Heard project name “${spoken}”`);
    }
  }

  /* ------------------------------------------------------------- wrap-up */
  const firstLine = (parts[0] ?? raw).slice(0, 110);
  const primary_intent =
    billing ? 'invoice'
    : procedures.length ? 'plan'
    : findings.length ? 'finding'
    : prescriptions.length ? 'note'
    : (input.attachmentCount ?? 0) > 0 ? 'asset'
    : 'note';

  return {
    summary: firstLine || 'Capture',
    primary_intent,
    findings: findings.length ? findings : undefined,
    plan_suggestions: procedures.length
      ? [{ option_name: `Dictated plan · ${new Date().toLocaleDateString()}`, procedures }]
      : undefined,
    prescriptions: prescriptions.length ? prescriptions : undefined,
    billing,
    followup,
    patient_detection,
    asset_tags: (input.attachmentCount ?? 0) > 0
      ? Array.from(new Set(['quick-capture', ...(input.labels ?? [])]))
      : undefined,
    event_note: raw ? firstLine : undefined,
    matched,
  };
}

/** Convenience: load vocabulary (cached) and parse in one call. */
export async function ruleReviewCapture(input: RuleParseInput): Promise<RuleProposal> {
  const vocab = await loadRuleVocab();
  return ruleParseCapture(input, vocab);
}
