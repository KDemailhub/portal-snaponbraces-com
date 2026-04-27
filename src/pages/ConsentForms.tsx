import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, Edit, Trash2, FileText, Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { sanitizeHtml } from '@/lib/sanitize';

interface ConsentTemplate {
  id: string;
  name: string;
  category: string;
  body_html: string;
  is_active: boolean;
  created_at: string;
}

const CATEGORIES = ['general', 'surgical', 'orthodontic', 'implant', 'pediatric', 'anesthesia'];

export default function ConsentForms() {
  const { isAdmin } = useRole();
  const [templates, setTemplates] = useState<ConsentTemplate[]>([]);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('general');
  const [bodyHtml, setBodyHtml] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadTemplates(); }, []);

  const loadTemplates = async () => {
    const { data } = await supabase.from('consent_templates').select('*').order('name');
    setTemplates(data || []);
  };

  const filtered = templates.filter(t =>
    !search || t.name.toLowerCase().includes(search.toLowerCase()) || t.category.includes(search.toLowerCase())
  );

  const openEdit = (tpl: ConsentTemplate) => {
    setEditId(tpl.id); setName(tpl.name); setCategory(tpl.category); setBodyHtml(tpl.body_html);
    setDialogOpen(true);
  };

  const openNew = () => {
    setEditId(null); setName(''); setCategory('general'); setBodyHtml('');
    setDialogOpen(true);
  };

  const save = async () => {
    if (!name.trim() || !bodyHtml.trim()) { toast.error('Name and body required'); return; }
    setSaving(true);
    const payload = { name, category, body_html: bodyHtml, is_active: true };
    const { error } = editId
      ? await supabase.from('consent_templates').update(payload).eq('id', editId)
      : await supabase.from('consent_templates').insert(payload);
    if (error) toast.error('Failed to save');
    else { toast.success('Template saved'); setDialogOpen(false); loadTemplates(); }
    setSaving(false);
  };

  const deleteTemplate = async (id: string) => {
    if (!confirm('Delete this consent template?')) return;
    await supabase.from('consent_templates').update({ is_active: false }).eq('id', id);
    toast.success('Template deactivated');
    loadTemplates();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Consent Form Templates</h1>
          <p className="text-sm text-muted-foreground">Manage printable consent forms with auto-fill placeholders</p>
        </div>
        {isAdmin && (
          <Button size="sm" onClick={openNew} className="gap-1"><Plus className="w-3 h-3" /> New Template</Button>
        )}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9 h-9" placeholder="Search templates..." value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <p className="text-xs text-muted-foreground">
        Placeholders: {'{{patient_name}}, {{doctor_name}}, {{date}}, {{tooth_numbers}}, {{procedure}}, {{patient_age}}'}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map(tpl => (
          <Card key={tpl.id} className={!tpl.is_active ? 'opacity-50' : ''}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary" /> {tpl.name}
                </CardTitle>
                {isAdmin && (
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => openEdit(tpl)}>
                      <Edit className="w-3 h-3" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => deleteTemplate(tpl.id)}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <Badge variant="outline" className="text-xs capitalize">{tpl.category}</Badge>
              <div className="mt-2 text-xs text-muted-foreground line-clamp-3" dangerouslySetInnerHTML={{ __html: sanitizeHtml(tpl.body_html) }} />
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editId ? 'Edit' : 'New'} Consent Template</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Name</Label>
                <Input className="h-8 text-xs" value={name} onChange={e => setName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map(c => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Body HTML</Label>
              <Textarea className="text-xs font-mono" rows={12} value={bodyHtml} onChange={e => setBodyHtml(e.target.value)} />
            </div>
            {bodyHtml && (
              <div>
                <Label className="text-xs">Preview</Label>
                <div className="prose prose-sm max-w-none border rounded p-3 bg-white text-black mt-1" dangerouslySetInnerHTML={{ __html: sanitizeHtml(bodyHtml) }} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
