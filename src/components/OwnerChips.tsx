/**
 * OwnerChips — compact "referring clinic / doctor" chips for a case.
 * Drop these next to a patient/plan/kanban header so users always see who
 * owns the case in context. Values come straight off `patients` columns
 * `clinic_name` and `doctor_name`; empty values are omitted.
 */
import { Badge } from '@/components/ui/badge';
import { Building2, Stethoscope } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  clinicName?: string | null;
  doctorName?: string | null;
  size?: 'xs' | 'sm';
  className?: string;
}

export function OwnerChips({ clinicName, doctorName, size = 'xs', className }: Props) {
  const c = (clinicName || '').trim();
  const d = (doctorName || '').trim();
  if (!c && !d) return null;
  const textCls = size === 'xs' ? 'text-[10px] h-5 px-1.5' : 'text-xs h-6 px-2';
  const iconCls = size === 'xs' ? 'w-2.5 h-2.5' : 'w-3 h-3';
  return (
    <div className={cn('flex items-center gap-1 flex-wrap', className)}>
      {c && (
        <Badge variant="outline" className={cn('gap-1 font-normal max-w-[180px]', textCls)} title={`Clinic: ${c}`}>
          <Building2 className={cn('shrink-0', iconCls)} />
          <span className="truncate">{c}</span>
        </Badge>
      )}
      {d && (
        <Badge variant="outline" className={cn('gap-1 font-normal max-w-[180px]', textCls)} title={`Doctor: ${d}`}>
          <Stethoscope className={cn('shrink-0', iconCls)} />
          <span className="truncate">{d}</span>
        </Badge>
      )}
    </div>
  );
}

export default OwnerChips;