/**
 * route-target-hint — map the current pathname to a QuickCapture `targetHint`.
 *
 * The hint is consumed downstream by AI Review (in the Inbox) to bias which
 * destination chip is suggested first when converting a capture into a real
 * record. It is purely a label hint — never a filter or a hard route.
 */
export function targetHintForPath(pathname: string): string | undefined {
  if (!pathname) return undefined;
  const p = pathname.toLowerCase();

  // Most specific first
  if (p.startsWith('/billing')) return 'invoice';
  if (p.startsWith('/receipts')) return 'receipt';
  if (p.startsWith('/expenses')) return 'expense';
  if (p.startsWith('/appointments') || p.startsWith('/calendar')) return 'appointment';
  if (p.startsWith('/production')) return 'production_job';
  if (p.startsWith('/aligner')) return 'aligner';
  if (p.startsWith('/inventory') || p.startsWith('/lots')) return 'lot';
  if (p.startsWith('/clinical') || p.includes('/notes')) return 'finding';
  if (p.startsWith('/plan') || p.includes('/treatment-plan')) return 'plan_section';
  if (p.startsWith('/kanban')) return 'kanban_card';
  if (p.startsWith('/inbox')) return 'inbox_item';
  if (p.startsWith('/patient/') || p.startsWith('/patients')) return 'patient';
  if (p.startsWith('/crm') || p.startsWith('/contacts')) return 'contact';
  if (p.startsWith('/messages') || p.startsWith('/communication')) return 'message';
  if (p.startsWith('/dashboard') || p === '/') return undefined;

  return undefined;
}
