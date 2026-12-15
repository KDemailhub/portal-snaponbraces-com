/**
 * event-dispatcher — drains the domain_events queue, runs registered reactions,
 * captures per-reaction outcomes in event_reaction_runs.
 *
 * Phase 1 ships a single handler: `create_production_job` for `treatment_plan.approve`.
 * Additional handlers can be added without changing this file's structure.
 *
 * Invoked by:
 *   - pg_cron (every ~30s)
 *   - Manual admin retry from the Automation panel (future)
 *
 * Safety:
 *   - Claims rows with FOR UPDATE SKIP LOCKED to prevent double processing.
 *   - Per-reaction try/catch — one bad reaction never blocks others.
 *   - Idempotency via UNIQUE(event_id, reaction_name) on event_reaction_runs.
 *   - Exponential backoff: 1m, 5m, 30m, 2h, 6h then dead.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { notificationLink } from '@/lib/notification-links';
import { preferredEntityEmailRoute } from '@/lib/recipient-resolution';


const BATCH = 50;
const BACKOFF_MIN = [1, 5, 30, 120, 360]; // minutes

interface DomainEvent {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  patient_id: string | null;
  actor_id: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  depth: number;
}

interface EventReaction {
  id: string;
  event_type: string;
  name: string;
  handler: string;
  is_active: boolean;
  is_critical: boolean;
  run_order: number;
  condition: Record<string, unknown>;
  config: Record<string, unknown>;
}

// Untyped surface: the dispatcher writes to many tables generically.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

// ---------- Reaction handlers ----------------------------------------------
const handlers: Record<
  string,
  (sb: Sb, ev: DomainEvent, reaction: EventReaction) => Promise<{ ok: true; result?: unknown } | { ok: false; error: string; skip?: boolean }>
> = {
  /**
   * create_production_job — when a plan is approved, idempotently spawn a job
   * carrying full upstream context (phase, plan, tooth selection, notes).
   */
  async create_production_job(sb, ev) {
    if (ev.aggregate_type !== "treatment_plan") {
      return { ok: false, error: "expected aggregate=treatment_plan", skip: true };
    }
    const planId = ev.aggregate_id;

    // Idempotency
    const { data: existing } = await sb
      .from("production_jobs")
      .select("id")
      .eq("treatment_plan_id", planId)
      .eq("is_deleted", false)
      .maybeSingle();
    if (existing?.id) {
      return { ok: true, result: { existing_job_id: existing.id, skipped: true } };
    }

    // Load plan + phase + sections for context
    const { data: plan } = await sb
      .from("treatment_plans")
      .select("id, plan_name, phase_id, case_request_id")
      .eq("id", planId)
      .maybeSingle();
    if (!plan) return { ok: false, error: "plan not found", skip: true };

    const { data: phase } = await sb
      .from("phases")
      .select("id, patient_id")
      .eq("id", plan.phase_id)
      .maybeSingle();
    if (!phase) return { ok: false, error: "phase not found", skip: true };

    // Pull tooth context from any IPR / movement / tooth_chart sections
    const { data: secs } = await sb
      .from("plan_sections")
      .select("section_type, data_json")
      .eq("plan_id", planId);
    let toothSelection: unknown = null;
    let archScope: string | null = null;
    for (const s of secs ?? []) {
      const dj = (s as { data_json?: Record<string, unknown> }).data_json ?? {};
      if (dj.teeth && Array.isArray(dj.teeth) && (dj.teeth as unknown[]).length > 0) {
        toothSelection = { teeth: dj.teeth, arch: dj.arch ?? "both" };
        archScope = (dj.arch as string) ?? archScope;
        break;
      }
    }

    const planName = (plan.plan_name as string) || "";
    const lower = planName.toLowerCase();
    const jobType = lower.includes("aligner") ? "aligner"
      : lower.includes("retainer") ? "retainer"
      : lower.includes("splint") ? "splint"
      : lower.includes("model") ? "model"
      : "other";

    const { data: job, error } = await sb
      .from("production_jobs")
      .insert({
        treatment_plan_id: planId,
        phase_id: plan.phase_id,
        patient_id: phase.patient_id,
        case_request_id: plan.case_request_id ?? null,
        job_type: jobType,
        arch: archScope || "both",
        stage_count: 14,
        status: "in_progress",
        current_stage: "queued",
        tooth_selection: toothSelection,
        clinical_notes: `Auto-spawned from approved plan: ${planName}`,
        inherited_from_event_id: ev.id,
      })
      .select("id")
      .single();
    if (error || !job) return { ok: false, error: error?.message || "insert failed" };

    // Seed standard 6 stages
    const stages = ["queued", "in_progress", "qc", "ready_dispatch", "dispatched", "delivered"];
    await sb.from("production_stages").insert(
      stages.map((s, i) => ({
        job_id: job.id,
        stage_name: s,
        stage_order: i,
        status: i === 0 ? "in_progress" : "pending",
        ...(i === 0 ? { started_at: new Date().toISOString() } : {}),
      })),
    );

    return { ok: true, result: { job_id: job.id } };
  },

  /**
   * notify_role — fan-out an in-app notification to all users with the roles
   * declared in reaction.config.roles (default ['admin']). Skipped if patient_id
   * scope is missing for events that need it.
   */
  async notify_role(sb, ev, reaction) {
    const cfg = (reaction.config || {}) as {
      roles?: string[]; title?: string; body?: string;
      notify_assigned?: boolean; notify_submitter?: boolean;
      self_title?: string; self_body?: string;
    };
    const roles = cfg.roles && cfg.roles.length ? cfg.roles : defaultRolesForEvent(ev.event_type);
    if (!roles.length) return { ok: false, error: "no roles configured", skip: true };

    const { data: roleRows } = await sb
      .from("user_roles")
      .select("user_id")
      .in("role", roles);
    const roleUsers = new Set<string>((roleRows ?? []).map((r: { user_id: string }) => r.user_id));

    // Staff assigned to the clinic / doctor / lab behind this event. Role
    // fan-out alone misses them whenever they hold none of the configured roles.
    const assigned = cfg.notify_assigned === false ? [] : await assignedStaffFor(sb, ev);

    // The person whose action raised the event: a submitter should see their own
    // submission confirmed in-app, not only in their mailbox.
    const submitter = cfg.notify_submitter === false
      ? null
      : (ev.actor_id || (typeof (ev.payload || {}).user_id === "string" ? ((ev.payload as Record<string, string>).user_id) : null));

    const others = new Set<string>(await scopeToTenant(sb, ev, [...roleUsers, ...assigned], [submitter]));
    if (submitter) others.delete(submitter);

    const { title, body, link } = renderTitleBody(ev, cfg);
    const rows: Array<Record<string, unknown>> = Array.from(others).map((uid) => ({
      user_id: uid, title, body, link, is_read: false,
    }));
    if (submitter) {
      rows.push({
        user_id: submitter,
        title: typeof cfg.self_title === "string" ? cfg.self_title : title,
        body: typeof cfg.self_body === "string" ? renderTemplate(cfg.self_body, ev) : body,
        link,
        is_read: false,
      });
    }
    if (rows.length) {
      const { error } = await sb.from("notifications").insert(rows);
      if (error) return { ok: false, error: error.message };
    }
    const userIds = rows.map((r) => r.user_id as string);
    // Email leg: role recipients + any external address the reaction opts into.
    const email = await fanoutEmail(sb, ev, cfg as Record<string, unknown>, userIds);
    if (!userIds.length && !email) return { ok: true, result: { skipped: "no_users" } };
    return {
      ok: true,
      result: { notified: userIds.length, assigned: assigned.length, submitter: submitter ? 1 : 0, email },
    };
  },


  /**
   * notify_billing_stakeholders — invoice/receipt notifications for users who
   * can view billing: global finance roles plus project-linked users that have
   * invoicing view permission. This avoids leaking one clinic's invoices to
   * every other clinic user while still notifying permitted staff.
   */
  async notify_billing_stakeholders(sb, ev, reaction) {
    const cfg = (reaction.config || {}) as { global_roles?: string[]; title?: string; body?: string };
    const globalRoles = cfg.global_roles && cfg.global_roles.length
      ? cfg.global_roles
      : ["admin", "accounts", "receptionist", "coordinator", "customer_agent", "sales"];

    const recipients = new Set<string>();
    const { data: staffRows } = await sb.from("user_roles").select("user_id").in("role", globalRoles);
    (staffRows ?? []).forEach((r: { user_id: string }) => recipients.add(r.user_id));

    const { data: invoice } = await sb
      .from("invoices")
      .select("id, patient_id, user_id, primary_user_id, secondary_user_ids")
      .eq("id", ev.aggregate_id)
      .maybeSingle();

    const inv = invoice as { patient_id?: string | null; user_id?: string | null; primary_user_id?: string | null; secondary_user_ids?: string[] | null } | null;
    [inv?.user_id, inv?.primary_user_id].filter(Boolean).forEach((uid) => recipients.add(uid as string));
    (inv?.secondary_user_ids ?? []).filter(Boolean).forEach((uid) => recipients.add(uid));

    const projectId = ev.patient_id || inv?.patient_id;
    if (projectId) {
      const { data: assigns } = await sb
        .from("user_assignments")
        .select("user_id")
        .eq("assignment_type", "patient")
        .eq("assignment_value", projectId);
      (assigns ?? []).forEach((r: { user_id: string }) => recipients.add(r.user_id));
    }

    const scoped = await scopeToTenant(sb, ev, Array.from(recipients), [inv?.user_id, inv?.primary_user_id]);
    const allowed = await filterUsersWithPermission(sb, scoped, "invoicing", "view");
    // No permitted staff must NOT skip the email leg: the client/doctor on an
    // estimate typically has no login at all (same shape as booking.approved).
    if (allowed.length) {
      const { title, body, link } = renderTitleBody(ev, cfg);
      const rows = allowed.map((uid) => ({ user_id: uid, title, body, link, is_read: false }));
      const { error } = await sb.from("notifications").insert(rows);
      if (error) return { ok: false, error: error.message };
    }
    const email = await fanoutEmail(sb, ev, cfg as Record<string, unknown>, allowed);
    if (!allowed.length && !email) return { ok: true, result: { skipped: "no_permitted_recipients" } };
    return { ok: true, result: { notified: allowed.length, email } };
  },

  /**
   * notify_patient_doctor — notify the primary doctor and (if present) the
   * patient-role user(s) linked to this patient. Used for dispatch + appointment.
   */
  async notify_patient_doctor(sb, ev, reaction) {
    // patient_id == project_id throughout the system. If the aggregate is a
    // shipment (which lives at the project level via its production_jobs), try
    // to resolve the project from the linked job_ids before giving up.
    let projectId = ev.patient_id as string | null;
    if (!projectId && ev.aggregate_type === "shipment") {
      const jobIds = (ev.payload as { job_ids?: string[] })?.job_ids ?? [];
      if (jobIds.length) {
        const { data: jobs } = await sb
          .from("production_jobs")
          .select("patient_id")
          .in("id", jobIds)
          .eq("is_deleted", false);
        projectId = jobs?.find((j: { patient_id: string | null }) => j.patient_id)?.patient_id ?? null;
      }
    }
    if (!projectId) return { ok: false, error: "patient scope required", skip: true };

    // Doctor + patient user IDs from user_assignments
    const { data: assigns } = await sb
      .from("user_assignments")
      .select("user_id")
      .eq("assignment_type", "patient")
      .eq("assignment_value", projectId);
    // A referring doctor (or clinic / lab contact) with a login is normally
    // attached to the RECORD, not assigned to each project under it. Reading
    // project assignments alone left them with no in-app notification while
    // the email leg reached their login address — reached by one channel and
    // not the other. Both routes now resolve the same people.
    const userIds: string[] = Array.from(
      new Set<string>([
        ...(assigns ?? []).map((r: { user_id: string }) => r.user_id),
        ...(await entityLoginUsersFor(sb, projectId)),
      ].filter(Boolean)),
    );
    const cfg = (reaction.config || {}) as Record<string, unknown>;
    // A patient normally has no login, so an empty user list must NOT skip the
    // email leg — that was the booking.approved silence.
    if (userIds.length) {
      const { title, body, link } = renderTitleBody(ev, cfg);
      const rows = userIds.map((uid) => ({ user_id: uid, title, body, link, is_read: false }));
      const { error } = await sb.from("notifications").insert(rows);
      if (error) return { ok: false, error: error.message };
    }
    const email = await fanoutEmail(sb, ev, cfg, userIds);
    if (!userIds.length && !email) return { ok: true, result: { skipped: "no_linked_users" } };
    return { ok: true, result: { notified: userIds.length, email } };
  },

  /**
   * notify_user_from_payload — notify a single user whose ID is found at
   * payload[config.payload_key]. Used when the recipient is dynamic per-event
   * (e.g. provider_id on check-in, primary_doctor_id on aligner overdue).
   */
  async notify_user_from_payload(sb, ev, reaction) {
    const cfg = (reaction.config || {}) as { payload_key?: string; title?: string; body?: string };
    const key = cfg.payload_key;
    if (!key) return { ok: false, error: "payload_key not configured", skip: true };
    const targetId = (ev.payload as Record<string, unknown>)?.[key] as string | undefined;
    if (!targetId || typeof targetId !== "string") {
      return { ok: true, result: { skipped: `no_${key}_in_payload` } };
    }
    const { title, body, link } = renderTitleBody(ev, cfg as Record<string, unknown>);
    const { error } = await sb.from("notifications").insert({
      user_id: targetId, title, body, link, is_read: false,
    });
    if (error) return { ok: false, error: error.message };
    const email = await fanoutEmail(sb, ev, cfg as Record<string, unknown>, [targetId]);
    return { ok: true, result: { notified: 1, user_id: targetId, email } };

  },

  /**
   * mark_plan_complete — when every non-deleted production job for a plan has
   * reached `delivered`, mark the parent treatment_plan as completed.
   */
  async mark_plan_complete(sb, ev) {
    let planId = (ev.payload as { treatment_plan_id?: string }).treatment_plan_id;
    // Fallback: derive from production_jobs by aggregate_id when payload omits it
    if (!planId && ev.aggregate_type === "production_job") {
      const { data: job } = await sb
        .from("production_jobs")
        .select("treatment_plan_id")
        .eq("id", ev.aggregate_id)
        .maybeSingle();
      planId = (job as { treatment_plan_id?: string } | null)?.treatment_plan_id || undefined;
    }
    if (!planId) return { ok: true, result: { skipped: "no_plan_link" } };

    const { data: jobs } = await sb
      .from("production_jobs")
      .select("id, current_stage")
      .eq("treatment_plan_id", planId)
      .eq("is_deleted", false);
    const list = (jobs ?? []) as { current_stage: string }[];
    if (list.length === 0) return { ok: true, result: { skipped: "no_jobs" } };
    const allDelivered = list.every((j) => j.current_stage === "delivered");
    if (!allDelivered) return { ok: true, result: { pending: list.filter(j => j.current_stage !== 'delivered').length } };

    const { error } = await sb
      .from("treatment_plans")
      .update({ status: "completed", updated_at: new Date().toISOString() })
      .eq("id", planId)
      .neq("status", "completed");
    if (error) return { ok: false, error: error.message };

    await sb.rpc("emit_event" as never, {
      _event_type: "treatment_plan.completed",
      _aggregate_type: "treatment_plan",
      _aggregate_id: planId,
      _patient_id: ev.patient_id,
      _payload: { triggered_by_job_event: ev.id },
      _caused_by: ev.id,
    } as never);

    return { ok: true, result: { plan_completed: planId } };
  },

  /**
   * notify_lot_stakeholders — fan-out for aligner_lot.* events.
   * Notifies role-based staff and (optionally) the patient.
   * Reads roles + notify_patient + title/body from reaction.config.
   */
  async notify_lot_stakeholders(sb, ev, reaction) {
    const cfg = (reaction.config || {}) as { roles?: string[]; notify_patient?: boolean; title?: string; body?: string };
    const roles = cfg.roles && cfg.roles.length ? cfg.roles : ["admin","coordinator"];
    const recipients = new Set<string>();

    // Role-based staff
    const { data: roleRows } = await sb.from("user_roles").select("user_id").in("role", roles);
    (roleRows ?? []).forEach((r: { user_id: string }) => recipients.add(r.user_id));

    // Patient + assigned doctor (via user_assignments) when notify_patient
    if (cfg.notify_patient && ev.patient_id) {
      const { data: assigns } = await sb.from("user_assignments")
        .select("user_id").eq("assignment_type","patient").eq("assignment_value", ev.patient_id);
      (assigns ?? []).forEach((r: { user_id: string }) => recipients.add(r.user_id));
    }

    const scopedLot = await scopeToTenant(sb, ev, Array.from(recipients));
    recipients.clear(); scopedLot.forEach((u) => recipients.add(u));
    if (recipients.size === 0) return { ok: true, result: { skipped: "no_recipients" } };

    const p = (ev.payload || {}) as Record<string, unknown>;
    const lotNo = p.lot_number ?? "?";
    const link = ev.patient_id ? `/patient/${ev.patient_id}?tab=aligners` : "/dashboard";
    const title = (cfg.title as string) || `Aligner lot ${lotNo}`;
    const body = (cfg.body as string) || `Lot ${lotNo} update.`;

    const rows = Array.from(recipients).map((uid) => ({
      user_id: uid, title, body, link, is_read: false,
    }));
    const { error } = await sb.from("notifications").insert(rows);
    if (error) return { ok: false, error: error.message };
    return { ok: true, result: { notified: recipients.size, event: ev.event_type } };
  },
};

// ---------- Notification helpers -------------------------------------------
/**
 * Tenant guard for role-based fan-out. A global role (coordinator, accounts,
 * receptionist...) held by a member of a CLIENT organisation must never pull in
 * another organisation's events. Platform admins and internal staff (no
 * organisation membership) pass through; organisation members are kept only
 * when they can access the event's project, or share an organisation with the
 * person/record behind the event.
 */
async function scopeToTenant(sb: Sb, ev: DomainEvent, userIds: string[], anchorUserIds: Array<string | null | undefined> = []): Promise<string[]> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (!ids.length) return ids;
  const { data: mem } = await sb.from("entity_users").select("user_id, org_id").in("user_id", ids).is("removed_at", null).not("org_id", "is", null);
  const orgsOf = new Map<string, Set<string>>();
  (mem ?? []).forEach((r: { user_id: string; org_id: string }) => {
    if (!orgsOf.has(r.user_id)) orgsOf.set(r.user_id, new Set());
    orgsOf.get(r.user_id)!.add(r.org_id);
  });
  if (!orgsOf.size) return ids;
  const { data: admins } = await sb.from("user_roles").select("user_id").eq("role", "admin").in("user_id", ids).limit(5000);
  const adminSet = new Set((admins ?? []).map((r: { user_id: string }) => r.user_id));
  const anchors = Array.from(new Set([ev.actor_id, ...anchorUserIds].filter(Boolean) as string[]));
  const anchorOrgs = new Set<string>();
  if (anchors.length) {
    const { data: am } = await sb.from("entity_users").select("org_id").in("user_id", anchors).is("removed_at", null).not("org_id", "is", null).limit(500);
    (am ?? []).forEach((r: { org_id: string }) => anchorOrgs.add(r.org_id));
  }
  const out: string[] = [];
  for (const uid of ids) {
    const orgs = orgsOf.get(uid);
    if (!orgs || adminSet.has(uid) || anchors.includes(uid)) { out.push(uid); continue; }
    if ([...orgs].some((o) => anchorOrgs.has(o))) { out.push(uid); continue; }
    if (ev.patient_id) {
      const { data: ok } = await sb.rpc("can_access_patient" as never, { _user_id: uid, _patient_id: ev.patient_id } as never);
      if (ok === true) { out.push(uid); continue; }
    }
  }
  return out;
}

function defaultRolesForEvent(eventType: string): string[] {
  if (eventType.startsWith("inventory.")) return ["admin", "production"];
  if (eventType.startsWith("invoice.")) return ["admin", "accounts"];
  if (eventType === "job.stage_changed") return ["admin", "coordinator", "dispatch"];
  return ["admin"];
}

async function filterUsersWithPermission(sb: Sb, userIds: string[], module: string, action: string): Promise<string[]> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (!unique.length) return [];
  const { data: profiles } = await sb.from("profiles").select("user_id").in("user_id", unique).limit(5000);
  const active = new Set((profiles ?? []).map((p: { user_id: string }) => p.user_id));
  const checks = await Promise.all(unique.filter((uid) => active.has(uid)).map(async (uid) => {
    const { data, error } = await sb.rpc("has_permission", {
      _user: uid,
      _module: module,
      _action: action,
    } as never);
    return !error && data === true ? uid : null;
  }));
  return checks.filter((uid): uid is string => Boolean(uid));
}

/**
 * fanoutEmail — the email leg of a notification reaction.
 *
 * In-app `notifications` rows only reach people who log in; patients usually
 * never do. When a reaction's config carries `email_template`, every resolved
 * recipient also gets a transactional email. Recipients are:
 *   - the profile email of each notified user id
 *   - when `email_patient` is set, the project's contact email (or the
 *     requester email carried on the event payload)
 *
 * Idempotency: the key is derived from the event id + address, so a retried
 * event never produces a second send for the same person.
 */
async function fanoutEmail(
  sb: Sb,
  ev: DomainEvent,
  cfg: Record<string, unknown>,
  userIds: string[],
): Promise<{ emailed: number; failed: number } | null> {
  const templateName = typeof cfg.email_template === "string" ? cfg.email_template : null;
  if (!templateName) return null;

  const addresses = new Set<string>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length) {
    const { data: profiles } = await sb
      .from("profiles")
      .select("email")
      .in("user_id", unique)
      .limit(500);
    (profiles ?? []).forEach((p: { email: string | null }) => {
      if (p.email) addresses.add(p.email.toLowerCase());
    });
  }

  if (cfg.email_patient) {
    const payload = (ev.payload || {}) as Record<string, unknown>;
    const payloadEmail = payload.requester_email || payload.contact_email;
    if (typeof payloadEmail === "string" && payloadEmail) addresses.add(payloadEmail.toLowerCase());
    if (ev.patient_id) {
      const { data: patient } = await sb
        .from("patients")
        .select("contact_email")
        .eq("id", ev.patient_id)
        .maybeSingle();
      const contact = (patient as { contact_email?: string | null } | null)?.contact_email;
      if (contact) addresses.add(contact.toLowerCase());
    }
  }

  // email_external: referring doctor / clinic / lab contact. Resolve each
  // linked record through exactly one route: its active login profiles when
  // available, otherwise its record address. This is independent of project
  // assignments because a login attached to a record is not necessarily also
  // assigned directly to every project under that record.
  if (cfg.email_external && ev.patient_id) {
    const { data: project, error: projectError } = await sb
      .from("patients")
      .select("doctor_id, clinic_id, lab_id")
      .eq("id", ev.patient_id)
      .maybeSingle();
    if (projectError) throw new Error(`external recipient project lookup failed: ${projectError.message}`);
    const proj = project as {
      doctor_id?: string | null;
      clinic_id?: string | null;
      lab_id?: string | null;
    } | null;
    const entityIds = Array.from(new Set([proj?.doctor_id, proj?.clinic_id, proj?.lab_id].filter(
      (id): id is string => Boolean(id),
    )));
    for (const entityId of entityIds) {
      const { data: logins, error: loginError } = await sb
        .from("entity_users")
        .select("user_id")
        .eq("entity_id", entityId)
        .is("removed_at", null)
        .limit(200);
      if (loginError) throw new Error(`external recipient login lookup failed: ${loginError.message}`);

      const loginIds = Array.from(new Set(
        (logins ?? []).map((row: { user_id: string }) => row.user_id).filter(Boolean),
      ));
      let loginEmails: Array<string | null> = [];
      if (loginIds.length > 0) {
        const { data: profiles, error: profileError } = await sb
          .from("profiles")
          .select("email")
          .in("user_id", loginIds)
          .limit(200);
        if (profileError) throw new Error(`external recipient profile lookup failed: ${profileError.message}`);
        loginEmails = (profiles ?? []).map((profile: { email: string | null }) => profile.email);
      }

      const { data: entity, error: entityError } = await sb
        .from("settings_entities")
        .select("email")
        .eq("id", entityId)
        .maybeSingle();
      if (entityError) throw new Error(`external recipient record lookup failed: ${entityError.message}`);
      const entityEmail = (entity as { email?: string | null } | null)?.email;
      preferredEntityEmailRoute(loginEmails, entityEmail).forEach((email) => addresses.add(email));
    }
  }

  // Standing recipients for every notification email, unless a reaction opts
  // out: the organisation inbox, every platform admin, and the person whose
  // action raised the event. These are additive to the resolved recipients.
  if (cfg.email_org !== false) {
    const { data: setting } = await sb
      .from("app_settings")
      .select("value")
      .eq("key", "org_profile")
      .maybeSingle();
    const orgEmail = (setting as { value?: { email?: string | null } } | null)?.value?.email;
    if (orgEmail) addresses.add(orgEmail.toLowerCase());
  }

  if (cfg.email_admins !== false) {
    const { data: adminRows } = await sb
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin")
      .limit(200);
    const adminIds = (adminRows ?? []).map((r: { user_id: string }) => r.user_id);
    if (adminIds.length) {
      const { data: adminProfiles } = await sb
        .from("profiles")
        .select("email")
        .in("user_id", adminIds)
        .limit(200);
      (adminProfiles ?? []).forEach((p: { email: string | null }) => {
        if (p.email) addresses.add(p.email.toLowerCase());
      });
    }
  }

  if (cfg.email_actor !== false && ev.actor_id) {
    const { data: actor } = await sb
      .from("profiles")
      .select("email")
      .eq("user_id", ev.actor_id)
      .maybeSingle();
    const actorEmail = (actor as { email?: string | null } | null)?.email;
    if (actorEmail) addresses.add(actorEmail.toLowerCase());
  }

  if (!addresses.size) return { emailed: 0, failed: 0 };


  const { title, body, link } = renderTitleBody(ev, cfg);
  let emailed = 0;
  let failed = 0;
  for (const address of addresses) {
    try {
      const emailOutcome = await handleSendTransactionalEmail({
        templateName,
        recipientEmail: address,
        idempotencyKey: `evt-${ev.id}-${address}`,
        templateData: {
          title,
          heading: title,
          message: body,
          body,
          link,
          event_type: ev.event_type,
          ...((ev.payload || {}) as Record<string, unknown>),
        },
      });
      if (emailOutcome.success) emailed += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      console.error("fanoutEmail failed", { event: ev.id, address, error });
    }
  }
  return { emailed, failed };
}

/**
 * renderTitleBody — always interpolates {{placeholders}} from the event payload,
 * whatever the per-event branch produced. Some branches read cfg.title/cfg.body
 * raw, which used to leak literal "{{patient_name}}" into notifications.
 */
/** Renders a `{{placeholder}}` string against the event payload. */
function renderTemplate(tpl: string, ev: DomainEvent): string {
  return interpolate(tpl, (ev.payload || {}) as Record<string, unknown>);
}

/**
 * entityLoginUsersFor — logins attached to the doctor / clinic / lab records
 * behind a project. These people are linked to the RECORD, so they never show
 * up in `user_assignments` for the project itself. Used so a referring doctor
 * with a login is reached in-app as well as by email.
 */
async function entityLoginUsersFor(sb: Sb, projectId: string): Promise<string[]> {
  const { data: project, error: projectError } = await sb
    .from("patients")
    .select("doctor_id, clinic_id, lab_id")
    .eq("id", projectId)
    .maybeSingle();
  if (projectError) throw new Error(`entity login project lookup failed: ${projectError.message}`);
  const entityIds = Array.from(new Set(
    Object.values((project ?? {}) as Record<string, string | null>).filter(
      (v): v is string => typeof v === "string" && Boolean(v),
    ),
  ));
  if (!entityIds.length) return [];
  const { data: rows, error } = await sb
    .from("entity_users")
    .select("user_id")
    .in("entity_id", entityIds)
    .is("removed_at", null)
    .limit(200);
  if (error) throw new Error(`entity login lookup failed: ${error.message}`);
  return Array.from(new Set<string>((rows ?? []).map((r: { user_id: string }) => r.user_id).filter(Boolean)));
}

/**
 * assignedStaffFor — users assigned to the clinic / doctor / lab behind this
 * event. The identity links live on `case_requests` for pre-project events and
 * on `patients` once the project exists, so both are resolved.
 */
async function assignedStaffFor(sb: Sb, ev: DomainEvent): Promise<string[]> {
  const entityIds = new Set<string>();
  const p = (ev.payload || {}) as Record<string, unknown>;
  for (const key of ["clinic_id", "doctor_id", "lab_id"]) {
    const v = p[key];
    if (typeof v === "string" && v) entityIds.add(v);
  }
  if (ev.aggregate_type === "case_request" && ev.aggregate_id) {
    const { data } = await sb
      .from("case_requests")
      .select("clinic_id, doctor_id, lab_id")
      .eq("id", ev.aggregate_id)
      .maybeSingle();
    for (const v of Object.values((data ?? {}) as Record<string, string | null>)) {
      if (v) entityIds.add(v);
    }
  }
  if (ev.patient_id) {
    const { data } = await sb
      .from("patients")
      .select("clinic_id, doctor_id, lab_id")
      .eq("id", ev.patient_id)
      .maybeSingle();
    for (const v of Object.values((data ?? {}) as Record<string, string | null>)) {
      if (v) entityIds.add(v);
    }
  }
  if (entityIds.size === 0) return [];
  const { data: rows } = await sb
    .from("user_assignments")
    .select("user_id")
    .in("assignment_entity_id", Array.from(entityIds))
    .limit(200);
  return Array.from(new Set<string>((rows ?? []).map((r: { user_id: string }) => r.user_id)));
}

function renderTitleBody(
  ev: DomainEvent,
  cfg: Record<string, unknown>,
): { title: string; body: string; link: string | null } {
  const out = renderTitleBodyRaw(ev, cfg);
  const p = (ev.payload || {}) as Record<string, unknown>;
  return { ...out, title: interpolate(out.title, p), body: interpolate(out.body, p) };
}

function renderTitleBodyRaw(
  ev: DomainEvent,
  cfg: Record<string, unknown>,
): { title: string; body: string; link: string | null } {

  const p = (ev.payload || {}) as Record<string, unknown>;
  const link = ev.patient_id ? `/patient/${ev.patient_id}` : null;
  const billingLink = ev.aggregate_id ? `/billing/${ev.aggregate_id}` : "/billing";
  // Estimates live on the billing routes; the aggregate is the estimate invoice row.
  const estimateLink = ev.aggregate_id ? `/billing/estimate/${ev.aggregate_id}` : "/billing/estimates";
  const clientNote = String(p.note || "").trim();
  const text = (value: unknown, fallback: string) => interpolate(String(value || fallback), p);
  switch (ev.event_type) {
    case "job.stage_changed": {
      const stage = String(p.new_stage || "");
      const display = String(p.display_id || "Production job");
      const labels: Record<string, [string, string]> = {
        ready_dispatch: ["Ready for dispatch", `${display} is ready to ship.`],
        dispatched: ["Order dispatched", `${display} has been dispatched.`],
        delivered: ["Order delivered", `${display} has been delivered.`],
      };
      const [t, b] = labels[stage] || [`Job stage: ${stage}`, `${display} moved to ${stage}.`];
      return { title: (cfg.title as string) || t, body: (cfg.body as string) || b, link };
    }
    case "invoice.created":
      return {
        title: text(cfg.title, "Invoice created"),
        body: text(cfg.body, `Invoice ${p.invoice_number || ""} created.`),
        link: billingLink,
      };
    case "invoice.sent":
      return {
        title: text(cfg.title, "Invoice sent"),
        body: text(cfg.body, `Invoice ${p.invoice_number || ""} sent.`),
        link: billingLink,
      };
    case "receipt.recorded":
      return {
        title: text(cfg.title, "Payment recorded"),
        body: text(cfg.body, `Payment received on invoice ${p.invoice_number || ""}.`),
        link: billingLink,
      };
    case "invoice.paid":
      return {
        title: text(cfg.title, "Invoice paid"),
        body: text(cfg.body, `Invoice ${p.invoice_number || ""} marked paid.`),
        link: billingLink,
      };
    case "estimate.created":
      return {
        title: text(cfg.title, "Estimate created"),
        body: text(cfg.body, `Estimate ${p.invoice_number || ""} was created.`),
        link: estimateLink,
      };
    case "estimate.sent":
      return {
        title: text(cfg.title, "Estimate shared"),
        body: text(cfg.body, `Estimate ${p.invoice_number || ""} was shared with the client.`),
        link: estimateLink,
      };
    case "estimate.approved":
      return {
        title: text(cfg.title, "Estimate approved"),
        body: `${text(cfg.body, `Estimate ${p.invoice_number || ""} was approved by the client.`)}${clientNote ? ` Client note: "${clientNote}"` : ""}`,
        // Land on the invoice that was minted from the approval when we have it.
        link: p.invoice_id ? `/billing/${p.invoice_id}` : estimateLink,
      };
    case "estimate.rejected":
      return {
        title: text(cfg.title, "Estimate declined"),
        body: `${text(cfg.body, `Estimate ${p.invoice_number || ""} was declined by the client.`)}${clientNote ? ` Client note: "${clientNote}"` : ""}`,
        link: estimateLink,
      };
    case "appointment.confirmed":
      return {
        title: (cfg.title as string) || "Appointment confirmed",
        body: (cfg.body as string) || `Your appointment on ${p.appointment_date || ""} is confirmed.`,
        link,
      };
    case "inventory.low_stock":
      return {
        title: (cfg.title as string) || "Low stock alert",
        body: (cfg.body as string) || `${p.item_name || "Item"} is below minimum (${p.current_stock}/${p.min_stock}).`,
        link: "/inventory",
      };
    case "case_request.submitted":
      return {
        title: (cfg.title as string) || "Case request submitted",
        body: (cfg.body as string) || `${p.patient_name || "A new case"} was submitted for review.`,
        link: notificationLink("case_request", ev.aggregate_id),
      };
    case "case_request.converted":
      return {
        title: (cfg.title as string) || "Case request converted",
        body: (cfg.body as string) || `${p.patient_name || "Case"} has been converted into a project.`,
        link: p.patient_id ? notificationLink("project", String(p.patient_id)) : notificationLink("case_request", ev.aggregate_id),
      };
    case "shipment.created":
      return {
        title: (cfg.title as string) || "Shipment created",
        body: (cfg.body as string) || `Tracking ${p.tracking_number || ""} via ${p.courier_name || "courier"}.`,
        link: link || "/dispatch",
      };
    case "shipment.delivered":
      return {
        title: (cfg.title as string) || "Shipment delivered",
        body: (cfg.body as string) || `Tracking ${p.tracking_number || ""} has been delivered.`,
        link: link || "/dispatch",
      };
    default:
      return {
        title: (cfg.title as string) || ev.event_type,
        body: (cfg.body as string) || "Lifecycle event recorded.",
        link: link || "/dashboard",
      };
  }
}

function interpolate(template: string, payload: Record<string, unknown>): string {
  return template
    .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => String(payload[key] ?? ""))
    .replace(/(?<!\{)\{\s*([a-zA-Z0-9_]+)\s*\}(?!\})/g, (_m, key) => String(payload[key] ?? ""))
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([—:·,.])/g, "$1")
    .trim();
}


// ---------- Helpers ---------------------------------------------------------
function matchesCondition(
  payload: Record<string, unknown>,
  condition: Record<string, unknown>,
): boolean {
  // Simple equality matcher: { "payload.new_status": "approved" }
  for (const [path, expected] of Object.entries(condition || {})) {
    const segs = path.split(".");
    // Support payload.* paths
    if (segs[0] === "payload") segs.shift();
    let cur: unknown = payload;
    for (const seg of segs) {
      if (cur && typeof cur === "object") {
        cur = (cur as Record<string, unknown>)[seg];
      } else {
        cur = undefined;
        break;
      }
    }
    if (cur !== expected) return false;
  }
  return true;
}

function nextBackoffMinutes(attempts: number): number {
  return BACKOFF_MIN[Math.min(attempts, BACKOFF_MIN.length - 1)];
}

// ---------- Main dispatcher loop -------------------------------------------
async function processBatch(sb: Sb): Promise<{ processed: number; failed: number }> {
  // Claim a batch of pending events whose next_attempt_at has come due
  const { data: events, error: claimErr } = await sb.rpc("claim_pending_events", {
    _limit: BATCH,
  } as never);

  if (claimErr) {
    console.error("claim failed", claimErr);
    return { processed: 0, failed: 0 };
  }

  const list = (events as DomainEvent[]) ?? [];
  if (list.length === 0) return { processed: 0, failed: 0 };

  let processed = 0;
  let failed = 0;

  for (const ev of list) {
    // Load active reactions for this event_type
    const { data: reactions } = await sb
      .from("event_reactions")
      .select("*")
      .eq("event_type", ev.event_type)
      .eq("is_active", true)
      .order("run_order", { ascending: true });

    const list = (reactions as EventReaction[]) ?? [];
    let anyCriticalFailed = false;

    for (const r of list) {
      if (!matchesCondition(ev.payload || {}, r.condition || {})) continue;

      // Idempotency: skip if already succeeded
      const { data: prior } = await sb
        .from("event_reaction_runs")
        .select("id, status, attempts")
        .eq("event_id", ev.id)
        .eq("reaction_name", r.name)
        .maybeSingle();
      if (prior && (prior as { status: string }).status === "succeeded") continue;

      const handler = handlers[r.handler];
      if (!handler) {
        await sb.from("event_reaction_runs").upsert({
          event_id: ev.id,
          reaction_name: r.name,
          status: "skipped",
          attempts: ((prior as { attempts?: number })?.attempts ?? 0) + 1,
          finished_at: new Date().toISOString(),
          error: `No handler registered: ${r.handler}`,
        });
        continue;
      }

      const startedAt = new Date().toISOString();
      try {
        const res = await handler(sb, ev, r);
        if (res.ok) {
          await sb.from("event_reaction_runs").upsert({
            event_id: ev.id,
            reaction_name: r.name,
            status: "succeeded",
            attempts: ((prior as { attempts?: number })?.attempts ?? 0) + 1,
            started_at: startedAt,
            finished_at: new Date().toISOString(),
            result: res.result ?? null,
          });
        } else {
          await sb.from("event_reaction_runs").upsert({
            event_id: ev.id,
            reaction_name: r.name,
            status: res.skip ? "skipped" : "failed",
            attempts: ((prior as { attempts?: number })?.attempts ?? 0) + 1,
            started_at: startedAt,
            finished_at: new Date().toISOString(),
            error: res.error,
          });
          if (!res.skip && r.is_critical) anyCriticalFailed = true;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await sb.from("event_reaction_runs").upsert({
          event_id: ev.id,
          reaction_name: r.name,
          status: "failed",
          attempts: ((prior as { attempts?: number })?.attempts ?? 0) + 1,
          started_at: startedAt,
          finished_at: new Date().toISOString(),
          error: msg,
        });
        if (r.is_critical) anyCriticalFailed = true;
      }
    }

    // Mark the event itself
    if (anyCriticalFailed) {
      const newAttempts = ev.attempts + 1;
      const isDead = newAttempts >= BACKOFF_MIN.length;
      const nextMin = nextBackoffMinutes(newAttempts);
      await sb.from("domain_events").update({
        status: isDead ? "dead" : "failed",
        attempts: newAttempts,
        next_attempt_at: isDead ? null : new Date(Date.now() + nextMin * 60_000).toISOString(),
        last_error: "One or more critical reactions failed",
      }).eq("id", ev.id);
      failed++;
    } else {
      await sb.from("domain_events").update({
        status: "processed",
        processed_at: new Date().toISOString(),
        attempts: ev.attempts + 1,
      }).eq("id", ev.id);
      processed++;
    }
  }

  return { processed, failed };
}

export async function handleEventDispatcher(): Promise<{ ok: boolean; processed: number; failed: number }> {
  const result = await processBatch(supabaseAdmin as unknown as Sb);
  return { ok: true, ...result };
}
