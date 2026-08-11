/**
 * StatusBadge — the single way a status is rendered anywhere in the app.
 *
 * Colour comes from the shared status→token map, so billing, production,
 * appointments and kanban all read the same state the same way in both themes.
 */
import { cn } from '@/lib/utils';
import { statusClass, statusSolidClass, statusDotClass, statusLabel } from '@/lib/status-tokens';

export default function StatusBadge({
  status,
  label,
  solid = false,
  dot = false,
  className,
}: {
  status: string | null | undefined;
  label?: string;
  solid?: boolean;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap',
        solid ? `${statusSolidClass(status)} border-transparent` : statusClass(status),
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', solid ? 'bg-current' : statusDotClass(status))} />}
      {label ?? statusLabel(status)}
    </span>
  );
}