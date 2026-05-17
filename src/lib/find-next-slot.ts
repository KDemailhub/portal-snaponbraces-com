/**
 * find-next-slot — pure helper that returns the earliest available slot in a
 * pre-resolved slot list. Used by "Next available" smart-fill on public
 * booking pages so patients don't have to scan the calendar themselves.
 */
export interface Slot { start: string; end: string }

export function findNextSlot(slots: Slot[], fromIso?: string): Slot | null {
  if (!slots || slots.length === 0) return null;
  const from = fromIso ? new Date(fromIso).getTime() : Date.now();
  const future = slots
    .filter((s) => new Date(s.start).getTime() >= from)
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  return future[0] ?? null;
}
