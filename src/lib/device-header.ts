/**
 * Send this browser's device id with every data request (2026-09).
 *
 * Actions performed in app code already stamp the device onto history
 * (src/lib/audit.ts). Actions performed BY THE DATABASE — organisation role,
 * assignment granted or revoked, module toggled, organisation or money-document
 * retirement, bulk lot status, impersonation start/end — write their own audit
 * row and cannot see the browser, so those rows were blank.
 *
 * The database now reads the device from this request header inside the same
 * transaction, so one definition of "which device acted" covers both paths.
 * The id is not a credential and proves nothing: the bearer token does that.
 */
import { supabase } from '@/integrations/supabase/client';
import { deviceSessionId } from '@/lib/device-session';

let attached = false;

export function attachDeviceHeader(): void {
  if (attached || typeof window === 'undefined') return;
  const id = deviceSessionId();
  if (!id) return;
  try {
    const headers = (supabase as unknown as { rest?: { headers?: Headers } }).rest?.headers;
    // A Headers instance in current client versions; a plain record in older ones.
    if (headers && typeof (headers as Headers).set === 'function') {
      (headers as Headers).set('x-device-session', id);
    } else if (headers) {
      (headers as unknown as Record<string, string>)['x-device-session'] = id;
    }
    attached = true;
  } catch {
    // Never let telemetry plumbing break a data call.
  }
}
