/**
 * @vitest-environment jsdom
 *
 * Cover for the multi-device session notice. The old lock treated any second
 * browser as a takeover; these tests pin the replacement rules: only LIVE rows
 * from OTHER devices count, this device never notices itself, and an abandoned
 * device stops counting once its record has expired.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { deviceSessionId, describeDevice, isLiveDeviceRow, otherLiveDevices } from './device-session';

const future = new Date(Date.now() + 60_000).toISOString();
const past = new Date(Date.now() - 60_000).toISOString();

describe('device identity', () => {
  beforeEach(() => localStorage.clear());

  it('keeps one stable id per browser', () => {
    const first = deviceSessionId();
    expect(first).toBeTruthy();
    expect(deviceSessionId()).toBe(first);
  });
});

describe('liveness', () => {
  it('counts a record that has not expired', () => {
    expect(isLiveDeviceRow({ expires_at: future })).toBe(true);
  });

  it('ignores an abandoned record', () => {
    expect(isLiveDeviceRow({ expires_at: past })).toBe(false);
  });
});

describe('other devices', () => {
  it('never reports this device as another one', () => {
    const rows = [{ session_id: 'me', user_agent: null, expires_at: future }];
    expect(otherLiveDevices(rows, 'me')).toEqual([]);
  });

  it('reports a live second device', () => {
    const rows = [
      { session_id: 'me', user_agent: null, expires_at: future },
      { session_id: 'laptop', user_agent: 'Macintosh', expires_at: future },
    ];
    expect(otherLiveDevices(rows, 'me').map((r) => r.session_id)).toEqual(['laptop']);
  });

  it('does not report a device whose record has expired', () => {
    const rows = [
      { session_id: 'me', user_agent: null, expires_at: future },
      { session_id: 'old-ipad', user_agent: 'iPad', expires_at: past },
    ];
    expect(otherLiveDevices(rows, 'me')).toEqual([]);
  });

  it('survives a failed read without inventing a device', () => {
    expect(otherLiveDevices(null, 'me')).toEqual([]);
  });
});

describe('device wording', () => {
  it('names familiar devices in plain language', () => {
    expect(describeDevice('Mozilla/5.0 (iPad; CPU OS 17)')).toBe('an iPad');
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('a Mac');
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0)')).toBe('a Windows computer');
  });

  it('falls back safely with no information', () => {
    expect(describeDevice(null)).toBe('another device');
  });
});
