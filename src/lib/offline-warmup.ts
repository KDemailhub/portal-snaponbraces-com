/**
 * Offline cache WARM-UP (Tier C) — the difference between an offline mode that
 * works and one that only works if the clinician remembered to pre-browse.
 *
 * On sign-in, while online, this proactively fills the four allow-listed
 * surfaces so an installed app opened later without a network still shows the
 * reader their own work:
 *
 *   inbox             — one snapshot (get_my_inbox)
 *   projects-list     — one snapshot (their visible projects + phases + plans)
 *   appointments-week — THIS week and NEXT week, so today and tomorrow are
 *                       covered even across a week boundary (2 of the 3 slots)
 *   project-detail    — the patients who have appointments TODAY or TOMORROW,
 *                       up to the existing LRU cap of 10
 *
 * Same allow-list, same caps, same per-user keying, same access fingerprint —
 * every write goes through saveSnapshot(), which enforces all of it. This
 * module adds no new cache surface and cannot persist anything a visit
 * wouldn't.
 *
 * RULES (binding):
 *  - Once per session per user. A failed warm-up is not retried until the next
 *    session, so a sick network never causes a query storm.
 *  - Only while the connection sensor reports 'online'. If the device is
 *    offline at sign-in, nothing is marked warmed and the next transition to
 *    online warms instead.
 *  - Runs AFTER the access fingerprint is established — saveSnapshot silently
 *    refuses before that, so we revalidate first and abort if it cannot be
 *    computed.
 *  - NEVER during impersonation: a view-as session must not fill the device
 *    cache under another user's key.
 *  - Best-effort: one surface failing does not block the others or the app.
 */
import { format, addDays, startOfWeek } from 'date-fns';
import { saveSnapshot, evictSnapshot, revalidateAccessFingerprint } from '@/lib/offline-cache';
import { connectionState } from '@/hooks/useConnectionStatus';
import { isViewingAs } from '@/lib/impersonation-session';
import {
  fetchInboxPayload,
  fetchProjectsListPayload,
  fetchAppointmentsRangePayload,
  fetchProjectDetailPayload,
} from '@/lib/offline-warmup-fetchers';

export const WARMUP_INBOX_LIMIT = 100;
/** project-detail is LRU-capped at 10 per user; never warm beyond the cap. */
export const WARMUP_MAX_PROJECT_DETAILS = 10;

export type WarmupResult =
  | { status: 'warmed'; surfaces: string[] }
  | { status: 'skipped'; reason: string };

let warmedUserId: string | null = null;
let running = false;

/** Test hook — resets the once-per-session latch. */
export function resetOfflineWarmupForTests() {
  warmedUserId = null;
  running = false;
}

async function runWithConcurrency(tasks: Array<() => Promise<void>>, limit = 2): Promise<void> {
  const queue = [...tasks];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length > 0) {
      const task = queue.shift()!;
      await task();
    }
  });
  await Promise.all(workers);
}

export async function warmOfflineCache(opts: {
  userId: string;
  isAdmin: boolean;
  canAccessPatient: (p: any) => boolean;
}): Promise<WarmupResult> {
  const { userId } = opts;
  if (!userId) return { status: 'skipped', reason: 'no-user' };
  if (isViewingAs()) return { status: 'skipped', reason: 'impersonating' };
  if (warmedUserId === userId) return { status: 'skipped', reason: 'already-warmed-this-session' };
  if (running) return { status: 'skipped', reason: 'already-running' };
  // Offline at sign-in: do NOT latch — the next online transition should warm.
  if (connectionState() !== 'online') return { status: 'skipped', reason: 'not-online' };

  running = true;
  warmedUserId = userId;
  const warmed: string[] = [];

  try {
    // saveSnapshot refuses to persist before the access fingerprint exists.
    // Establish (or re-establish) it first; if it cannot be computed we are
    // offline or sessionless, and every save would silently no-op — abort.
    const fp = await revalidateAccessFingerprint(userId);
    if (fp === 'unknown') return { status: 'skipped', reason: 'fingerprint-unknown' };

    const today = new Date();
    const todayStr = format(today, 'yyyy-MM-dd');
    const tomorrowStr = format(addDays(today, 1), 'yyyy-MM-dd');
    const thisWeek = startOfWeek(today, { weekStartsOn: 1 });
    const nextWeek = addDays(thisWeek, 7);

    const weekAppointments: any[] = [];

    const tasks: Array<() => Promise<void>> = [
      async () => {
        const rows = await fetchInboxPayload(WARMUP_INBOX_LIMIT);
        await saveSnapshot('inbox', `limit-${WARMUP_INBOX_LIMIT}`, userId, rows);
        warmed.push('inbox');
      },
      async () => {
        const payload = await fetchProjectsListPayload({
          isAdmin: opts.isAdmin,
          canAccessPatient: opts.canAccessPatient,
        });
        await saveSnapshot('projects-list', 'mine', userId, payload);
        warmed.push('projects-list');
      },
      ...[thisWeek, nextWeek].map((wk) => async () => {
        const key = format(wk, 'yyyy-MM-dd');
        const range = await fetchAppointmentsRangePayload(wk, addDays(wk, 6));
        await saveSnapshot('appointments-week', key, userId, { weekStart: key, ...range });
        weekAppointments.push(...range.appointments);
        warmed.push(`appointments-week:${key}`);
      }),
    ];

    await runWithConcurrency(tasks, 2);

    // Project details for the patients the clinician is actually scheduled to
    // see today or tomorrow — the visits most likely to lose connectivity
    // mid-consult. Bounded by the registry's LRU cap of 10.
    const scheduledIds = [
      ...new Set(
        weekAppointments
          .filter((a) => a.appointment_date === todayStr || a.appointment_date === tomorrowStr)
          .map((a) => a.patient_id)
          .filter(Boolean),
      ),
    ].slice(0, WARMUP_MAX_PROJECT_DETAILS);

    await runWithConcurrency(
      scheduledIds.map((patientId) => async () => {
        const payload = await fetchProjectDetailPayload(patientId);
        if (payload) {
          await saveSnapshot('project-detail', patientId, userId, payload);
          warmed.push(`project-detail:${patientId}`);
        } else {
          // Gone or archived server-side — never keep a device copy.
          await evictSnapshot('project-detail', patientId, userId);
        }
      }),
      2,
    );

    return { status: 'warmed', surfaces: warmed };
  } catch {
    // Best-effort by contract; partial warmth is still useful warmth.
    return { status: 'warmed', surfaces: warmed };
  } finally {
    running = false;
  }
}
