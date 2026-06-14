/**
 * ClinicalSwatch — one-line specialty-coloured chip for findings / procedures.
 * Resolves colour via the shared `useClinicalColorMap` hook so every clinical
 * surface (chart, plan editor, journey, PDF, share view) renders the same
 * colour for the same code / name.
 */
import React from 'react';
import { useClinicalColorMap } from '@/hooks/useClinicalColorMap';

interface Props {
  code?: string | null;
  name?: string | null;
  size?: number;            // px; default 10
  className?: string;
  rounded?: 'sm' | 'full';
  title?: string;
}

export const ClinicalSwatch: React.FC<Props> = ({
  code,
  name,
  size = 10,
  className = '',
  rounded = 'sm',
  title,
}) => {
  const { map } = useClinicalColorMap();
  const color = code ? map.forCode(code) : name ? map.forName(name) : 'hsl(var(--muted-foreground))';
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 ${rounded === 'full' ? 'rounded-full' : 'rounded-sm'} ${className}`}
      style={{ width: size, height: size, backgroundColor: color }}
      title={title}
    />
  );
};

export default ClinicalSwatch;
