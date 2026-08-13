/**
 * appointment-status.ts — the single documented vocabulary for
 * `appointments.status`.
 *
 * Three words were live in the database at once ('scheduled', 'confirmed',
 * 'pending_confirmation') and several screens filtered on a SUBSET, so an
 * appointment could vanish from a list purely because of the word in its
 * status column. One screen even filtered on 'pending', which has never
 * existed. Every appointment status filter should now import from here.
 *
 * STATE MACHINE
 *
 *   pending_confirmation ──▶ scheduled ──▶ confirmed ──▶ checked_in
 *            │                                              │
 *            └──▶ rejected                                  ▼
 *                                                      in_progress
 *                                                           │
 *                                                           ▼
 *                                                       completed
 *
 *   cancelled and no_show are terminal and reachable from any open state.
 */

export const APPOINTMENT_STATUSES = [
  'pending_confirmation',
  'scheduled',
  'confirmed',
  'checked_in',
  'in_progress',
  'completed',
  'cancelled',
  'rejected',
  'no_show',
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Allowed forward transitions. cancelled / no_show are always allowed from an open state. */
export const APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending_confirmation: ['scheduled', 'rejected', 'cancelled'],
  scheduled: ['confirmed', 'checked_in', 'cancelled', 'no_show'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['in_progress', 'completed', 'cancelled', 'no_show'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  rejected: [],
  no_show: [],
};

/** Nothing more will happen to these. */
export const TERMINAL_STATUSES: AppointmentStatus[] = [
  'completed', 'cancelled', 'rejected', 'no_show',
];

/** Still live: it occupies a slot and someone is expected to act on it. */
export const OPEN_STATUSES: AppointmentStatus[] = [
  'pending_confirmation', 'scheduled', 'confirmed', 'checked_in', 'in_progress',
];

/** Booked and expected to happen — excludes anything awaiting a decision. */
export const BOOKED_STATUSES: AppointmentStatus[] = [
  'scheduled', 'confirmed', 'checked_in', 'in_progress',
];

/** Waiting on a human to confirm or approve it. */
export const AWAITING_CONFIRMATION_STATUSES: AppointmentStatus[] = [
  'pending_confirmation', 'scheduled',
];

/** Physically present / being seen. */
export const IN_CLINIC_STATUSES: AppointmentStatus[] = ['checked_in', 'in_progress'];

export const isTerminalStatus = (s?: string | null) =>
  TERMINAL_STATUSES.includes((s || '') as AppointmentStatus);
export const isOpenStatus = (s?: string | null) =>
  OPEN_STATUSES.includes((s || '') as AppointmentStatus);
export const canTransition = (from?: string | null, to?: string | null) =>
  (APPOINTMENT_TRANSITIONS[(from || '') as AppointmentStatus] || []).includes(
    (to || '') as AppointmentStatus,
  );