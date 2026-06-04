// Parse OnyxCeph CSV data (UTF-16 tab-separated with quotes)

export interface IPRStepData {
  step: string;
  values: Record<string, number | null>; // e.g. "18d" -> 0.20
}

export interface IPRData {
  maxilla: {
    headers: string[];
    steps: IPRStepData[];
  };
  mandible: {
    headers: string[];
    steps: IPRStepData[];
  };
}

export interface ToothMovementData {
  maxilla: {
    teeth: string[];
    parameters: Record<string, Record<string, number | null>>;
  };
  mandible: {
    teeth: string[];
    parameters: Record<string, Record<string, number | null>>;
  };
  /** Teeth detected as extracted (all movement cells blank or zero across rows). */
  extractions?: { maxilla: string[]; mandible: string[] };
}

// Contact IPR: combined mesial of one tooth + distal of adjacent tooth
export interface ContactIPR {
  tooth1: string;
  tooth2: string;
  value: number;
  step: string;
}

// ---------------------------------------------------------------------------
// Orthodontic helpers — extraction awareness
//
// When a tooth is extracted the IPR contacts adjacent to the missing tooth
// no longer exist (the space is closed by bodily movement, not stripping).
// We detect extractions from the source CSV and use this set everywhere the
// data is rendered so we never plot phantom contacts or zero-spikes.
// ---------------------------------------------------------------------------

export const UPPER_TEETH_ORDER = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
export const LOWER_TEETH_ORDER = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];

/**
 * A tooth column is considered extracted when every movement parameter cell
 * is empty / null / 0 — matches both OnyxCeph exports (blank = Option A) and
 * (0 = Option B) of the same record.
 */
export function detectExtractions(movement: ToothMovementData): { maxilla: string[]; mandible: string[] } {
  // IMPORTANT (clinical correctness):
  // A tooth with no movement deltas in the CSV does NOT mean it is extracted.
  // OnyxCeph leaves cells blank when a tooth simply has no planned movement,
  // or when only baseline values exist. Auto-marking these as "extracted"
  // wrongly strikes them out red and hides their IPR contacts.
  //
  // Extractions are now an explicit user annotation (see toothAnnotations →
  // 'extraction' in IPRQuadrantDiagram). This function is kept for API
  // compatibility and returns no auto-detected extractions.
  void movement;
  return { maxilla: [], mandible: [] };
}

export function isExtracted(extractions: { maxilla: string[]; mandible: string[] } | undefined, tooth: string): boolean {
  if (!extractions) return false;
  return extractions.maxilla.includes(tooth) || extractions.mandible.includes(tooth);
}

function cleanText(text: string): string {
  // Remove BOM, null bytes, extra spaces between chars (UTF-16 artifact)
  return text
    .replace(/\uFEFF/g, '')
    .replace(/\0/g, '')
    .replace(/"/g, '')
    .trim();
}

function parseCSVContent(content: string): string[][] {
  const lines = content.split(/\r?\n/).filter(line => line.trim().length > 0);
  return lines.map(line => {
    return line.split('\t').map(cell => cleanText(cell));
  });
}

export function parseIPRCSV(content: string): IPRData {
  const rows = parseCSVContent(content);
  
  const result: IPRData = {
    maxilla: { headers: [], steps: [] },
    mandible: { headers: [], steps: [] },
  };

  let currentArch: 'maxilla' | 'mandible' | null = null;
  let headers: string[] = [];

  for (const row of rows) {
    const firstCell = row[0]?.toLowerCase() || '';
    
    if (firstCell.includes('maxilla')) {
      currentArch = 'maxilla';
      headers = [];
      continue;
    }
    if (firstCell.includes('mandible') || firstCell.includes('mandibula')) {
      currentArch = 'mandible';
      headers = [];
      continue;
    }

    if (!currentArch) continue;

    if (firstCell.includes('[mm]') || firstCell.includes('mm')) {
      headers = row.slice(1).map(h => h.trim()).filter(Boolean);
      result[currentArch].headers = headers;
      continue;
    }

    if (firstCell.includes('step') || firstCell.includes('total')) {
      const stepName = row[0]?.trim() || '';
      const values: Record<string, number | null> = {};
      
      for (let i = 1; i < row.length && i - 1 < headers.length; i++) {
        const val = row[i]?.trim();
        values[headers[i - 1]] = val && val !== '' ? parseFloat(val) : null;
      }

      result[currentArch].steps.push({ step: cleanText(stepName), values });
    }
  }

  return result;
}

export function parseToothMovementCSV(content: string): ToothMovementData {
  const rows = parseCSVContent(content);
  
  const result: ToothMovementData = {
    maxilla: { teeth: [], parameters: {} },
    mandible: { teeth: [], parameters: {} },
  };

  let currentArch: 'maxilla' | 'mandible' | null = null;
  let teeth: string[] = [];

  for (const row of rows) {
    const firstCell = row[0]?.toLowerCase() || '';
    
    if (firstCell.includes('maxilla')) {
      currentArch = 'maxilla';
      teeth = [];
      continue;
    }
    if (firstCell.includes('mandible') || firstCell.includes('mandibula')) {
      currentArch = 'mandible';
      teeth = [];
      continue;
    }

    if (!currentArch) continue;

    if (firstCell.includes('tooth') || firstCell === 'tooth') {
      teeth = row.slice(1).map(t => t.trim()).filter(Boolean);
      result[currentArch].teeth = teeth;
      continue;
    }

    // Parameter row
    const paramName = cleanText(row[0] || '');
    if (paramName && teeth.length > 0) {
      const values: Record<string, number | null> = {};
      for (let i = 1; i < row.length && i - 1 < teeth.length; i++) {
        const val = row[i]?.trim();
        values[teeth[i - 1]] = val && val !== '' ? parseFloat(val) : null;
      }
      result[currentArch].parameters[paramName] = values;
    }
  }

  return result;
}

// Get IPR at contact points between adjacent teeth
export function getContactIPR(
  iprData: IPRData,
  arch: 'maxilla' | 'mandible',
  stepIndex: number,
  extractions?: { maxilla: string[]; mandible: string[] },
): ContactIPR[] {
  const archData = iprData[arch];
  if (!archData.steps[stepIndex]) return [];
  
  const step = archData.steps[stepIndex];
  const contacts: ContactIPR[] = [];
  const teethOrder = arch === 'maxilla' ? UPPER_TEETH_ORDER : LOWER_TEETH_ORDER;
  const extractedSet = new Set<string>(arch === 'maxilla' ? (extractions?.maxilla ?? []) : (extractions?.mandible ?? []));
  
  for (let i = 0; i < teethOrder.length - 1; i++) {
    const toothA = teethOrder[i];
    const toothB = teethOrder[i + 1];

    // Orthodontic rule: if either tooth of a contact pair is extracted there
    // is no inter-proximal contact to strip — skip the pair entirely so the
    // diagram never shows phantom IPR adjacent to a missing tooth.
    if (extractedSet.has(toothA) || extractedSet.has(toothB)) continue;
    
    // Contact is between mesial of A and distal of B (when going from distal to mesial direction)
    // Actually: for right side teeth (18-11, 48-41), mesial is toward midline
    // For left side (21-28, 31-38), mesial is toward midline
    // Contact between adjacent teeth: mesial surface of the more-distal tooth + distal surface of the more-mesial tooth
    
    // Midline pairs (11–21 and 41–31): both sides face each other with their
    // mesial surfaces — `Xm + Ym`.
    // Right of midline (teeth 18→11 / 48→41): toothA is the more-distal tooth,
    // so its mesial faces toothB's distal — `Am + Bd`.
    // Left of midline (teeth 21→28 / 31→38): traversal flips — toothA is the
    // more-mesial tooth, so its distal faces toothB's mesial — `Ad + Bm`.
    // Without this branch all left-arch contacts silently render as 0.
    let valA: number | null = null;
    let valB: number | null = null;

    const isMidline = (toothA === '11' && toothB === '21') || (toothA === '41' && toothB === '31');
    const leftOfMidline = (arch === 'maxilla' && toothA.startsWith('2')) ||
                          (arch === 'mandible' && toothA.startsWith('3'));

    if (isMidline) {
      valA = step.values[`${toothA}m`] ?? null;
      valB = step.values[`${toothB}m`] ?? null;
    } else if (leftOfMidline) {
      valA = step.values[`${toothA}d`] ?? null;
      valB = step.values[`${toothB}m`] ?? null;
    } else {
      valA = step.values[`${toothA}m`] ?? null;
      valB = step.values[`${toothB}d`] ?? null;
    }
    
    const combined = (valA || 0) + (valB || 0);
    if (combined > 0) {
      contacts.push({
        tooth1: toothA,
        tooth2: toothB,
        value: Math.round(combined * 100) / 100,
        step: step.step,
      });
    }
  }
  
  return contacts;
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result);
    };
    reader.onerror = reject;
    // Try UTF-16 LE first (OnyxCeph default), fallback to UTF-8
    reader.readAsText(file, 'utf-16le');
  });
}

export function readFileAsTextUTF8(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsText(file, 'utf-8');
  });
}

// Combined CSV: contains both IPR (Strip Mesial/Distal) and movement data in one file
export interface CombinedCSVResult {
  ipr: IPRData;
  movement: ToothMovementData;
}

export function createBlankIPRFromMovement(movement: ToothMovementData): IPRData {
  const blank: IPRData = {
    maxilla: { headers: [], steps: [] },
    mandible: { headers: [], steps: [] },
  };

  (['maxilla', 'mandible'] as const).forEach((arch) => {
    const teethForArch = movement[arch]?.teeth || [];
    if (teethForArch.length === 0) return;
    const headers: string[] = [];
    const values: Record<string, number | null> = {};
    teethForArch.forEach((t) => {
      headers.push(`${t}m`, `${t}d`);
      values[`${t}m`] = null;
      values[`${t}d`] = null;
    });
    blank[arch] = { headers, steps: [{ step: 'Total', values }] };
  });

  return blank;
}

// Normalize parameter names from combined CSV to match ToothMovementChart expectations
function normalizeParamName(name: string): string {
  const map: Record<string, string> = {
    'inclination': 'Inclination +/- [°]',
    'angulation': 'Angulation +/- [°]',
    'rotation': 'Rotation +/- [°]',
    'mesial': 'Mesial +/- [mm]',
    'vestibular': 'Vestibular +/- [mm]',
    'occlusal': 'Occlusal +/- [mm]',
  };
  const lower = name.toLowerCase();
  for (const [key, val] of Object.entries(map)) {
    if (lower.includes(key)) return val;
  }
  return name;
}

export function parseCombinedCSV(content: string): CombinedCSVResult {
  const rows = parseCSVContent(content);

  const ipr: IPRData = {
    maxilla: { headers: [], steps: [] },
    mandible: { headers: [], steps: [] },
  };

  const movement: ToothMovementData = {
    maxilla: { teeth: [], parameters: {} },
    mandible: { teeth: [], parameters: {} },
  };

  let currentArch: 'maxilla' | 'mandible' | null = null;
  let teeth: string[] = [];

  for (const row of rows) {
    const firstCell = row[0]?.toLowerCase() || '';

    if (firstCell.includes('maxilla')) {
      currentArch = 'maxilla';
      teeth = [];
      continue;
    }
    if (firstCell.includes('mandible') || firstCell.includes('mandibula')) {
      currentArch = 'mandible';
      teeth = [];
      continue;
    }

    if (!currentArch) continue;

    if (firstCell.includes('tooth') || firstCell === 'tooth') {
      teeth = row.slice(1).map(t => t.trim()).filter(Boolean);
      movement[currentArch].teeth = teeth;
      continue;
    }

    // Strip Mesial → IPR mesial values
    if (firstCell.includes('strip mesial')) {
      const headers: string[] = [];
      const values: Record<string, number | null> = {};
      teeth.forEach((t, i) => {
        const key = `${t}m`;
        headers.push(key);
        const val = row[i + 1]?.trim();
        values[key] = val && val !== '' ? parseFloat(val) : null;
      });
      ipr[currentArch].headers = [...new Set([...ipr[currentArch].headers, ...headers])];
      if (ipr[currentArch].steps.length === 0) {
        ipr[currentArch].steps.push({ step: 'Total', values: {} });
      }
      Object.assign(ipr[currentArch].steps[0].values, values);
      continue;
    }

    // Strip Distal → IPR distal values
    if (firstCell.includes('strip distal')) {
      const headers: string[] = [];
      const values: Record<string, number | null> = {};
      teeth.forEach((t, i) => {
        const key = `${t}d`;
        headers.push(key);
        const val = row[i + 1]?.trim();
        values[key] = val && val !== '' ? parseFloat(val) : null;
      });
      ipr[currentArch].headers = [...new Set([...ipr[currentArch].headers, ...headers])];
      if (ipr[currentArch].steps.length === 0) {
        ipr[currentArch].steps.push({ step: 'Total', values: {} });
      }
      Object.assign(ipr[currentArch].steps[0].values, values);
      continue;
    }

    // Movement parameters (any non-strip row with data)
    const paramName = cleanText(row[0] || '');
    if (paramName && teeth.length > 0 && !firstCell.includes('strip')) {
      const normalized = normalizeParamName(paramName);
      const paramValues: Record<string, number | null> = {};
      for (let i = 1; i < row.length && i - 1 < teeth.length; i++) {
        const val = row[i]?.trim();
        paramValues[teeth[i - 1]] = val && val !== '' ? parseFloat(val) : null;
      }
      movement[currentArch].parameters[normalized] = paramValues;
    }
  }

  // Ensure both arches always have at least an empty IPR step when movement
  // teeth are present. Some OnyxCeph exports omit Strip Mesial/Distal rows
  // entirely; downstream renderers should still show the IPR grid (blank)
  // rather than a "No IPR data" placeholder.
  (['maxilla', 'mandible'] as const).forEach((arch) => {
    const teethForArch = movement[arch].teeth;
    if (teethForArch.length > 0 && ipr[arch].steps.length === 0) {
      const blank = createBlankIPRFromMovement(movement);
      ipr[arch] = blank[arch];
    }
  });

  return { ipr, movement };
}

// Attach extraction metadata to a freshly-parsed combined result so every
// downstream renderer (IPR diagrams, movement chart, feasibility importer)
// can react without re-deriving it.
export function withExtractions(result: CombinedCSVResult): CombinedCSVResult & { extractions: { maxilla: string[]; mandible: string[] } } {
  const extractions = detectExtractions(result.movement);
  return { ...result, movement: { ...result.movement, extractions }, extractions };
}

/**
 * Total aligner stages per arch — counts the IPR step rows. Falls back to 0
 * when the CSV did not include a Strip Mesial/Distal block.
 */
export function countStages(ipr: IPRData): { upper: number; lower: number } {
  const countPopulatedSteps = (steps: IPRStepData[] | undefined) => {
    const populated = (steps || []).filter((step) =>
      Object.values(step.values || {}).some((value) => typeof value === 'number' && value > 0),
    );
    return populated.length;
  };

  return {
    upper: countPopulatedSteps(ipr.maxilla.steps),
    lower: countPopulatedSteps(ipr.mandible.steps),
  };
}
