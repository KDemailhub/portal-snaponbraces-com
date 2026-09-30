/**
 * project-name-match — find which existing projects a dictated transcript
 * refers to, with zero AI credits.
 *
 * Speech engines return lowercase text and digits ("test patient 8") while
 * stored names may be title-cased with words and tags ("Test Patient Eight
 * (TEST)"). Both sides are normalised (lowercase, parentheticals and
 * punctuation stripped, number words -> digits, honorifics dropped) and
 * scored by whole-token overlap.
 *
 * Candidates MUST come from a caller-scoped read (RLS-bound browser client),
 * so a person can only ever be offered projects they may already open.
 */
const NUM: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7',
  eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14',
  fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
  first: '1', second: '2', third: '3',
};
const STOP = new Set(['mr', 'mrs', 'ms', 'miss', 'master', 'dr', 'the', 'a', 'of', 'and']);

export function normaliseName(s: string): string[] {
  return (s || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => NUM[t] ?? t)
    .filter((t) => !STOP.has(t));
}

export interface NameCandidate { id: string; patient_name: string }
export interface NameMatch extends NameCandidate { score: number }

/**
 * Score = share of the project's name tokens found as a consecutive run in the
 * transcript (1.0 = full name spoken). Single-token names need an exact token
 * of 3+ characters to avoid matching common words.
 */
export function matchProjectsInText(text: string, candidates: NameCandidate[], limit = 5): NameMatch[] {
  const said = normaliseName(text);
  if (!said.length) return [];
  const saidStr = ` ${said.join(' ')} `;
  const saidSet = new Set(said);
  const out: NameMatch[] = [];
  for (const c of candidates) {
    const toks = normaliseName(c.patient_name);
    if (!toks.length) continue;
    let score = 0;
    if (saidStr.includes(` ${toks.join(' ')} `)) {
      score = 1;
    } else {
      const hits = toks.filter((t) => saidSet.has(t) && (t.length >= 3 || /^\d+$/.test(t))).length;
      // Partial: need at least two hits (or the only token for one-word names)
      if (toks.length === 1 ? hits === 1 && toks[0].length >= 3 : hits >= 2) score = hits / toks.length;
    }
    if (score >= 0.5) out.push({ ...c, score });
  }
  return out.sort((a, b) => b.score - a.score || a.patient_name.length - b.patient_name.length).slice(0, limit);
}
