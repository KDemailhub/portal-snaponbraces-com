/**
 * TerminologyEditForm — inline create/edit form for a single terminology
 * preset row. Rendered from CatalogueEditSheet so admins can CRUD terms
 * without leaving the Catalogue page. Mirrors the columns surfaced by the
 * bulk XLSX (Terminology sheet) so the two stay aligned.
 */
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { listSections, type PresetSection } from '@/lib/terminology';

interface Props { editId: string | null; onSaved?: () => void; onCancel?: () => void; }

const SCOPES = [
  { value: 'diagnosis', label: 'Diagnosis' },
  { value: 'plan',      label: 'Treatment plan' },
  { value: 'notes',     label: 'Clinical notes' },
  { value: 'lab',       label: 'Lab / case submission' },
];

const SPECIALTIES = ['', 'ortho', 'perio', 'endo', 'prostho', 'oral_surgery', 'pedo', 'general'];

export default function TerminologyEditForm({ editId, onSaved, onCancel }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    scope: 'diagnosis',
    section: '',
    name: '',
    code: '',
    aliases: '',
    specialty: '',
    sort_order: 0,
    remarks_template: '',
    long_note_template: '',
    description: '',
    active: true,
  });
  const [sections, setSections] = useState<PresetSection[]>([]);

  // Load sections whenever scope changes.
  useEffect(() => {
    let cancelled = false;
    listSections(form.scope)
      .then((s) => { if (!cancelled) setSections(s); })
      .catch(() => { if (!cancelled) setSections([]); });
    return () => { cancelled = true; };
  }, [form.scope]);

  // Hydrate when editing.
  useEffect(() => {
    if (!editId) return;
    setLoading(true);
    (async () => {
      const { data, error } = await supabase.from('presets')
        .select('id, scope, section, name, code, aliases, specialty, sort_order, remarks_template, long_note_template, description, active')
        .eq('id', editId).maybeSingle();
      if (error || !data) { toast.error('Could not load term'); setLoading(false); return; }
      setForm({
        scope: (data as any).scope || 'diagnosis',
        section: (data as any).section || '',
        name: data.name || '',
        code: data.code || '',
        aliases: Array.isArray((data as any).aliases) ? (data as any).aliases.join(', ') : '',
        specialty: (data as any).specialty || '',
        sort_order: (data as any).sort_order ?? 0,
        remarks_template: (data as any).remarks_template || '',
        long_note_template: (data as any).long_note_template || '',
        description: data.description || '',
        active: data.active !== false,
      });
      setLoading(false);
    })();
  }, [editId]);

  const save = async () => {
    if (!form.name.trim()) { toast.error('Name is required'); return; }
    if (!form.scope) { toast.error('Scope is required'); return; }
    setSaving(true);
    const slug = form.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, '').slice(0, 60);
    const autoCode = form.scope && form.section && slug ? `term:${form.scope}:${form.section}:${slug}` : null;
    const aliases = form.aliases.split(',').map((s) => s.trim()).filter(Boolean);
    const payload: any = {
      type: 'terminology',
      category: 'terminology',
      scope: form.scope,
      section: form.section || null,
      name: form.name.trim(),
      code: form.code.trim() || autoCode,
      aliases,
      specialty: form.specialty || null,
      sort_order: Number(form.sort_order) || 0,
      remarks_template: form.remarks_template || null,
      long_note_template: form.long_note_template || null,
      description: form.description || null,
      active: form.active,
      applicable_modules: form.scope === 'lab' ? ['production'] : ['clinical'],
    };
    const op = editId
      ? supabase.from('presets').update(payload).eq('id', editId)
      : supabase.from('presets').insert(payload);
    const { error } = await op;
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(editId ? 'Term updated' : 'Term added');
    onSaved?.();
  };

  if (loading) {
    return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>;
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Scope</Label>
          <Select value={form.scope} onValueChange={(v) => setForm({ ...form, scope: v, section: '' })}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{SCOPES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Section</Label>
          <Select value={form.section || '__none'} onValueChange={(v) => setForm({ ...form, section: v === '__none' ? '' : v })}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="(none)" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">(none)</SelectItem>
              {sections.map((s) => <SelectItem key={s.id} value={s.key}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Name *</Label>
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-8 text-xs" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Code (auto if blank)</Label>
          <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="h-8 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Sort order</Label>
          <Input type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} className="h-8 text-xs" />
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Aliases (comma-separated)</Label>
        <Input value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} className="h-8 text-xs" placeholder="e.g. class 1 molar, angle I" />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Specialty</Label>
        <Select value={form.specialty || '__none'} onValueChange={(v) => setForm({ ...form, specialty: v === '__none' ? '' : v })}>
          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="(none)" /></SelectTrigger>
          <SelectContent>
            {SPECIALTIES.map((s) => <SelectItem key={s || '__none'} value={s || '__none'}>{s || '(none)'}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Remarks template (auto-suggested line when accepted)</Label>
        <Textarea value={form.remarks_template} onChange={(e) => setForm({ ...form, remarks_template: e.target.value })} rows={2} className="text-xs" />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Long note template (optional)</Label>
        <Textarea value={form.long_note_template} onChange={(e) => setForm({ ...form, long_note_template: e.target.value })} rows={3} className="text-xs" />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Description / internal note</Label>
        <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="text-xs" />
      </div>
      <div className="flex items-center gap-2">
        <Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} />
        <Label className="text-xs">Active</Label>
      </div>
      <div className="flex justify-end gap-2 pt-2 border-t">
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>}
        <Button size="sm" onClick={save} disabled={saving}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : (editId ? 'Save' : 'Add term')}</Button>
      </div>
    </div>
  );
}