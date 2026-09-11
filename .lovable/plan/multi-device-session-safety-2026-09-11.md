# Multi-device session safety

## Goal
Allow clinicians to use the same account on separate trusted devices without blocking work, while making unfamiliar concurrent use visible and giving the user a real way to end other sessions.

## Changes
- Replace the single shared session claim with one live record per device, including heartbeat and expiry.
- Keep the “Also open on another device” notice dismissible and non-blocking; defer it during saves, uploads, and submissions, and fully unmount it when hidden.
- Add a server-verified “Sign out other devices” action that invalidates every other login while preserving the current device.
- Record the acting device/session identifier through the shared audit path for sensitive actions.
- Remove abandoned device records automatically and ensure sign-out removes the current device record.

## Safety and verification
- Preserve row-level isolation so users can only see and manage their own device records.
- Take access-parity snapshots before and after the database change and stop if any access cell changes.
- Add focused tests for device detection, notice deferral/dismissal, expiry, and other-device sign-out.
- Verify the signed-in flow in the preview, then check tests and the current build signal.

## Technical details
- Apply one database migration for the per-device key, heartbeat/expiry data, guarded session revocation function, grants, and policies.
- Use the current browser identifier for device continuity and the current authenticated session identity for revocation.
- Keep email and unrelated access/business rules unchanged.
