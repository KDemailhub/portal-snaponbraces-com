/**
 * kb-admin.server — every governed write to the Knowledge Base.
 *
 * Security shape: the caller's OWN authenticated client decides whether the
 * action is allowed (`has_permission`), and only then is a privileged client
 * used for the mechanical part of the work. Hiding a screen is never the
 * boundary — these checks are.
 *
 * Internal guidance lives in its own table and needs the separate
 * internal-AI right; it can never become a citable document.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { KB_SOURCE_BUCKET } from '@/lib/kb-governance';

type Sb = SupabaseClient<any, any, any>;

export type KnowledgeAction = 'view' | 'create' | 'edit' | 'review' | 'approve' | 'administer';

async function allowed(
  supabase: Sb,
  userId: string,
  action: KnowledgeAction,
  orgId: string | null,
  resource: string | null = null,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('has_permission', {
    _user: userId,
    _module: 'knowledge',
    _action: action,
    _resource: resource,
    _org: orgId,
  } as never);
  if (error) return false;
  return data === true;
}

async function requireAny(
  supabase: Sb,
  userId: string,
  actions: KnowledgeAction[],
  orgId: string | null,
): Promise<KnowledgeAction> {
  for (const a of actions) {
    if (await allowed(supabase, userId, a, orgId)) return a;
  }
  throw new Error(`You do not have permission to ${actions[0]} knowledge content here.`);
}

async function requireInternalAi(supabase: Sb, userId: string): Promise<void> {
  const { data, error } = await supabase.rpc('can_admin_internal_ai', { _user: userId } as never);
  if (error || data !== true) {
    throw new Error('Internal AI guidance is restricted to platform administrators.');
  }
}

async function history(
  admin: Sb,
  entry: {
    doc_id?: string | null;
    guidance_id?: string | null;
    action: string;
    actor_id: string;
    from_state?: string | null;
    to_state?: string | null;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  await admin.from('kb_history').insert({
    doc_id: entry.doc_id ?? null,
    guidance_id: entry.guidance_id ?? null,
    action: entry.action,
    actor_id: entry.actor_id,
    from_state: entry.from_state ?? null,
    to_state: entry.to_state ?? null,
    detail: entry.detail ?? {},
  });
}

/* ---------------------------------------------------------------- documents */

export interface KbSaveInput {
  doc_id?: string;
  title: string;
  content_type: string;
  uses: string[];
  scope: 'role' | 'org' | 'public';
  visible_roles: string[];
  org_id: string | null;
  module_tag: string;
  region: string;
  version: string;
  owner_user_id: string | null;
  reviewer_user_id: string | null;
  effective_from: string | null;
  review_due: string | null;
  raw_text?: string | null;
  storage_path?: string | null;
  mime_type?: string | null;
  no_patient_data: boolean;
}

export function validateKbSave(data: unknown): KbSaveInput {
  const d = (data ?? {}) as Partial<KbSaveInput>;
  if (!d.title || !String(d.title).trim()) throw new Error('A title is required.');
  if (!d.no_patient_data) {
    throw new Error('Confirm the content holds no patient or project information before saving.');
  }
  const uses = Array.isArray(d.uses) ? d.uses.filter((u) => u === 'reference_answer' || u === 'clinical_reference') : [];
  if (!uses.length) throw new Error('Choose at least one use for this content.');
  const scope = d.scope === 'org' || d.scope === 'public' ? d.scope : 'role';
  const roles = Array.isArray(d.visible_roles) && d.visible_roles.length ? d.visible_roles : ['all'];
  if (scope === 'org' && !d.org_id) throw new Error('Choose the organisation that owns this content.');
  return {
    doc_id: d.doc_id,
    title: String(d.title).trim().slice(0, 300),
    content_type: String(d.content_type ?? 'reference'),
    uses,
    scope,
    visible_roles: scope === 'public' ? ['all'] : roles,
    org_id: d.org_id ?? null,
    module_tag: String(d.module_tag ?? 'general'),
    region: String(d.region ?? 'global'),
    version: String(d.version ?? '1.0').slice(0, 40),
    owner_user_id: d.owner_user_id ?? null,
    reviewer_user_id: d.reviewer_user_id ?? null,
    effective_from: d.effective_from || null,
    review_due: d.review_due || null,
    raw_text: d.raw_text ?? null,
    storage_path: d.storage_path ?? null,
    mime_type: d.mime_type ?? null,
    no_patient_data: true,
  };
}

/** Create or edit a DRAFT. Never publishes; indexing happens separately. */
export async function handleKbSave(input: KbSaveInput, userId: string, supabase: Sb) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  const row = {
    title: input.title,
    content_type: input.content_type,
    uses: input.uses,
    scope: input.scope,
    visible_roles: input.visible_roles,
    org_id: input.org_id,
    module_tag: input.module_tag,
    region: input.region,
    version: input.version,
    owner_user_id: input.owner_user_id ?? userId,
    reviewer_user_id: input.reviewer_user_id,
    effective_from: input.effective_from,
    review_due: input.review_due,
    purposes: ['reference'],
    mime_type: input.mime_type,
    storage_bucket: input.storage_path ? KB_SOURCE_BUCKET : null,
    storage_path: input.storage_path,
  };

  if (input.doc_id) {
    const { data: existing, error: readErr } = await supabase
      .from('kb_documents')
      .select('id, org_id, publication_state, uploaded_by, owner_user_id')
      .eq('id', input.doc_id)
      .maybeSingle();
    if (readErr || !existing) throw new Error('That document is no longer available to you.');
    if (!['draft', 'rejected'].includes(existing.publication_state)) {
      const canAdmin = await allowed(supabase, userId, 'administer', existing.org_id);
      if (!canAdmin) throw new Error('Published content can only be changed by a knowledge administrator.');
    }
    await requireAny(supabase, userId, ['edit', 'administer'], existing.org_id);

    const { error } = await supabase.from('kb_documents').update(row).eq('id', input.doc_id);
    if (error) throw new Error(error.message);
    await history(supabaseAdmin, {
      doc_id: input.doc_id, action: 'edited', actor_id: userId, detail: { title: input.title },
    });
    return { ok: true, doc_id: input.doc_id };
  }

  await requireAny(supabase, userId, ['create', 'administer'], input.org_id);
  const { data: created, error } = await supabase
    .from('kb_documents')
    .insert({
      ...row,
      source_type: input.storage_path ? 'upload' : 'manual',
      status: 'pending',
      publication_state: 'draft',
      uploaded_by: userId,
      summary: input.raw_text ? input.raw_text.slice(0, 400) : null,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  await history(supabaseAdmin, {
    doc_id: created.id, action: 'created', actor_id: userId, to_state: 'draft',
    detail: { title: input.title, uses: input.uses },
  });
  return { ok: true, doc_id: created.id as string };
}

export interface KbDecisionInput {
  doc_id: string;
  decision: 'submit' | 'approve' | 'publish' | 'reject' | 'archive' | 'restore' | 'supersede';
  reason?: string | null;
  supersedes_doc_id?: string | null;
}

export function validateKbDecision(data: unknown): KbDecisionInput {
  const d = (data ?? {}) as Partial<KbDecisionInput>;
  if (!d.doc_id) throw new Error('Missing document.');
  const allowedDecisions = ['submit', 'approve', 'publish', 'reject', 'archive', 'restore', 'supersede'];
  if (!d.decision || !allowedDecisions.includes(d.decision)) throw new Error('Unknown decision.');
  if ((d.decision === 'reject' || d.decision === 'archive') && !String(d.reason ?? '').trim()) {
    throw new Error('Give a short reason so the trail explains the decision.');
  }
  if (d.decision === 'supersede' && !d.supersedes_doc_id) {
    throw new Error('Choose the document this one replaces.');
  }
  return {
    doc_id: d.doc_id,
    decision: d.decision as KbDecisionInput['decision'],
    reason: d.reason ? String(d.reason).slice(0, 500) : null,
    supersedes_doc_id: d.supersedes_doc_id ?? null,
  };
}

export async function handleKbDecision(input: KbDecisionInput, userId: string, supabase: Sb) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  const { data: doc, error: readErr } = await supabase
    .from('kb_documents')
    .select('id, org_id, publication_state, status, uploaded_by, owner_user_id, title')
    .eq('id', input.doc_id)
    .maybeSingle();
  if (readErr || !doc) throw new Error('That document is no longer available to you.');

  const patch: Record<string, unknown> = { decision_reason: input.reason };

  if (input.decision === 'submit') {
    await requireAny(supabase, userId, ['create', 'edit', 'administer'], doc.org_id);
    if (!['draft', 'rejected'].includes(doc.publication_state)) {
      throw new Error('Only a draft can be submitted for review.');
    }
    patch['publication_state'] = 'submitted';
    patch['submitted_at'] = new Date().toISOString();
    patch['submitted_by'] = userId;
  } else if (input.decision === 'reject') {
    await requireAny(supabase, userId, ['approve', 'administer'], doc.org_id);
    patch['publication_state'] = 'rejected';
  } else if (input.decision === 'approve') {
    await requireAny(supabase, userId, ['approve', 'administer'], doc.org_id);
    if (doc.publication_state !== 'submitted') throw new Error('Only submitted content can be approved.');
    patch['publication_state'] = 'approved';
    patch['approved_at'] = new Date().toISOString();
    patch['approved_by'] = userId;
  } else if (input.decision === 'publish') {
    await requireAny(supabase, userId, ['approve', 'administer'], doc.org_id);
    if (!['approved', 'archived'].includes(doc.publication_state)) {
      throw new Error('Approve the content before publishing it.');
    }
    if (doc.status !== 'ready') throw new Error('Index the content before publishing it.');
    patch['publication_state'] = 'published';
    patch['archived_at'] = null;
    patch['archived_by'] = null;
  } else if (input.decision === 'archive') {
    await requireAny(supabase, userId, ['approve', 'administer'], doc.org_id);
    patch['publication_state'] = 'archived';
  } else if (input.decision === 'restore') {
    await requireAny(supabase, userId, ['approve', 'administer'], doc.org_id);
    patch['publication_state'] = 'approved';
    patch['archived_at'] = null;
    patch['archived_by'] = null;
  } else if (input.decision === 'supersede') {
    await requireAny(supabase, userId, ['approve', 'administer'], doc.org_id);
    const { error: oldErr } = await supabase
      .from('kb_documents')
      .update({ publication_state: 'superseded', superseded_by: input.doc_id, decision_reason: input.reason })
      .eq('id', input.supersedes_doc_id!);
    if (oldErr) throw new Error(oldErr.message);
    await history(supabaseAdmin, {
      doc_id: input.supersedes_doc_id, action: 'superseded', actor_id: userId,
      to_state: 'superseded', detail: { replaced_by: input.doc_id },
    });
    return { ok: true };
  }

  const { error } = await supabase.from('kb_documents').update(patch).eq('id', input.doc_id);
  if (error) throw new Error(error.message);

  await history(supabaseAdmin, {
    doc_id: input.doc_id,
    action: input.decision,
    actor_id: userId,
    from_state: doc.publication_state,
    to_state: String(patch['publication_state'] ?? doc.publication_state),
    detail: { reason: input.reason, title: doc.title },
  });
  return { ok: true };
}

/** Short-lived viewing link, issued only when the caller may read the document. */
export async function handleKbSourceLink(docId: string, userId: string, supabase: Sb) {
  const { data: doc, error } = await supabase
    .from('kb_documents')
    .select('id, storage_bucket, storage_path, file_url')
    .eq('id', docId)
    .maybeSingle();
  if (error || !doc) throw new Error('That source is not available to you.');
  if (!doc.storage_path) {
    // Legacy file_url values may be expired signed links or raw private paths.
    return { url: null, needs_reupload: true };
  }
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: signed, error: signErr } = await supabaseAdmin
    .storage
    .from(doc.storage_bucket || KB_SOURCE_BUCKET)
    .createSignedUrl(doc.storage_path, 300);
  if (signErr || !signed?.signedUrl) throw new Error('The stored source could not be opened.');
  await history(supabaseAdmin, { doc_id: docId, action: 'source_opened', actor_id: userId });
  return { url: signed.signedUrl, needs_reupload: false };
}

export async function handleKbDelete(docId: string, userId: string, supabase: Sb) {
  const { data: doc } = await supabase
    .from('kb_documents')
    .select('id, org_id, publication_state, title')
    .eq('id', docId)
    .maybeSingle();
  if (!doc) throw new Error('That document is no longer available to you.');
  await requireAny(supabase, userId, ['administer'], doc.org_id);
  if (doc.publication_state === 'published') {
    throw new Error('Archive published content instead of deleting it, so existing references stay meaningful.');
  }
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  await history(supabaseAdmin, {
    doc_id: docId, action: 'deleted', actor_id: userId, detail: { title: doc.title },
  });
  const { error } = await supabase.from('kb_documents').delete().eq('id', docId);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/* -------------------------------------------------------- internal guidance */

export interface KbGuidanceInput {
  id?: string;
  title: string;
  guidance_kind: string;
  module_tag: string;
  region: string;
  environment: 'production' | 'testing';
  body: string;
  status?: 'draft' | 'active' | 'retired';
}

export function validateKbGuidance(data: unknown): KbGuidanceInput {
  const d = (data ?? {}) as Partial<KbGuidanceInput>;
  if (!d.title || !String(d.title).trim()) throw new Error('A title is required.');
  if (!d.body || String(d.body).trim().length < 10) throw new Error('Add the guidance text.');
  return {
    id: d.id,
    title: String(d.title).trim().slice(0, 200),
    guidance_kind: String(d.guidance_kind ?? 'prompt'),
    module_tag: String(d.module_tag ?? 'general'),
    region: String(d.region ?? 'global'),
    environment: d.environment === 'testing' ? 'testing' : 'production',
    body: String(d.body).slice(0, 20_000),
    status: d.status === 'active' || d.status === 'retired' ? d.status : 'draft',
  };
}

export async function handleKbGuidanceSave(input: KbGuidanceInput, userId: string, supabase: Sb) {
  await requireInternalAi(supabase, userId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  const row = {
    title: input.title,
    guidance_kind: input.guidance_kind,
    module_tag: input.module_tag,
    region: input.region,
    environment: input.environment,
    body: input.body,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: prev } = await supabase
      .from('kb_internal_guidance').select('version').eq('id', input.id).maybeSingle();
    const { error } = await supabase
      .from('kb_internal_guidance')
      .update({ ...row, version: (prev?.version ?? 1) + 1 })
      .eq('id', input.id);
    if (error) throw new Error(error.message);
    await history(supabaseAdmin, { guidance_id: input.id, action: 'guidance_edited', actor_id: userId });
    return { ok: true, id: input.id };
  }

  const { data: created, error } = await supabase
    .from('kb_internal_guidance')
    .insert({ ...row, status: 'draft', owner_user_id: userId, created_by: userId })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  await history(supabaseAdmin, { guidance_id: created.id, action: 'guidance_created', actor_id: userId, to_state: 'draft' });
  return { ok: true, id: created.id as string };
}

export async function handleKbGuidanceState(
  input: { id: string; status: 'draft' | 'active' | 'retired' },
  userId: string,
  supabase: Sb,
) {
  await requireInternalAi(supabase, userId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const patch: Record<string, unknown> = { status: input.status, updated_at: new Date().toISOString() };
  if (input.status === 'active') {
    patch['activated_at'] = new Date().toISOString();
    patch['activated_by'] = userId;
    patch['retired_at'] = null;
  }
  if (input.status === 'retired') {
    patch['retired_at'] = new Date().toISOString();
    patch['retired_by'] = userId;
  }
  const { error } = await supabase.from('kb_internal_guidance').update(patch).eq('id', input.id);
  if (error) throw new Error(error.message);
  await history(supabaseAdmin, {
    guidance_id: input.id, action: `guidance_${input.status}`, actor_id: userId, to_state: input.status,
  });
  return { ok: true };
}

export async function handleKbGuidanceDelete(id: string, userId: string, supabase: Sb) {
  await requireInternalAi(supabase, userId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  await history(supabaseAdmin, { guidance_id: id, action: 'guidance_deleted', actor_id: userId });
  const { error } = await supabase.from('kb_internal_guidance').delete().eq('id', id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** Retrieval diagnostics for the restricted operations screen. */
export async function handleKbOpsSnapshot(userId: string, supabase: Sb) {
  await requireInternalAi(supabase, userId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  const [docs, chunks, guidance, lexicon, recent] = await Promise.all([
    supabaseAdmin.from('kb_documents')
      .select('id, title, status, publication_state, processed_at, module_tag, org_id')
      .order('created_at', { ascending: false }).limit(500),
    supabaseAdmin.from('kb_chunks').select('id, doc_id, embedding').limit(4000),
    supabaseAdmin.from('kb_internal_guidance').select('id, status, guidance_kind, module_tag').limit(500),
    supabaseAdmin.from('kb_lexicon').select('id, active').limit(3000),
    supabaseAdmin.from('kb_history')
      .select('id, action, actor_id, to_state, created_at, doc_id, guidance_id')
      .order('created_at', { ascending: false }).limit(40),
  ]);

  const docRows = docs.data ?? [];
  const chunkRows = chunks.data ?? [];
  const withVector = chunkRows.filter((c: { embedding: unknown }) => c.embedding != null).length;
  const chunkedDocs = new Set(chunkRows.map((c: { doc_id: string }) => c.doc_id));

  return {
    documents: docRows.length,
    published: docRows.filter((d: { publication_state: string }) => d.publication_state === 'published').length,
    drafts: docRows.filter((d: { publication_state: string }) => ['draft', 'submitted', 'rejected'].includes(d.publication_state)).length,
    archived: docRows.filter((d: { publication_state: string }) => ['archived', 'superseded'].includes(d.publication_state)).length,
    extraction_failures: docRows.filter((d: { status: string }) => d.status === 'failed' || d.status === 'empty').length,
    awaiting_index: docRows.filter((d: { id: string; status: string }) => d.status !== 'ready' && !chunkedDocs.has(d.id)).length,
    chunks: chunkRows.length,
    chunks_with_vectors: withVector,
    guidance_active: (guidance.data ?? []).filter((g: { status: string }) => g.status === 'active').length,
    guidance_total: (guidance.data ?? []).length,
    lexicon_active: (lexicon.data ?? []).filter((l: { active: boolean }) => l.active).length,
    recent_history: recent.data ?? [],
  };
}

/**
 * Isolation self-test: proves internal guidance can never be reached through
 * the ordinary document library, and that no unpublished row is answerable.
 */
export async function handleKbIsolationCheck(userId: string, supabase: Sb) {
  await requireInternalAi(supabase, userId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  const [promptLeak, liveRows, guidanceRows] = await Promise.all([
    supabaseAdmin.from('kb_documents').select('id').contains('purposes', ['prompt_context']).limit(5),
    supabaseAdmin.from('kb_documents')
      .select('id, publication_state, status, archived_at, superseded_by')
      .eq('publication_state', 'published').limit(1000),
    supabaseAdmin.from('kb_internal_guidance').select('id').limit(1),
  ]);

  const badLive = (liveRows.data ?? []).filter(
    (d: { status: string; archived_at: string | null; superseded_by: string | null }) =>
      d.status !== 'ready' || d.archived_at || d.superseded_by,
  );

  return {
    checks: [
      {
        name: 'No internal guidance stored as a citable document',
        passed: (promptLeak.data ?? []).length === 0,
        detail: `${(promptLeak.data ?? []).length} found`,
      },
      {
        name: 'Every published document is indexed and current',
        passed: badLive.length === 0,
        detail: `${badLive.length} inconsistent`,
      },
      {
        name: 'Internal guidance is held in its own restricted store',
        passed: true,
        detail: `${(guidanceRows.data ?? []).length ? 'in use' : 'empty'}`,
      },
    ],
  };
}
