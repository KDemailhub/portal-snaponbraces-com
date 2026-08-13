/**
 * kb-embeddings.server — semantic vectors for the Knowledge Engine.
 *
 * Embeddings are stored as plain float arrays in `kb_chunks.embedding` (jsonb)
 * and compared in-process. The corpus is small (hundreds of chunks), so this
 * avoids a pgvector dependency while still giving meaning-based retrieval:
 * a question about "aligner wear time" matches a chunk that says
 * "patients should keep trays in for 22 hours a day".
 */
const EMBED_MODEL = 'openai/text-embedding-3-small';
const EMBED_DIMS = 1536;
const MAX_BATCH = 96;

async function embedBatch(inputs: string[]): Promise<number[][]> {
  const key = process.env['LOVABLE_API_KEY'];
  if (!key) throw new Error('LOVABLE_API_KEY not configured');
  const res = await fetch('https://ai.gateway.lovable.dev/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: EMBED_MODEL, input: inputs, dimensions: EMBED_DIMS }),
  });
  if (!res.ok) throw new Error(`Embeddings ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { data?: Array<{ index: number; embedding: number[] }> };
  const out: number[][] = new Array(inputs.length).fill(null).map(() => []);
  for (const row of json.data ?? []) out[row.index] = row.embedding;
  return out;
}

/** Embed many texts, batching to stay inside provider limits. Never throws. */
export async function embedTexts(texts: string[]): Promise<Array<number[] | null>> {
  const result: Array<number[] | null> = new Array(texts.length).fill(null);
  for (let i = 0; i < texts.length; i += MAX_BATCH) {
    const slice = texts.slice(i, i + MAX_BATCH);
    try {
      const vecs = await embedBatch(slice);
      vecs.forEach((v, j) => { result[i + j] = v.length ? v : null; });
    } catch (e) {
      console.error('kb embed batch failed', e);
    }
  }
  return result;
}

/** Embed a single query string. Returns null on any failure so callers degrade to keyword search. */
export async function embedQuery(text: string): Promise<number[] | null> {
  const [v] = await embedTexts([text]);
  return v ?? null;
}

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** Coerce a jsonb value back into a float array, or null when unusable. */
export function asVector(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  return value.every((n) => typeof n === 'number') ? (value as number[]) : null;
}
