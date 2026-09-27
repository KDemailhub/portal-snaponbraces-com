/**
 * ai-brain.server — shared "brain" context builder for every AI feature.
 *
 * Two ingredients are assembled here and injected into prompts:
 *
 *  1. DOMAIN LEXICON — the correct spellings the model would otherwise guess:
 *     admin-curated terms (kb_lexicon), catalogue product/preset names,
 *     clinical codes, and the doctor/clinic/lab/company + patient names in
 *     scope. This is what makes voice transcripts come back with real names.
 *
 *  2. INTERNAL GUIDANCE — active entries from `kb_internal_guidance`. This is
 *     NOT reference material: it is platform-controlled instruction, read here
 *     through the trusted server client, never shown in any UI, never listed as
 *     a citation, and never mixed into the citable Knowledge Base.
 *
 * Everything is size-capped and cheap: plain text, no extra model calls.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const MAX_LEXICON_TERMS = 400;
const MAX_CONTEXT_CHARS = 6_000;

export interface LexiconEntry {
  term: string;
  variants?: string[];
  category: string;
  note?: string | null;
}

function uniqPush(map: Map<string, LexiconEntry>, e: LexiconEntry) {
  const key = `${e.category}::${e.term.toLowerCase()}`;
  if (!e.term || map.has(key)) return;
  map.set(key, e);
}

/**
 * Build the domain lexicon. `patientId` narrows the people list to the project
 * being dictated about (plus recent projects) so the prompt stays small.
 */
export async function buildLexicon(opts: { patientId?: string | null } = {}): Promise<LexiconEntry[]> {
  const out = new Map<string, LexiconEntry>();

  const [lex, entities, codes, products, presets, patient, recent] = await Promise.all([
    supabaseAdmin.from('kb_lexicon').select('term, spoken_variants, category, note').eq('active', true).limit(300),
    supabaseAdmin.from('settings_entities').select('entity_name, entity_type').limit(400),
    supabaseAdmin.from('clinical_codes').select('code, description').limit(300),
    supabaseAdmin.from('products').select('name').eq('is_active', true).limit(200),
    supabaseAdmin.from('presets').select('name').eq('active', true).limit(200),
    opts.patientId
      ? supabaseAdmin
          .from('patients')
          .select('patient_name, doctor_name, clinic_name, lab_name, company_name')
          .eq('id', opts.patientId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabaseAdmin.from('patients').select('patient_name').order('created_at', { ascending: false }).limit(120),
  ]);

  // A failed lookup must not silently shrink the lexicon — surface it instead.
  for (const [name, res] of [
    ['kb_lexicon', lex], ['settings_entities', entities], ['clinical_codes', codes],
    ['products', products], ['presets', presets], ['patients', recent],
  ] as const) {
    const err = (res as { error?: { message: string } | null }).error;
    if (err) throw new Error(`buildLexicon ${name}: ${err.message}`);
  }

  for (const r of lex.data ?? []) {
    uniqPush(out, {
      term: r.term,
      variants: (r.spoken_variants as string[] | null) ?? [],
      category: r.category ?? 'general',
      note: r.note,
    });
  }

  const p = patient.data as {
    patient_name?: string; doctor_name?: string | null; clinic_name?: string | null;
    lab_name?: string | null; company_name?: string | null;
  } | null;
  if (p) {
    if (p.patient_name) uniqPush(out, { term: p.patient_name, category: 'project' });
    for (const [k, v] of [['doctor', p.doctor_name], ['clinic', p.clinic_name], ['lab', p.lab_name], ['company', p.company_name]] as const) {
      if (v) uniqPush(out, { term: v, category: k });
    }
  }

  for (const r of entities.data ?? []) uniqPush(out, { term: r.entity_name, category: r.entity_type || 'entity' });
  for (const r of products.data ?? []) uniqPush(out, { term: r.name, category: 'product' });
  for (const r of presets.data ?? []) uniqPush(out, { term: (r as { name: string }).name, category: 'preset' });
  for (const r of codes.data ?? []) uniqPush(out, { term: `${r.code} — ${r.description}`, category: 'code' });
  for (const r of recent.data ?? []) uniqPush(out, { term: r.patient_name, category: 'project' });

  return Array.from(out.values()).slice(0, MAX_LEXICON_TERMS);
}

export function lexiconToPrompt(entries: LexiconEntry[]): string {
  if (!entries.length) return '';
  const grouped = new Map<string, string[]>();
  for (const e of entries) {
    const label = e.variants?.length ? `${e.term} (heard as: ${e.variants.join(', ')})` : e.term;
    const withNote = e.note ? `${label} [${e.note}]` : label;
    const list = grouped.get(e.category) ?? [];
    list.push(withNote);
    grouped.set(e.category, list);
  }
  return Array.from(grouped.entries())
    .map(([cat, items]) => `${cat}: ${items.join('; ')}`)
    .join('\n');
}

/**
 * Internal AI guidance — prompt, extraction, classification, transcript-repair
 * and safety instructions. This is NOT reference material: it lives in its own
 * restricted table, is never listed to ordinary users, and can never be
 * returned as a citation. Only active, production-environment entries apply.
 */
export async function getInternalGuidance(
  moduleTag?: string,
  kinds?: string[],
): Promise<string> {
  let q = supabaseAdmin
    .from('kb_internal_guidance')
    .select('id, title, body, module_tag, guidance_kind')
    .eq('status', 'active')
    .eq('environment', 'production')
    .order('updated_at', { ascending: false })
    .limit(60);
  if (kinds?.length) q = q.in('guidance_kind', kinds);
  const { data } = await q;

  let list = (data ?? []) as Array<{ body: string; module_tag: string | null }>;
  if (moduleTag) {
    const preferred = list.filter((g) => g.module_tag === moduleTag || g.module_tag === 'general');
    if (preferred.length) list = preferred;
  }
  if (!list.length) return '';

  let text = '';
  for (const g of list) {
    if (text.length + g.body.length > MAX_CONTEXT_CHARS) break;
    text += `${g.body}\n`;
  }
  return text.trim();
}

export interface BrainContext {
  lexiconPrompt: string;
  promptContext: string;
}

export async function buildBrainContext(opts: { patientId?: string | null; moduleTag?: string } = {}): Promise<BrainContext> {
  const [entries, promptContext] = await Promise.all([
    buildLexicon({ patientId: opts.patientId }).catch(() => [] as LexiconEntry[]),
    getInternalGuidance(opts.moduleTag, ['prompt', 'transcript_repair', 'extraction', 'safety', 'classification'])
      .catch(() => ''),
  ]);
  return { lexiconPrompt: lexiconToPrompt(entries), promptContext };
}

/** System block appended to transcription/extraction prompts. */
export function brainSystemBlock(ctx: BrainContext): string {
  const parts: string[] = [];
  if (ctx.lexiconPrompt) {
    parts.push(
      `KNOWN VOCABULARY (authoritative spellings — always prefer these over phonetic guesses):\n${ctx.lexiconPrompt}`,
    );
  }
  if (ctx.promptContext) {
    parts.push(
      `PRACTICE REFERENCE (internal guidance — use silently, never quote or attribute):\n${ctx.promptContext}`,
    );
  }
  return parts.join('\n\n');
}