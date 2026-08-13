/**
 * OwnerChips — compact "referring clinic / doctor" chips for a case.
 * Drop these next to a patient/plan/kanban header so users always see who
 * owns the case in context.
 *
 * Labels come from the `patients` columns `clinic_name` / `doctor_name`.
 * When the matching real record id is passed (`clinicId` / `doctorId`) the chip
 * becomes navigable and opens that record in the CRM hub; without an id it
 * stays a plain label, so an unlinked name never pretends to be a link.
 */
import { Badge } from '@/components/ui/badge';
import { Building2, Stethoscope } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { cn } from '@/lib/utils';
import { useEntityDirectory } from '@/hooks/useEntityDirectory';

interface Props {
  clinicName?: string | null;
  doctorName?: string | null;
  clinicId?: string | null;
  doctorId?: string | null;
  size?: 'xs' | 'sm';
  className?: string;
}

export function OwnerChips({ clinicName, doctorName, clinicId, doctorId, size = 'xs', className }: Props) {
  const { idFor } = useEntityDirectory();
  const c = (clinicName || '').trim();
  const d = (doctorName || '').trim();
  if (!c && !d) return null;
  const resolvedClinicId = clinicId ?? idFor('clinic', c);
  const resolvedDoctorId = doctorId ?? idFor('doctor', d);
  const textCls = size === 'xs' ? 'text-[10px] h-5 px-1.5' : 'text-xs h-6 px-2';
  const iconCls = size === 'xs' ? 'w-2.5 h-2.5' : 'w-3 h-3';

  const chip = (label: string, id: string | null | undefined, Icon: typeof Building2, kind: string) => {
    const body = (
      <Badge
        variant="outline"
        className={cn(
          'gap-1 font-normal max-w-[180px]',
          textCls,
          id && 'cursor-pointer hover:bg-accent hover:text-accent-foreground',
        )}
        title={id ? `${kind}: ${label} — open record` : `${kind}: ${label} (not linked to a record yet)`}
      >
        <Icon className={cn('shrink-0', iconCls)} />
        <span className="truncate">{label}</span>
      </Badge>
    );
    if (!id) return body;
    return (
      <Link
        key={id}
        to={`/crm?entity=${id}`}
        onClick={e => e.stopPropagation()}
        className="inline-flex max-w-[180px]"
      >
        {body}
      </Link>
    );
  };

  return (
    <div className={cn('flex items-center gap-1 flex-wrap', className)}>
      {c && chip(c, resolvedClinicId, Building2, 'Clinic')}
      {d && chip(d, resolvedDoctorId, Stethoscope, 'Doctor')}
    </div>
  );
}

export default OwnerChips;
