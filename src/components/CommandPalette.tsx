import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem, CommandSeparator } from '@/components/ui/command';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import { supabase } from '@/integrations/supabase/client';
import {
  Users, FileText, LayoutGrid, Receipt, Calendar, Settings, Package,
  Truck, ClipboardList, MessageSquare, Search, Activity, Archive,
  PlusCircle, BarChart3, Warehouse, UserCog, Bell, Stethoscope,
  Clipboard, Syringe, QrCode, ShoppingCart
} from 'lucide-react';


interface SearchResult {
  id: string;
  label: string;
  sublabel?: string;
  path: string;
  icon: React.ReactNode;
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState<{ id: string; patient_name: string; patient_id_label: string | null; doctor_name: string | null }[]>([]);
  const [clinicalResults, setClinicalResults] = useState<SearchResult[]>([]);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { role, isAdmin, isCoordinator, isAccounts, isProduction, isDesigner, isDispatch, isReceptionist, isDoctor } = useRole();
  const { canOpen } = useRouteAccess();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setOpen(prev => !prev);
      }
    };
    document.addEventListener('keydown', handler);
    // Global event so the TabBar "+" (and any other UI) can open quick-nav
    // from any route, regardless of whether <Header /> is mounted.
    const openHandler = () => setOpen(true);
    window.addEventListener('lov:open-quick-nav', openHandler);
    return () => {
      document.removeEventListener('keydown', handler);
      window.removeEventListener('lov:open-quick-nav', openHandler);
    };
  }, []);

  useEffect(() => {
    if (!open || !user) return;
    supabase.from('patients').select('id, patient_name, patient_id_label, doctor_name')
      .is('archived_at', null).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setPatients(data || []));
  }, [open, user]);

  // Search clinical notes, findings, procedures when query is 3+ chars
  useEffect(() => {
    if (!open || !user || query.trim().length < 3) {
      setClinicalResults([]);
      return;
    }
    const q = query.trim();
    const timeout = setTimeout(async () => {
      const results: SearchResult[] = [];

      // Clinical notes
      const { data: notes } = await supabase.from('clinical_notes')
        .select('id, patient_id, assessment, note_type, created_at')
        .eq('is_deleted', false)
        .or(`assessment.ilike.%${q}%,subjective.ilike.%${q}%,objective.ilike.%${q}%`)
        .limit(5);
      if (notes) {
        for (const n of notes) {
          results.push({
            id: `note-${n.id}`,
            label: `${n.note_type?.toUpperCase() || 'SOAP'} Note`,
            sublabel: n.assessment?.slice(0, 60) || 'Clinical note',
            path: `/clinical-notes/${n.patient_id}`,
            icon: <Clipboard className="w-4 h-4" />,
          });
        }
      }

      // Clinical findings
      const { data: findings } = await supabase.from('clinical_findings')
        .select('id, patient_id, finding_description')
        .eq('is_deleted', false)
        .ilike('finding_description', `%${q}%`)
        .limit(5);
      if (findings) {
        for (const f of findings) {
          results.push({
            id: `finding-${f.id}`,
            label: 'Clinical Finding',
            sublabel: f.finding_description?.slice(0, 60) || '',
            path: `/patient/${f.patient_id}`,
            icon: <Search className="w-4 h-4" />,
          });
        }
      }

      // Procedures
      const { data: procs } = await supabase.from('procedure_records')
        .select('id, patient_id, procedure_name, status')
        .ilike('procedure_name', `%${q}%`)
        .limit(5);
      if (procs) {
        for (const p of procs) {
          results.push({
            id: `proc-${p.id}`,
            label: p.procedure_name,
            sublabel: `Status: ${p.status || 'pending'}`,
            path: `/patient/${p.patient_id}`,
            icon: <Syringe className="w-4 h-4" />,
          });
        }
      }

      setClinicalResults(results);
    }, 300);
    return () => clearTimeout(timeout);
  }, [open, user, query]);

  const modules = useMemo(() => {
    const items: SearchResult[] = [
      { id: 'dashboard', label: 'Dashboard', path: '/', icon: <LayoutGrid className="w-4 h-4" /> },
      { id: 'notifications', label: 'Notifications', path: '/notifications', icon: <Bell className="w-4 h-4" /> },
      { id: 'messages', label: 'Messages', path: '/messages', icon: <MessageSquare className="w-4 h-4" /> },
      { id: 'profile', label: 'My Profile', path: '/profile', icon: <UserCog className="w-4 h-4" /> },
    ];
    if (isAdmin || isCoordinator || isAccounts) {
      items.push({ id: 'billing', label: 'Billing', path: '/billing', icon: <Receipt className="w-4 h-4" /> });
    }
    if (isAdmin) {
      items.push(
        { id: 'team', label: 'Team', path: '/team', icon: <Users className="w-4 h-4" /> },
        { id: 'workspace-setup', label: 'Organisations & Team', path: '/workspace-setup', icon: <Settings className="w-4 h-4" /> },
        { id: 'workspace-records', label: 'Organisations & Team · Records list', path: '/workspace-setup?tab=advanced', icon: <ClipboardList className="w-4 h-4" /> },
        { id: 'workspace-circles', label: 'Organisations & Team · Groups', path: '/workspace-setup?tab=advanced', icon: <Users className="w-4 h-4" /> },
        { id: 'workspace-identity', label: 'Organisations & Team · Unmatched names', path: '/workspace-setup?tab=advanced', icon: <UserCog className="w-4 h-4" /> },
        { id: 'workspace-permissions', label: 'Organisations & Team · Permissions', path: '/workspace-setup?tab=advanced', icon: <Settings className="w-4 h-4" /> },
        { id: 'settings', label: 'Settings', path: '/settings', icon: <Settings className="w-4 h-4" /> },
        { id: 'presets', label: 'Forms & Lists', path: '/preset-forms', icon: <ClipboardList className="w-4 h-4" /> },
        { id: 'archives', label: 'Archived Items', path: '/archives', icon: <Archive className="w-4 h-4" /> },
        { id: 'audit', label: 'Activity History', path: '/audit-logs', icon: <Activity className="w-4 h-4" /> },
        { id: 'crm', label: 'Contacts', path: '/crm', icon: <Users className="w-4 h-4" /> },
        { id: 'finance', label: 'Finance Overview', path: '/finance', icon: <BarChart3 className="w-4 h-4" /> },
        { id: 'contribution-ledger', label: 'Earnings & Shares', path: '/finance/ledger', icon: <BarChart3 className="w-4 h-4" /> },
        { id: 'rate-cards', label: 'Share Rates & Terms', path: '/finance/rate-cards', icon: <BarChart3 className="w-4 h-4" /> },
      );
    }
    if (isAdmin || isProduction || isCoordinator || isDesigner) {
      items.push(
        { id: 'production', label: 'Production', path: '/production', icon: <Package className="w-4 h-4" /> },
      );
    }
    if (isAdmin || isDispatch || isCoordinator) {
      items.push({ id: 'dispatch', label: 'Dispatch', path: '/dispatch', icon: <Truck className="w-4 h-4" /> });
    }
    if (isAdmin || isProduction || isCoordinator) {
      items.push({ id: 'inventory', label: 'Inventory', path: '/inventory', icon: <Warehouse className="w-4 h-4" /> });
    }
    if (isAdmin || isCoordinator || isReceptionist || isDoctor) {
      items.push({ id: 'appointments', label: 'Appointments', path: '/appointments', icon: <Calendar className="w-4 h-4" /> });
    }
    items.push(
      { id: 'kanban', label: 'Status Board', path: '/kanban', icon: <LayoutGrid className="w-4 h-4" /> },
      { id: 'assets', label: 'All Files', path: '/assets', icon: <FileText className="w-4 h-4" /> },
      { id: 'submitted', label: 'Case Requests', path: '/submitted-cases', icon: <ClipboardList className="w-4 h-4" /> },
      // The storefront is in the sidebar for the same roles, so quick-nav
      // offers it too; route-access filtering below keeps it honest.
      { id: 'shop', label: 'Shop', path: '/shop', icon: <ShoppingCart className="w-4 h-4" /> },
      { id: 'my-orders', label: 'My orders', path: '/my-orders', icon: <Receipt className="w-4 h-4" /> },
    );

    // Never offer a destination the page itself would refuse to open.
    return items.filter((i) => canOpen(i.path));
  }, [role, isAdmin, isCoordinator, isAccounts, isProduction, isDesigner, isDispatch, isReceptionist, isDoctor, canOpen]);

  const quickActions = useMemo(() => {
    const items: SearchResult[] = [
      { id: 'new-case', label: 'New Case Request', path: '/case-submission', icon: <PlusCircle className="w-4 h-4" /> },
    ];
    if (isAdmin || isAccounts) {
      items.push({ id: 'new-invoice', label: 'New Invoice', path: '/billing/new', icon: <PlusCircle className="w-4 h-4" /> });
    }
    if (isAdmin || isProduction || isCoordinator) {
      items.push({ id: 'new-job', label: 'New Production Job', path: '/production/new', icon: <PlusCircle className="w-4 h-4" /> });
    }
    return items.filter((i) => canOpen(i.path));
  }, [role, isAdmin, isAccounts, isProduction, isCoordinator, canOpen]);

  const filteredPatients = useMemo(() => {
    if (!query.trim()) return patients.slice(0, 8);
    const q = query.toLowerCase();
    return patients.filter(p =>
      p.patient_name.toLowerCase().includes(q) ||
      p.patient_id_label?.toLowerCase().includes(q) ||
      p.doctor_name?.toLowerCase().includes(q)
    ).slice(0, 10);
  }, [patients, query]);

  const go = (path: string) => {
    setOpen(false);
    setQuery('');
    navigate(path);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search projects, notes, findings and more... (⌘K)" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        {/* Projects */}
        {filteredPatients.length > 0 && (
          <CommandGroup heading="Projects">
            {filteredPatients.map(p => (
              <CommandItem key={p.id} onSelect={() => go(`/patient/${p.id}`)}>
                <Stethoscope className="w-4 h-4 mr-2" />
                <div>
                  <span className="text-sm">{p.patient_name}</span>
                  {p.patient_id_label && <span className="text-xs text-muted-foreground ml-2">{p.patient_id_label}</span>}
                  {p.doctor_name && <span className="text-xs text-muted-foreground ml-2">Dr. {p.doctor_name}</span>}
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {/* Clinical Results */}
        {clinicalResults.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Clinical Records">
              {clinicalResults.map(r => (
                <CommandItem key={r.id} onSelect={() => go(r.path)}>
                  {r.icon}
                  <div className="ml-2">
                    <span className="text-sm">{r.label}</span>
                    {r.sublabel && <span className="text-xs text-muted-foreground ml-2">{r.sublabel}</span>}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        <CommandSeparator />

        {/* Quick Actions */}
        <CommandGroup heading="Quick Actions">
          <CommandItem onSelect={() => {
            setOpen(false);
            window.dispatchEvent(new Event('lov:open-scan-qr'));
          }}>
            <QrCode className="h-4 w-4" />
            <span className="ml-2">Scan patient QR</span>
          </CommandItem>
          {quickActions.map(a => (
            <CommandItem key={a.id} onSelect={() => go(a.path)}>
              {a.icon}
              <span className="ml-2">{a.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        {/* Modules */}
        <CommandGroup heading="Modules">
          {modules.map(m => (
            <CommandItem key={m.id} onSelect={() => go(m.path)}>
              {m.icon}
              <span className="ml-2">{m.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
