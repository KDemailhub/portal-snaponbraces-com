/**
 * One status vocabulary for the whole app.
 *
 * Every module used to pick its own Tailwind palette colour for the same idea
 * ("green-600" here, "emerald-500" there), so the same state read differently
 * per screen and dark mode was uneven. This maps every status string the app
 * actually stores onto a small set of semantic tones backed by design tokens,
 * so a colour change is a one-line edit here.
 */
export type StatusTone =
  | 'neutral'   // draft, unknown
  | 'info'      // scheduled, submitted, sent, published
  | 'progress'  // in progress, ongoing, production
  | 'hold'      // on hold, awaiting, pending
  | 'success'   // done, approved, paid, delivered
  | 'danger';   // overdue, rejected, cancelled, failed

const TONE_CLASS: Record<StatusTone, string> = {
  neutral: 'bg-muted text-muted-foreground border-border',
  info: 'bg-info/10 text-info border-info/30',
  progress: 'bg-primary/10 text-primary border-primary/30',
  hold: 'bg-warning/15 text-warning border-warning/30',
  success: 'bg-success/15 text-success border-success/30',
  danger: 'bg-destructive/10 text-destructive border-destructive/30',
};

/** Solid variant, for kanban headers and strips that need more weight. */
const TONE_SOLID: Record<StatusTone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  info: 'bg-info text-info-foreground',
  progress: 'bg-primary text-primary-foreground',
  hold: 'bg-warning text-warning-foreground',
  success: 'bg-success text-success-foreground',
  danger: 'bg-destructive text-destructive-foreground',
};

const TONE_DOT: Record<StatusTone, string> = {
  neutral: 'bg-muted-foreground',
  info: 'bg-info',
  progress: 'bg-primary',
  hold: 'bg-warning',
  success: 'bg-success',
  danger: 'bg-destructive',
};

const MAP: Record<string, StatusTone> = {
  // generic lifecycle
  draft: 'neutral', new: 'neutral', unknown: 'neutral', inactive: 'neutral', archived: 'neutral',
  published: 'info', sent: 'info', submitted: 'info', scheduled: 'info', booked: 'info', open: 'info',
  requested: 'hold', pending: 'hold', awaiting: 'hold', awaiting_approval: 'hold', hold: 'hold',
  on_hold: 'hold', 'on hold': 'hold', partial: 'hold', unpaid: 'hold', due: 'hold',
  in_progress: 'progress', 'in progress': 'progress', ongoing: 'progress', active: 'progress',
  processing: 'progress', production: 'progress', in_production: 'progress', designing: 'progress',
  shipped: 'progress', in_transit: 'progress', converted: 'progress',
  approved: 'success', accepted: 'success', completed: 'success', complete: 'success', done: 'success',
  paid: 'success', delivered: 'success', received: 'success', confirmed: 'success', signed: 'success',
  handed_over: 'success', closed: 'success',
  rejected: 'danger', declined: 'danger', cancelled: 'danger', canceled: 'danger', failed: 'danger',
  overdue: 'danger', expired: 'danger', revoked: 'danger', no_show: 'danger', 'no-show': 'danger',
};

export function statusTone(status: string | null | undefined): StatusTone {
  if (!status) return 'neutral';
  const key = String(status).trim().toLowerCase().replace(/\s+/g, '_');
  return MAP[key] ?? MAP[key.replace(/_/g, ' ')] ?? 'neutral';
}

/** Outlined pill classes for a status (default treatment everywhere). */
export function statusClass(status: string | null | undefined): string {
  return TONE_CLASS[statusTone(status)];
}

/** Solid pill classes for a status. */
export function statusSolidClass(status: string | null | undefined): string {
  return TONE_SOLID[statusTone(status)];
}

/** Dot colour for a status (list rows, timelines). */
export function statusDotClass(status: string | null | undefined): string {
  return TONE_DOT[statusTone(status)];
}

export function toneClass(tone: StatusTone, solid = false): string {
  return solid ? TONE_SOLID[tone] : TONE_CLASS[tone];
}

/** "in_progress" -> "In progress" */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return '—';
  const s = String(status).replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}