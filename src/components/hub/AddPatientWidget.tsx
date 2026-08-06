/**
 * AddPatientWidget — minimal projected form. Pre-fills name/age/sex from
 * classifier entities and routes to /case-submission with state for the rest.
 * Keeps PatientResolver / full case-submission flow intact.
 */
import { useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { WidgetProps } from '@/lib/intent-registry';

export default function AddPatientWidget({ entities, onDone }: WidgetProps) {
  const navigate = useNavigate();
  const [name, setName] = useState((entities?.patient_name as string) || '');
  const [age, setAge] = useState((entities?.patient_age as string) || '');
  const [sex, setSex] = useState((entities?.patient_sex as string) || '');

  const proceed = () => {
    navigate('/case-submission', { state: { prefill: { patient_name: name, patient_age: age, patient_sex: sex } } });
    onDone?.();
  };

  return (
    <div className="space-y-3">
      <div className="text-sm text-muted-foreground">Quick start — full form opens after.</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
        <div><Label>Age</Label><Input value={age} onChange={(e) => setAge(e.target.value)} type="number" /></div>
        <div><Label>Sex</Label><Input value={sex} onChange={(e) => setSex(e.target.value)} placeholder="M / F / Other" /></div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Cancel</Button>
        <Button onClick={proceed} disabled={!name.trim()}>Continue</Button>
      </div>
    </div>
  );
}
