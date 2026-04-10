import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { UserPlus, X, Plus, Star } from 'lucide-react';
import type { AppRole } from '@/hooks/useRole';

interface Assignment {
  type: 'patient' | 'clinic' | 'doctor' | 'lab' | 'company';
  value: string;
  expires_at: string | null;
  is_primary: boolean;
}

interface CreateUserDialogProps {
  patients: { id: string; patient_name: string }[];
  onCreated?: () => void;
}

const ROLE_GROUPS: { label: string; roles: { value: AppRole; label: string; desc: string }[] }[] = [
  {
    label: 'External',
    roles: [
      { value: 'user', label: 'User', desc: 'General external user' },
      { value: 'lab', label: 'Lab', desc: 'Partner lab access' },
      { value: 'clinic', label: 'Clinic', desc: 'Clinic staff access' },
      { value: 'doctor', label: 'Doctor / Dentist', desc: 'Treating doctor/dentist' },
    ],
  },
  {
    label: 'Internal Staff',
    roles: [
      { value: 'coordinator', label: 'Coordinator', desc: 'Full operational access' },
      { value: 'receptionist', label: 'Receptionist', desc: 'Appointments & front desk' },
      { value: 'customer_agent', label: 'Customer Agent', desc: 'Case & client management' },
      { value: 'accounts', label: 'Accounts', desc: 'Billing & finance' },
      { value: 'sales', label: 'Sales', desc: 'CRM & invoices (read)' },
      { value: 'production', label: 'Production', desc: 'Manufacturing stages' },
      { value: 'dispatch', label: 'Dispatch', desc: 'Shipping & logistics' },
      { value: 'designer', label: 'Designer', desc: 'Design & design approval' },
    ],
  },
  {
    label: 'Administration',
    roles: [
      { value: 'admin', label: 'Admin', desc: 'Full system access' },
    ],
  },
];

const ROLE_COLORS: Record<string, string> = {
  admin: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  coordinator: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400',
  receptionist: 'bg-violet-100 text-violet-800 dark:bg-violet-900/30 dark:text-violet-400',
  production: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
  designer: 'bg-pink-100 text-pink-800 dark:bg-pink-900/30 dark:text-pink-400',
  dispatch: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-400',
  accounts: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  sales: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  customer_agent: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400',
  lab: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  clinic: 'bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-400',
  doctor: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  user: 'bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-400',
};

export { ROLE_GROUPS, ROLE_COLORS };

export default function CreateUserDialog({ patients, onCreated }: CreateUserDialogProps) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [passwordHint, setPasswordHint] = useState('');
  const [selectedRole, setSelectedRole] = useState<AppRole>('user');
  const [expiresAt, setExpiresAt] = useState('');
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [assignType, setAssignType] = useState<'patient' | 'clinic' | 'doctor' | 'lab' | 'company'>('patient');
  const [assignValue, setAssignValue] = useState('');
  const [assignIsPrimary, setAssignIsPrimary] = useState(false);
  const [loading, setLoading] = useState(false);
  const [entities, setEntities] = useState<{ id: string; entity_name: string; entity_type: string }[]>([]);

  useEffect(() => {
    supabase.from('settings_entities').select('*').order('entity_name').then(({ data }) => {
      setEntities(data || []);
    });
  }, [open]);

  const addAssignment = () => {
    if (!assignValue) return;
    if (assignments.some(a => a.type === assignType && a.value === assignValue)) {
      toast.error('Assignment already added');
      return;
    }
    setAssignments(prev => [...prev, {
      type: assignType,
      value: assignValue,
      expires_at: expiresAt || null,
      is_primary: assignIsPrimary,
    }]);
    setAssignValue('');
    setAssignIsPrimary(false);
  };

  const removeAssignment = (index: number) => {
    setAssignments(prev => prev.filter((_, i) => i !== index));
  };

  const getAssignmentOptions = () => {
    switch (assignType) {
      case 'patient':
        return patients.map(p => ({ value: p.id, label: p.patient_name }));
      case 'clinic':
        return entities.filter(e => e.entity_type === 'clinic').map(e => ({ value: e.entity_name, label: e.entity_name }));
      case 'doctor':
        return entities.filter(e => e.entity_type === 'doctor').map(e => ({ value: e.entity_name, label: e.entity_name }));
      case 'lab':
        return entities.filter(e => e.entity_type === 'lab').map(e => ({ value: e.entity_name, label: e.entity_name }));
      case 'company':
        return entities.filter(e => e.entity_type === 'company').map(e => ({ value: e.entity_name, label: e.entity_name }));
      default:
        return [];
    }
  };

  // Internal staff roles don't need entity assignments (they get module access via role)
  const isStaffRole = ['coordinator', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'sales', 'customer_agent', 'admin'].includes(selectedRole);

  const handleCreate = async () => {
    if (!email || !password) return;
    if (!isStaffRole && assignments.length === 0) {
      toast.error('Add at least one assignment for external users');
      return;
    }

    setLoading(true);
    try {
      const res = await supabase.functions.invoke('create-user', {
        body: {
          email,
          password,
          display_name: displayName || email,
          password_hint: passwordHint || null,
          role: selectedRole,
          assignments: assignments.map(a => ({
            type: a.type,
            value: a.value,
            expires_at: a.expires_at,
            is_primary: a.is_primary,
          })),
        },
      });

      if (res.error) throw new Error(res.error.message);
      if (res.data?.error) throw new Error(res.data.error);

      toast.success(`User ${email} created as ${selectedRole}`);
      setOpen(false);
      setEmail('');
      setPassword('');
      setDisplayName('');
      setPasswordHint('');
      setSelectedRole('user');
      setExpiresAt('');
      setAssignments([]);
      onCreated?.();
    } catch (err: any) {
      toast.error(err.message || 'Failed to create user');
    }
    setLoading(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <UserPlus className="w-4 h-4" /> Create User
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create New User</DialogTitle>
          <DialogDescription>
            Create a user account with role and access assignments.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Email *</Label>
              <Input type="email" placeholder="user@clinic.com" value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Password *</Label>
              <Input type="text" placeholder="Set password" value={password} onChange={e => setPassword(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Display Name</Label>
              <Input placeholder="Dr. Smith" value={displayName} onChange={e => setDisplayName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Password Hint</Label>
              <Input placeholder="For your reference" value={passwordHint} onChange={e => setPasswordHint(e.target.value)} />
            </div>
          </div>

          <Separator />

          {/* Role Selection */}
          <div className="space-y-2">
            <Label>Role *</Label>
            <Select value={selectedRole} onValueChange={(v) => setSelectedRole(v as AppRole)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLE_GROUPS.map(group => (
                  <div key={group.label}>
                    <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{group.label}</div>
                    {group.roles.map(r => (
                      <SelectItem key={r.value} value={r.value}>
                        <div className="flex items-center gap-2">
                          <span>{r.label}</span>
                          <span className="text-xs text-muted-foreground">— {r.desc}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </div>
                ))}
              </SelectContent>
            </Select>
            <Badge className={`text-xs ${ROLE_COLORS[selectedRole] || ''}`}>{selectedRole}</Badge>
          </div>

          {/* Assignment section — shown for external roles + optionally for staff */}
          <div className="space-y-2">
            <Label>{isStaffRole ? 'Entity Assignments (optional)' : 'Assign Access *'}</Label>
            {isStaffRole && (
              <p className="text-xs text-muted-foreground">Staff get module access via role. Assignments further scope their data visibility.</p>
            )}
            <div className="space-y-2">
              <div className="space-y-2">
                <Label className="text-xs">Expiry Date (optional)</Label>
                <Input type="date" value={expiresAt} onChange={e => setExpiresAt(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="flex gap-2">
                <Select value={assignType} onValueChange={(v: 'patient' | 'clinic' | 'doctor' | 'lab' | 'company') => { setAssignType(v); setAssignValue(''); }}>
                  <SelectTrigger className="w-[110px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="patient">Patient</SelectItem>
                    <SelectItem value="clinic">Clinic</SelectItem>
                    <SelectItem value="doctor">Doctor</SelectItem>
                    <SelectItem value="lab">Lab</SelectItem>
                    <SelectItem value="company">Company</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={assignValue} onValueChange={setAssignValue}>
                  <SelectTrigger className="flex-1">
                    <SelectValue placeholder={`Select ${assignType}...`} />
                  </SelectTrigger>
                  <SelectContent>
                    {getAssignmentOptions().map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" size="icon" variant="outline" onClick={addAssignment} disabled={!assignValue}>
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
              {assignType !== 'patient' && (
                <div className="flex items-center gap-2 mt-1">
                  <Checkbox id="is_primary" checked={assignIsPrimary} onCheckedChange={(v) => setAssignIsPrimary(!!v)} />
                  <Label htmlFor="is_primary" className="text-xs cursor-pointer">Mark as Primary contact for this entity</Label>
                </div>
              )}
            </div>
          </div>

          {assignments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {assignments.map((a, i) => (
                <Badge key={i} variant="secondary" className="gap-1 pr-1">
                  {a.is_primary && <Star className="w-3 h-3 fill-yellow-500 text-yellow-500" />}
                  <span className="text-xs capitalize">{a.type}:</span>
                  <span className="text-xs font-medium">
                    {a.type === 'patient' ? patients.find(p => p.id === a.value)?.patient_name || a.value : a.value}
                  </span>
                  {a.expires_at && <span className="text-[10px] text-muted-foreground">exp:{a.expires_at}</span>}
                  <button onClick={() => removeAssignment(i)} className="ml-1 hover:text-destructive">
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={handleCreate} disabled={loading || !email || !password || (!isStaffRole && assignments.length === 0)} className="dental-gradient">
            {loading ? 'Creating...' : 'Create User'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
