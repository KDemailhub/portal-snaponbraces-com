import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Search, ImageIcon, Film, FileText, Music, LayoutGrid, List, Check } from 'lucide-react';
import { SignedImage } from '@/components/SignedImage';

interface PickedAsset {
  id: string;
  url: string;
  name: string;
  type: string;
  size?: number;
}

interface AssetPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (files: PickedAsset[]) => void;
  multiSelect?: boolean;
  filterTypes?: string[]; // e.g. ['image'], ['video'], ['audio']
}

interface AssetItem {
  id: string;
  file_url: string;
  file_type: string;
  original_name: string;
  category: string;
  created_at: string;
  case_id: string | null;
  patient_name?: string;
  tags?: string[];
  file_size?: number;
}

const CATEGORIES = ['All', 'Photo', 'X-Ray', 'STL', 'Video', 'Document', 'Audio', 'Plan Section', 'Case Attachment'];

export default function AssetPickerDialog({ open, onClose, onSelect, multiSelect = false, filterTypes }: AssetPickerDialogProps) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { canAccessPatient } = useUserScope();
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterTag, setFilterTag] = useState('All');
  const [allTags, setAllTags] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    if (open) {
      setSelectedIds(new Set());
      setSearch('');
      fetchAssets();
    }
  }, [open]);

  const fetchAssets = async () => {
    setLoading(true);
    const { data: assetData } = await supabase
      .from('assets')
      .select('*')
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(500);

    if (!assetData) { setLoading(false); return; }

    // Get patient names for context
    const caseIds = [...new Set(assetData.map(a => a.case_id).filter(Boolean))] as string[];
    let patientMap: Record<string, string> = {};
    let scopedCaseIds = new Set<string>();

    if (caseIds.length > 0) {
      const { data: patients } = await supabase.from('patients')
        .select('id, patient_name, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id')
        .in('id', caseIds)
        .limit(1000);
      const scopedPatients = isAdmin ? (patients || []) : (patients || []).filter(p => canAccessPatient(p));
      scopedPatients.forEach(p => { patientMap[p.id] = p.patient_name; scopedCaseIds.add(p.id); });
    }

    const scopedAssets = isAdmin ? assetData : assetData.filter(a => !a.case_id || scopedCaseIds.has(a.case_id));
    
    setAssets(scopedAssets.map(a => ({
      id: a.id,
      file_url: a.file_url,
      file_type: a.file_type || 'application/octet-stream',
      original_name: a.original_name || 'Untitled',
      category: a.category || 'Other',
      created_at: a.created_at,
      case_id: a.case_id,
      patient_name: a.case_id ? patientMap[a.case_id] || 'Unknown' : undefined,
      tags: (a as any).tags || [],
      file_size: a.file_size || undefined,
    })));
    // Build tag list
    const tagSet = new Set<string>();
    scopedAssets.forEach(a => ((a as any).tags || []).forEach((t: string) => tagSet.add(t)));
    setAllTags([...tagSet].sort());
    setLoading(false);
  };

  const filtered = useMemo(() => {
    let result = assets;

    // Filter by media type if specified
    if (filterTypes && filterTypes.length > 0) {
      result = result.filter(a => filterTypes.some(ft => a.file_type.startsWith(ft)));
    }

    if (search) {
      const q = search.toLowerCase();
      result = result.filter(a =>
        a.original_name.toLowerCase().includes(q) ||
        (a.patient_name || '').toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        (a.tags || []).some(t => t.toLowerCase().includes(q))
      );
    }
    if (filterCategory !== 'All') result = result.filter(a => a.category === filterCategory);
    if (filterTag !== 'All') result = result.filter(a => (a.tags || []).includes(filterTag));
    return result;
  }, [assets, search, filterCategory, filterTag, filterTypes]);

  const toggleSelect = (id: string) => {
    if (!multiSelect) {
      setSelectedIds(new Set([id]));
      return;
    }
    setSelectedIds(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const handleConfirm = () => {
    const picked: PickedAsset[] = [];
    selectedIds.forEach(id => {
      const asset = assets.find(a => a.id === id);
      if (asset) picked.push({ id: asset.id, url: asset.file_url, name: asset.original_name, type: asset.file_type, size: asset.file_size });
    });
    onSelect(picked);
    onClose();
  };

  const getIcon = (type: string) => {
    if (type.startsWith('image')) return <ImageIcon className="w-4 h-4" />;
    if (type.startsWith('video')) return <Film className="w-4 h-4" />;
    if (type.startsWith('audio')) return <Music className="w-4 h-4" />;
    return <FileText className="w-4 h-4" />;
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Pick from Library</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 mb-3">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search by name, patient, tags..." className="pl-9 h-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Select value={filterCategory} onValueChange={setFilterCategory}>
            <SelectTrigger className="w-32 h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          {allTags.length > 0 && (
            <SearchableSelect
              value={filterTag}
              onValueChange={setFilterTag}
              className="w-28 h-9 text-xs"
              placeholder="Tag"
              searchPlaceholder="Search tags…"
              options={[{ value: 'All', label: 'All Tags' }, ...allTags.map(t => ({ value: t, label: t }))]}
            />
          )}
          <div className="flex items-center border rounded-md overflow-hidden">
            <Button variant={viewMode === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-8 rounded-none" onClick={() => setViewMode('grid')}><LayoutGrid className="w-3 h-3" /></Button>
            <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-8 rounded-none" onClick={() => setViewMode('list')}><List className="w-3 h-3" /></Button>
          </div>
        </div>

        <p className="text-xs text-muted-foreground mb-2">{filtered.length} file{filtered.length !== 1 ? 's' : ''} • {selectedIds.size} selected</p>

        <div className="flex-1 overflow-y-auto min-h-0">
          {loading ? (
            <p className="text-center py-8 text-muted-foreground text-sm">Loading assets...</p>
          ) : filtered.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground text-sm">No assets found</p>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filtered.map(asset => (
                <div
                  key={asset.id}
                  className={`relative border rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-primary/50 transition-all ${selectedIds.has(asset.id) ? 'ring-2 ring-primary' : ''}`}
                  onClick={() => toggleSelect(asset.id)}
                >
                  {selectedIds.has(asset.id) && (
                    <div className="absolute top-1 right-1 z-10 bg-primary rounded-full p-0.5">
                      <Check className="w-3 h-3 text-primary-foreground" />
                    </div>
                  )}
                  <div className="h-24 bg-muted/30 flex items-center justify-center">
                    {asset.file_type.startsWith('image') ? (
                      <SignedImage src={asset.file_url} alt={asset.original_name} className="w-full h-full object-cover" />
                    ) : (
                      getIcon(asset.file_type)
                    )}
                  </div>
                  <div className="p-2">
                    <p className="text-[10px] font-medium truncate">{asset.original_name}</p>
                    {asset.patient_name && <p className="text-[9px] text-muted-foreground truncate">{asset.patient_name}</p>}
                    {asset.tags && asset.tags.length > 0 && (
                      <div className="flex flex-wrap gap-0.5 mt-1">
                        {asset.tags.slice(0, 2).map(t => <Badge key={t} variant="outline" className="text-[8px] h-3 px-1">{t}</Badge>)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map(asset => (
                <div
                  key={asset.id}
                  className={`flex items-center gap-3 p-2 rounded-md cursor-pointer hover:bg-muted/50 ${selectedIds.has(asset.id) ? 'bg-primary/10 ring-1 ring-primary' : ''}`}
                  onClick={() => toggleSelect(asset.id)}
                >
                  <Checkbox checked={selectedIds.has(asset.id)} className="pointer-events-none" />
                  <div className="w-8 h-8 bg-muted/30 rounded flex items-center justify-center shrink-0">
                    {asset.file_type.startsWith('image') ? (
                      <SignedImage src={asset.file_url} alt="" className="w-full h-full object-cover rounded" />
                    ) : getIcon(asset.file_type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">{asset.original_name}</p>
                    <p className="text-[10px] text-muted-foreground truncate">{asset.patient_name || 'No project'} • {asset.category}</p>
                  </div>
                  {asset.tags && asset.tags.length > 0 && (
                    <div className="flex gap-0.5">
                      {asset.tags.slice(0, 2).map(t => <Badge key={t} variant="outline" className="text-[8px] h-4 px-1">{t}</Badge>)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={selectedIds.size === 0} onClick={handleConfirm}>
            Use Selected ({selectedIds.size})
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
