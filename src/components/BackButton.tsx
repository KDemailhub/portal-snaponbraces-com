/**
 * BackButton — standardised back navigation.
 * Uses navigate(-1) when history exists, else falls back to a configurable route.
 */
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface BackButtonProps {
  fallback?: string;
  className?: string;
  variant?: 'ghost' | 'outline';
  label?: string;
}

export default function BackButton({
  fallback = '/',
  className,
  variant = 'ghost',
  label,
}: BackButtonProps) {
  const navigate = useNavigate();
  const handle = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(fallback);
    }
  };
  return (
    <Button
      variant={variant}
      size={label ? 'sm' : 'icon'}
      onClick={handle}
      aria-label="Back"
      className={cn('gap-1.5', className)}
    >
      <ArrowLeft className="h-4 w-4" />
      {label && <span className="text-xs">{label}</span>}
    </Button>
  );
}
