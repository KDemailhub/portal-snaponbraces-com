/**
 * intent-parser — Deterministic, offline-first intent classifier.
 *
 * Runs synchronously (~1ms) before any AI call. Covers ~30 common commands
 * with regex + keyword extraction. Returns confidence ≥ 0.7 only when
 * pattern + entities are unambiguous, so the AI fallback (Gemini Flash via
 * `classify-intent` edge fn) is invoked only for ambiguous / novel utterances.
 *
 * Zero hallucination: this never invents IDs or columns — it just returns
 * { intent, entities }. Resolution to actual records happens in the widgets.
 */

export interface LocalIntent {
  intent: string;
  entities: Record<string, unknown>;
  missing_fields: string[];
  confidence: number;          // 0..1; widget-projection threshold is 0.6
  source: 'local';
}

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15,
  sixteen: 16, eighteen: 18, twenty: 20, thirty: 30,
};

function num(s?: string | null): number | undefined {
  if (!s) return undefined;
  const t = s.toLowerCase().trim();
  if (NUM_WORDS[t] != null) return NUM_WORDS[t];
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? n : undefined;
}

function clean(name: string): string {
  return name
    .replace(/[.,;:!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Try each pattern in priority order; first hit wins. */
export function parseIntent(raw: string): LocalIntent | null {
  const u = raw.trim();
  if (u.length < 2) return null;
  const lower = u.toLowerCase();

  // Anything ending in '?' is an explicit AI question — defer to remote.
  if (u.endsWith('?')) return null;

  // ──────────────────────────────────────────────────────────────────
  // Patient creation
  // ──────────────────────────────────────────────────────────────────
  let m = lower.match(/^(?:add|new|create|register)\s+(?:patient|project)\s+(.+?)(?:\s+(?:age|aged)\s+(\d{1,3}))?\s*$/i);
  if (m) {
    const name = clean(m[1]);
    const age = num(m[2]);
    return {
      intent: 'add_patient',
      entities: { patient_name: name, ...(age != null ? { patient_age: age } : {}) },
      missing_fields: name ? [] : ['patient_name'],
      confidence: 0.95, source: 'local',
    };
  }

  // ──────────────────────────────────────────────────────────────────
  // Schedule / appointments
  // ──────────────────────────────────────────────────────────────────
  if (/^(show|view|open|see)\s+(my\s+)?(schedule|appointments|calendar|today|tomorrow)/i.test(lower)) {
    const when = /tomorrow/.test(lower) ? 'tomorrow' : /today/.test(lower) ? 'today' : /week/.test(lower) ? 'week' : 'today';
    return { intent: 'check_schedule', entities: { range: when }, missing_fields: [], confidence: 0.9, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Invoice creation
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(?:new|create|draft)\s+invoice\s+(?:for\s+)?(.+?)(?:\s+(?:for|amount)\s+\$?(\d+(?:\.\d{1,2})?))?$/i);
  if (m) {
    const patient_name = clean(m[1]);
    const amount = m[2] ? Number(m[2]) : undefined;
    return {
      intent: 'create_invoice',
      entities: { patient_name, ...(amount != null ? { amount } : {}) },
      missing_fields: [], confidence: 0.9, source: 'local',
    };
  }

  // ──────────────────────────────────────────────────────────────────
  // Aligner treatment — start
  //   "start aligner(s) for John with 14 aligners every 7 days [upper|lower|both]"
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(?:start|begin|plan)\s+aligner(?:s|\s+treatment)?\s+(?:for\s+)?(.+?)(?:\s+with\s+(\d+|\w+)\s+aligners?)?(?:\s+every\s+(\d+|\w+)\s+days?)?(?:\s+(upper|lower|both))?\s*$/i);
  if (m) {
    const patient_name = clean(m[1]);
    const total_aligners = num(m[2]);
    const days_per_aligner = num(m[3]);
    const arch = m[4] ?? undefined;
    return {
      intent: 'start_aligner_treatment',
      entities: { patient_name, ...(total_aligners ? { total_aligners } : {}), ...(days_per_aligner ? { days_per_aligner } : {}), ...(arch ? { arch } : {}) },
      missing_fields: [
        ...(total_aligners ? [] : ['total_aligners']),
        ...(days_per_aligner ? [] : ['days_per_aligner']),
      ],
      confidence: 0.85, source: 'local',
    };
  }

  // ──────────────────────────────────────────────────────────────────
  // Aligner — pause / resume / progress
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(pause|hold|stop)\s+aligner(?:s)?\s+(?:for\s+)?(.+?)$/i);
  if (m) {
    return { intent: 'aligner_manage', entities: { patient_name: clean(m[2]), action: 'pause' }, missing_fields: [], confidence: 0.85, source: 'local' };
  }
  m = lower.match(/^(resume|restart|continue)\s+aligner(?:s)?\s+(?:for\s+)?(.+?)$/i);
  if (m) {
    return { intent: 'aligner_manage', entities: { patient_name: clean(m[2]), action: 'resume' }, missing_fields: [], confidence: 0.85, source: 'local' };
  }
  m = lower.match(/^(?:show|view|check)\s+aligner(?:s)?\s+(?:progress\s+)?(?:for\s+)?(.+?)$/i);
  if (m) {
    return { intent: 'aligner_progress', entities: { patient_name: clean(m[1]) }, missing_fields: [], confidence: 0.85, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Clinical finding
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(?:log|add|record|note)\s+(?:a\s+)?(?:finding|note|observation)\s+(?:for\s+)?(.+?)$/i);
  if (m) {
    return { intent: 'log_finding', entities: { patient_name: clean(m[1]) }, missing_fields: [], confidence: 0.9, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Job / production status
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(?:update|change|set)\s+job\s+(\S+)\s+(?:to\s+)?(.+?)$/i);
  if (m) {
    return { intent: 'update_job_status', entities: { job_id: m[1], status: clean(m[2]) }, missing_fields: [], confidence: 0.9, source: 'local' };
  }
  if (/^(show|view|open)\s+(production|jobs?|pipeline)/i.test(lower)) {
    return { intent: 'open_module', entities: { module: 'production' }, missing_fields: [], confidence: 0.9, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Asset / inventory
  // ──────────────────────────────────────────────────────────────────
  if (/^(?:check|view|show)\s+(assets?|files?|inventory|stock)/i.test(lower)) {
    const which = /inventory|stock/.test(lower) ? 'inventory' : 'asset_check';
    return { intent: which === 'inventory' ? 'open_module' : 'asset_check', entities: which === 'inventory' ? { module: 'inventory' } : {}, missing_fields: [], confidence: 0.85, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Capacity
  // ──────────────────────────────────────────────────────────────────
  if (/(capacity|workload|team\s+load|heatmap)/i.test(lower)) {
    return { intent: 'capacity_view', entities: {}, missing_fields: [], confidence: 0.85, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Reports — "report invoices last month", "revenue by clinic", etc.
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(?:report|build\s+report|chart)\s+(?:on\s+|of\s+|for\s+)?(invoices|expenses|patients|production\s*jobs?|appointments)(?:\s+(.*))?$/i);
  if (m) {
    const ent = m[1].replace(/\s+/g, '_');
    const entity = ent === 'production_jobs' || ent === 'production_job' ? 'production_jobs' : ent;
    return {
      intent: 'report_build',
      entities: { entity, question: u },
      missing_fields: [], confidence: 0.9, source: 'local',
    };
  }
  if (/^(?:revenue|sales|earnings|income)\s+(?:by|per|for)/i.test(lower)) {
    return { intent: 'report_build', entities: { entity: 'invoices', question: u }, missing_fields: [], confidence: 0.85, source: 'local' };
  }
  if (/^(?:expenses?|spend|spending)\s+(?:by|per|for)/i.test(lower)) {
    return { intent: 'report_build', entities: { entity: 'expenses', question: u }, missing_fields: [], confidence: 0.85, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Graph / relationships
  // ──────────────────────────────────────────────────────────────────
  m = lower.match(/^(?:show|view|open)\s+(?:the\s+)?graph(?:\s+(?:for|of)\s+(.+))?$/i);
  if (m) {
    if (m[1]) return { intent: 'open_module', entities: { module: 'graph', patient_name: clean(m[1]) }, missing_fields: [], confidence: 0.9, source: 'local' };
    return { intent: 'open_graph', entities: {}, missing_fields: [], confidence: 0.9, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Open known modules ("open billing", "go to messages", "show kanban")
  // ──────────────────────────────────────────────────────────────────
  const moduleMap: Record<string, string> = {
    billing: 'billing', invoices: 'billing', expenses: 'expenses', receipts: 'receipts',
    messages: 'messages', chat: 'messages', notifications: 'notifications',
    kanban: 'kanban', cases: 'kanban', dashboard: 'dashboard',
    appointments: 'appointments', calendar: 'appointments',
    inventory: 'inventory', assets: 'assets', files: 'assets',
    crm: 'crm', team: 'team', settings: 'settings', presets: 'presets',
    consents: 'consents', 'consent forms': 'consents',
    production: 'production', dispatch: 'dispatch',
    finance: 'finance', financial: 'finance', reports: 'finance',
    graph: 'graph', relationships: 'graph',
  };
  m = lower.match(/^(?:open|go\s+to|show|view|take\s+me\s+to)\s+(?:the\s+)?([a-z\s]+?)(?:\s+(?:page|module|view))?$/i);
  if (m) {
    const key = clean(m[1]).toLowerCase();
    const mod = moduleMap[key];
    if (mod) return { intent: 'open_module', entities: { module: mod }, missing_fields: [], confidence: 0.95, source: 'local' };
  }

  // Bare module name — "billing", "kanban", "production" (no verb required)
  const bare = lower.replace(/^the\s+/, '').trim();
  if (moduleMap[bare]) {
    return { intent: 'open_module', entities: { module: moduleMap[bare] }, missing_fields: [], confidence: 0.92, source: 'local' };
  }

  // ──────────────────────────────────────────────────────────────────
  // Brain / knowledge query — defer to remote AI
  // ──────────────────────────────────────────────────────────────────
  if (/^(why|what|how|explain|tell\s+me|search\s+kb|knowledge)/i.test(lower)) {
    return null; // let AI handle
  }

  return null;
}
