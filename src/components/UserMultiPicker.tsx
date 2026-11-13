/**
 * UserMultiPicker — multi-select live-search user picker for RBAC assignment.
 * Tabs: All · Team (staff roles) · Doctors/Clinics (CRM) · Patients.
 * Shows display name, role chip, clinic/lab tag. Selected users appear as
 * removable chips below the search box.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { X, Search, User } from 'lucide-react';

interface PickableUser {
  user_id: string;
  display_name: string | null;
  role: string | null;
  clinic_name: string | null;
  doctor_name: string | null;
  lab_name: string | null;
}

const STAFF_ROLES = new Set(['admin','doctor','coordinator','receptionist','customer_agent','sales','production','designer','dispatch','accounts']);
const CRM_ROLES = new Set(['lab','clinic']);

interface Props {
  value: string[];
  onChange: (ids: string[]) => void;
}

export default function UserMultiPicker({ value, onChange }: Props) {
  const [users, setUsers] = useState<PickableUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'team' | 'crm' | 'patients'>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    (async () => {
      // Cap full-table scans at 500 — picker is for selection, not directory
      // listing. Above 500 users this UX is broken regardless and needs a
      // dedicated server-side search.
      const [{ data: profiles }, { data: roles }, { data: assigns }] = await Promise.all([
        supabase.from('profiles_public').select('user_id, display_name').limit(500),
        supabase.from('user_roles').select('user_id, role').limit(500),
        supabase.from('user_assignments').select('user_id, assignment_type, assignment_value').limit(500),
      ]);
      const roleMap = new Map<string, string>();
      (roles || []).forEach((r: any) => { if (!roleMap.has(r.user_id)) roleMap.set(r.user_id, r.role); });
      const assignMap = new Map<string, { clinic?: string; doctor?: string; lab?: string }>();
      (assigns || []).forEach((a: any) => {
        const cur = assignMap.get(a.user_id) || {};
        if (a.assignment_type === 'clinic') cur.clinic = a.assignment_value;
        if (a.assignment_type === 'doctor') cur.doctor = a.assignment_value;
        if (a.assignment_type === 'lab') cur.lab = a.assignment_value;
        assignMap.set(a.user_id, cur);
      });
      const merged: PickableUser[] = (profiles || []).map((p: any) => ({
        user_id: p.user_id,
        display_name: p.display_name,
        role: roleMap.get(p.user_id) || null,
        clinic_name: assignMap.get(p.user_id)?.clinic || null,
        doctor_name: assignMap.get(p.user_id)?.doctor || null,
        lab_name: assignMap.get(p.user_id)?.lab || null,
      }));
      setUsers(merged);
      setLoading(false);
    })();
  }, []);

  const filtered = useMemo(() => {
    let list = users;
    if (tab === 'team') list = list.filter(u => u.role && STAFF_ROLES.has(u.role));
    else if (tab === 'crm') list = list.filter(u => u.role && CRM_ROLES.has(u.role));
    else if (tab === 'patients') list = list.filter(u => u.role === 'patient');
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(u =>
        (u.display_name || '').toLowerCase().includes(q) ||
        (u.clinic_name || '').toLowerCase().includes(q) ||
        (u.doctor_name || '').toLowerCase().includes(q) ||
        (u.lab_name || '').toLowerCase().includes(q) ||
        u.user_id.toLowerCase().includes(q)
      );
    }
    return list.slice(0, 50);
  }, [users, tab, query]);

  const selectedUsers = useMemo(
    () => value.map(id => users.find(u => u.user_id === id) || { user_id: id, display_name: 'Unknown user', role: null, clinic_name: null, doctor_name: null, lab_name: null }),
    [value, users]
  );

  const toggle = (id: string) => {
    if (value.includes(id)) onChange(value.filter(v => v !== id));
    else onChange([...value, id]);
  };

  return (
    <div className="space-y-2">
      <Tabs value={tab} onValueChange={(v: any) => setTab(v)}>
        <TabsList className="grid grid-cols-4 w-full">
          <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
          <TabsTrigger value="team" className="text-xs">Team</TabsTrigger>
          <TabsTrigger value="crm" className="text-xs">Contacts</TabsTrigger>
          <TabsTrigger value="patients" className="text-xs">Patients</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search by name, clinic, doctor, lab…"
          className="pl-8 text-sm h-9"
        />
      </div>
      <ScrollArea className="h-44 rounded border">
        {loading ? (
          <div className="text-xs text-muted-foreground p-3">Loading users…</div>
        ) : filtered.length === 0 ? (
          <div className="text-xs text-muted-foreground p-3">No users match.</div>
        ) : (
          <ul className="divide-y">
            {filtered.map(u => {
              const checked = value.includes(u.user_id);
              const tag = u.clinic_name || u.lab_name || u.doctor_name;
              return (
                <li
                  key={u.user_id}
                  onClick={() => toggle(u.user_id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 text-sm cursor-pointer hover:bg-muted/60 ${checked ? 'bg-primary/5' : ''}`}
                >
                  <div className="h-6 w-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-medium shrink-0">
                    {(u.display_name || 'U').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="truncate font-medium text-xs">{u.display_name || u.user_id.slice(0, 8)}</div>
                    {tag && <div className="truncate text-[10px] text-muted-foreground">{tag}</div>}
                  </div>
                  {u.role && <Badge variant="outline" className="text-[10px] capitalize px-1.5 py-0">{u.role}</Badge>}
                  {checked && <Badge className="text-[10px] px-1.5 py-0">Selected</Badge>}
                </li>
              );
            })}
          </ul>
        )}
      </ScrollArea>
      {selectedUsers.length > 0 && (
        <div>
          <div className="text-xs text-muted-foreground mb-1">Selected ({selectedUsers.length})</div>
          <div className="flex flex-wrap gap-1">
            {selectedUsers.map(u => (
              <Badge key={u.user_id} variant="secondary" className="gap-1 pl-2 pr-1 py-0.5 text-xs">
                <User className="w-3 h-3" />
                <span className="truncate max-w-[140px]">{u.display_name || u.user_id.slice(0, 8)}</span>
                <button
                  type="button"
                  onClick={() => toggle(u.user_id)}
                  className="ml-0.5 rounded hover:bg-background/60 p-0.5"
                  aria-label="Remove"
                >
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Helper hook used by the roles picker to show "n users in selected roles". */
export function useRoleCounts(): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('user_roles').select('role').limit(2000);
      const out: Record<string, number> = {};
      (data || []).forEach((r: any) => { out[r.role] = (out[r.role] || 0) + 1; });
      setCounts(out);
    })();
  }, []);
  return counts;
}
