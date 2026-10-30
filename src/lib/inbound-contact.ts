/** Pure rules for the public contact quarantine (no server imports, so it is testable). */
export type SenderTrust = 'allowed' | 'blocked' | null
export type InboundStatus = 'pending_verification' | 'junk' | 'inbox'

export const VERIFY_WINDOW_MINUTES = 30
export const MAX_SUBMISSIONS_PER_HOUR = 3

/** Where a new submission lands before any confirmation. */
export function initialStatus(trust: SenderTrust): InboundStatus {
  if (trust === 'allowed') return 'inbox'
  if (trust === 'blocked') return 'junk'
  return 'pending_verification'
}

/** Where a confirmed message lands. A blocked sender stays in Junk even after confirming. */
export function statusAfterVerify(trust: SenderTrust, expired: boolean): InboundStatus {
  if (expired) return 'junk'
  return trust === 'blocked' ? 'junk' : 'inbox'
}

/** Unconfirmed messages are shown as Junk once their confirmation window has passed. */
export function displayStatus(status: InboundStatus, expiresAt: string | null, now = Date.now()): InboundStatus {
  if (status === 'pending_verification' && expiresAt && new Date(expiresAt).getTime() < now) return 'junk'
  return status
}

export async function hashToken(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('')
}
