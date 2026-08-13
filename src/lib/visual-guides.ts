/**
 * Visual guides — fetch, filter, upload helpers. Images live in the private
 * `case-files` bucket under the `visual-guides/` prefix and are read via the
 * shared `getAssetUrl()` signing helper.
 */
import { supabase } from '@/integrations/supabase/client';
import { assertUpload } from '@/lib/upload-limits';

export interface VisualGuide {
  id: string;
  name: string;
  description: string | null;
  image_path: string;
  module_tag: string;
  visible_roles: string[];
  sort_order: number;
  is_deleted: boolean;
  created_at: string;
  created_by: string | null;
  updated_at: string;
}

/** Fetch all non-deleted guides ordered by module then sort_order. */
export async function fetchVisualGuides(): Promise<VisualGuide[]> {
  const { data, error } = await supabase
    .from('visual_guides')
    .select('*')
    .eq('is_deleted', false)
    .order('module_tag', { ascending: true })
    .order('sort_order', { ascending: true });
  if (error) {
    console.error('[visual-guides] fetch failed', error);
    return [];
  }
  return (data ?? []) as VisualGuide[];
}

/** Admin variant — includes soft-deleted rows. */
export async function fetchAllVisualGuides(): Promise<VisualGuide[]> {
  const { data, error } = await supabase
    .from('visual_guides')
    .select('*')
    .order('module_tag', { ascending: true })
    .order('sort_order', { ascending: true });
  if (error) {
    console.error('[visual-guides] fetch all failed', error);
    return [];
  }
  return (data ?? []) as VisualGuide[];
}

/** Filter by user role. `all` in visible_roles means every authenticated user. */
export function filterByRole(guides: VisualGuide[], role: string | null | undefined): VisualGuide[] {
  if (!role) return guides.filter((g) => g.visible_roles.includes('all'));
  return guides.filter((g) => g.visible_roles.includes('all') || g.visible_roles.includes(role));
}

/** Split into [thisModule, others] for tabbed display. */
export function splitByModule(guides: VisualGuide[], moduleTag: string) {
  const here: VisualGuide[] = [];
  const elsewhere: VisualGuide[] = [];
  for (const g of guides) {
    if (g.module_tag === moduleTag || g.module_tag === 'general') here.push(g);
    else elsewhere.push(g);
  }
  return { here, elsewhere };
}

/** Upload a single image file to case-files/visual-guides/<uuid>.<ext>. */
export async function uploadGuideImage(file: File): Promise<string> {
  assertUpload('case-files', file);
  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const path = `visual-guides/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from('case-files')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

export async function deleteGuideImage(path: string): Promise<void> {
  await supabase.storage.from('case-files').remove([path]);
}
