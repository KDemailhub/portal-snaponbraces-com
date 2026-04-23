/**
 * Subtle 2px top strip coloured by the active module.
 * Kept as a sibling, not as a layout-shifter — absolutely positioned at top of <main>.
 */
import { useModuleAccent } from '@/hooks/useModuleAccent';

export default function ModuleAccentStrip() {
  const { cssVar } = useModuleAccent();
  return (
    <div
      aria-hidden="true"
      className="absolute top-0 left-0 right-0 h-[2px] z-10 pointer-events-none transition-colors duration-300"
      style={{ background: `hsl(var(${cssVar}))` }}
    />
  );
}
