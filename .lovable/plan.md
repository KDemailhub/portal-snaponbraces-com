# Hidden Embedded Viewer — a new plan section type

## What you get

A new plan section called **Embedded Viewer**. As admin/superadmin you paste a link, give it a title, save and publish. Everyone else — staff, doctor, patient portal, public shareable link — sees the live viewer inside the plan, can expand it to full screen, and never sees the address. The link is stored away from the plan content so it is not part of anything a viewer's browser receives.

Because it is a real section type, it behaves like every other section: it can be added to any plan preset, appears as its own tab/group, can be reordered, appears multiple times in one plan, and shows up in the shared/printed plan the same way.

## Things you should know up front (plain language)

1. **Only the patient-style links will work.** I checked both of your samples live:
   - `patient.smileinspector.io/...` — loads fine inside our page. Good.
   - `viewer.smileinspector.io/...` — that site explicitly forbids being shown inside another site and also demands a Smile Inspector login. No product on earth can embed it; it will always show their error page. So the save form only accepts links from an approved list of hosts (starting with `patient.smileinspector.io`) and refuses others with a clear message. You can extend the approved list later from Admin settings.
2. **The blue "open" icon** exists on the viewer.* app, not on the patient link — so no masking is needed now. The full-screen container is still built so that no address bar, no external-open control and no context menu is offered by us. If a future link does show such a control, I can add a corner mask then.
3. **"Never visible" in honest terms.** The plan page, the portal and the shared link contain only an internal reference like `/pv/9f3a…` — no domain, no case code, nothing copy-pasteable. A determined technical person with developer tools open can still observe where that reference forwards to, because the browser must ultimately fetch the third party's page. The token is short-lived, tied to that one plan and that one viewer, and useless once expired. Making it invisible even to developer tools would mean piping their entire 3D app through our server — fragile and likely to break their viewer, so I'm not doing that.
4. **Offline:** the embedded viewer is live third-party content, so it will show "needs a connection" when offline. Nothing about it is cached.

## How it works

```text
Admin pastes URL ──► plan_embeds (URL lives here only, admin-read)
                       │
plan_sections row ─────┘  holds: embed id + title + height + share flag
                       │
Viewer opens plan ──► server mints short-lived token ──► <iframe src="/pv/{token}">
                       │                                      │
                  access checked (login or valid              server-side redirect
                  share token, plan must match)               to the real URL
```

## Build steps

1. **Storage**: new table `plan_embeds` (plan section owner, title, url, allowed-host check, created_by, timestamps) with grants and RLS — only admin/superadmin can read or write the URL; nobody else can select it. Plus `plan_embed_tokens` (opaque token, embed id, expiry, minted-for context) for the redirect hop.
2. **Section entity wiring**: register `embed_url` as a section type end to end — preset builder element ("Embedded Viewer", with title/height/"show in shared links" options), preset → plan section mapping, PlanEditor add/edit/reorder/delete, plan save path, plan duplication/preset application, Journey tab mapping, and the report/print/share fetchers so the section is carried through instead of dropped.
3. **Editor UI (admin only)**: paste link, title, frame height, "visible in shared links" toggle, live "test embed" button that confirms the host is embeddable before saving. Non-admin editors see the section with its title but never the address field.
4. **Viewer component** (`PlanEmbedFrame`): responsive frame on phone/tablet/desktop, in-page and full-screen modes, no address exposure, no external-open button, sandboxed iframe with a loading and a "couldn't load / check connection" state.
5. **Token endpoints**: one authenticated server function for signed-in and patient-portal viewers, one share-token-scoped server function for public plan/phase/journey/report links; both re-check access, honour the "visible in shared links" flag, mint a short-lived single-purpose token, and log the open. The `/pv/{token}` route validates and redirects; expired or mismatched tokens return a neutral "link expired" page.
6. **Cross-module pass**: patient portal, public plan/phase/journey/report views, plan print/PDF (prints a title + "view online" note rather than a blank frame), assets/global-assets listing (embeds are not files, so excluded cleanly), audit log entries for create/edit/delete/open, realtime refresh on section change, and the offline-cache and uncapped-query lint guards kept green.
7. **Verification**: add an Embedded Viewer section to a preset, build a plan from that preset, save and publish; open as admin, as a non-admin staff user, in the patient portal and through a public share link; confirm the viewer renders in all four, the address never appears in the page source, full screen works on desktop and mobile widths, a `viewer.smileinspector.io` link is rejected at save time with the reason, and an expired token fails closed.

## Technical notes

- URL secrecy relies on separation of storage (`plan_embeds` is admin-only under RLS) plus an opaque redirect, not on client-side hiding.
- Iframe uses `sandbox` without `allow-same-origin`, `referrerPolicy="no-referrer"`, so the third party learns nothing about the portal and cannot touch app state.
- Host allowlist is a settings row so new viewer domains can be approved without a code change; save-time validation performs a live embeddability check (`X-Frame-Options` / `frame-ancestors`).
- Tokens: random, hashed at rest, ~10 minute TTL, bound to embed id + audience (user id or share token), consumed on redirect, refreshed transparently while the plan stays open.
