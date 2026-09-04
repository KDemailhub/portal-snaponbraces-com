/**
 * notification-links — the single place that turns "this thing happened to that
 * record" into a URL a notification, alert, activity row or email button can
 * point at.
 *
 * Why this file exists: link strings used to be written inline at ~30 call
 * sites, and three separate bugs shipped where the path did not match any real
 * page (`/production/:id` vs `/production/job/:id`, `/workorder/` vs
 * `/work-order/`, `/admin/team` vs `/team`) or where the id was dropped
 * entirely (`/case-submission?focus=<id>` — the page only reads the path
 * param).
 *
 * Rules:
 *  - every link in a notification/alert/email MUST come from here;
 *  - every path below is checked against the generated route tree by
 *    `scripts/lint-notification-links.mjs` (run in `npm run lint`);
 *  - never encode the id in a query string unless the target page reads it.
 */

export type LinkTargetKind =
  | "project"
  | "case_request"
  | "plan"
  | "phase"
  | "invoice"
  | "estimate"
  | "receipt"
  | "production_job"
  | "work_order"
  | "appointment"
  | "shipment"
  | "device_lot"
  | "vendor_order"
  | "team"
  | "inbox"
  | "messages"
  | "inventory"
  | "expenses"
  | "billing"
  | "dispatch"
  | "notifications"
  | "home";

/** Section landing pages — used when there is no single record to open. */
const SECTIONS: Record<string, string> = {
  team: "/team",
  inbox: "/inbox",
  messages: "/messages",
  inventory: "/inventory",
  expenses: "/billing/expenses",
  billing: "/billing",
  dispatch: "/dispatch",
  notifications: "/notifications",
  home: "/",
};

/** Record pages, keyed by target kind. Keep in sync with src/routes/_shell. */
const RECORDS: Partial<Record<LinkTargetKind, (id: string) => string>> = {
  project: (id) => `/patient/${id}`,
  case_request: (id) => `/case-submission/${id}`,
  plan: (id) => `/plan/${id}`,
  phase: (id) => `/phase/${id}`,
  invoice: (id) => `/billing/${id}`,
  estimate: (id) => `/billing/estimate/${id}`,
  receipt: (id) => `/billing/receipt/${id}`,
  production_job: (id) => `/production/job/${id}`,
  work_order: (id) => `/work-order/${id}`,
  appointment: (id) => `/appointments/${id}`,
  shipment: (id) => `/dispatch/${id}`,
  device_lot: (id) => `/lots/${id}`,
  vendor_order: (id) => `/vendor-orders/${id}`,
};

/**
 * Build a link for a target. Falls back to the closest section page when the id
 * is missing, so a notification is never a dead link.
 */
export function notificationLink(kind: LinkTargetKind, id?: string | null): string {
  const record = RECORDS[kind];
  if (record && id) return record(id);
  if (SECTIONS[kind]) return SECTIONS[kind];
  switch (kind) {
    case "case_request":
      return "/submitted-cases";
    case "estimate":
      return "/billing/estimates";
    case "invoice":
    case "receipt":
      return "/billing";
    case "production_job":
    case "work_order":
      return "/production";
    case "appointment":
      return "/appointments";
    case "shipment":
      return "/dispatch";
    case "device_lot":
      return "/lots";
    case "vendor_order":
      return "/vendor-orders";
    default:
      return "/";
  }
}

/**
 * Absolute variant for email buttons — a relative path in an email client goes
 * nowhere. `SITE_URL` comes from the branding config.
 */
export function absoluteLink(path: string | null | undefined, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  if (!path) return base || "/";
  if (/^https?:\/\//i.test(path)) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
