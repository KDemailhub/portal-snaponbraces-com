import { describe, it, expect } from 'vitest'
import { initialStatus, statusAfterVerify, displayStatus } from './inbound-contact'

describe('website message quarantine', () => {
  it('unknown senders wait for email confirmation', () => expect(initialStatus(null)).toBe('pending_verification'))
  it('trusted senders go straight to inbox', () => expect(initialStatus('allowed')).toBe('inbox'))
  it('blocked senders go straight to junk', () => expect(initialStatus('blocked')).toBe('junk'))
  it('confirmed message moves to inbox', () => expect(statusAfterVerify(null, false)).toBe('inbox'))
  it('blocked sender stays in junk even after confirming', () => expect(statusAfterVerify('blocked', false)).toBe('junk'))
  it('expired confirmation lands in junk', () => expect(statusAfterVerify(null, true)).toBe('junk'))
  it('unconfirmed after 30 minutes shows as junk', () => {
    const past = new Date(Date.now() - 31 * 60_000).toISOString()
    expect(displayStatus('pending_verification', past)).toBe('junk')
    expect(displayStatus('pending_verification', new Date(Date.now() + 60_000).toISOString())).toBe('pending_verification')
  })
})
