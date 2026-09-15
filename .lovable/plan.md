# Reliable published-app updates

## Goal
Make the published portal discover a newly deployed version promptly and consistently, while preserving the existing offline fallback and never replacing the app during a half-filled form.

## Changes
- Strengthen the single update registrar so it checks immediately on launch, when the app returns to the foreground, when the browser reconnects, and at a short bounded interval while open.
- Close timing gaps around workers that become ready during registration, and ensure only one reload prompt is raised per waiting version.
- Keep the current explicit **Reload** choice; no forced mid-session refresh or silent content loss.
- Make the prompt more dependable on desktop, mobile, and installed home-screen use without enabling workers in preview or development.

## Verification
- Confirm the emitted worker still passes the existing offline/cache safety guard.
- Exercise update-ready behavior with focused automated tests or a browser worker simulation.
- Recheck the published and custom-domain responses to separate deployment freshness from browser caching.

## Important distinction
A worker can only offer a version that has actually been published. Preview changes still require **Update** in the Publish dialog before the domain can receive them.

## Technical details
The page and worker already use `no-cache`, so the main defect is discovery cadence rather than HTTP history. The registrar currently performs no explicit launch check and polls only hourly. The fix adds throttled lifecycle-triggered checks and robust waiting-worker detection while retaining `skipWaiting: false` and user-controlled activation.
