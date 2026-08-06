import { useEffect } from 'react';
import { useLocation } from '@/lib/router-compat';

/**
 * Scrolls window + the main scroll container to top on every route change.
 * Improves the perception of responsiveness across cross-module navigation.
 */
export default function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0 });
    // Also reset the inner <main> scroller used by Layout
    document.querySelectorAll<HTMLElement>('main[class*="overflow-auto"]').forEach((el) => {
      el.scrollTo({ top: 0, left: 0 });
    });
  }, [pathname]);
  return null;
}
