import { useEffect } from 'react';

/**
 * Sets <title> and og:title / og:description meta on mount and restores on unmount.
 * Used by share-link routes to give clean previews instead of the default app title.
 */
export function useDocumentTitle(title: string, description?: string) {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = title;

    const setMeta = (selector: string, attr: string, value: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        if (selector.includes('property=')) {
          el.setAttribute('property', selector.match(/property="([^"]+)"/)?.[1] || '');
        } else if (selector.includes('name=')) {
          el.setAttribute('name', selector.match(/name="([^"]+)"/)?.[1] || '');
        }
        document.head.appendChild(el);
      }
      const prev = el.getAttribute(attr);
      el.setAttribute(attr, value);
      return prev;
    };

    const prevOgTitle = setMeta('meta[property="og:title"]', 'content', title);
    const prevTwTitle = setMeta('meta[name="twitter:title"]', 'content', title);
    let prevOgDesc: string | null = null;
    let prevTwDesc: string | null = null;
    if (description) {
      prevOgDesc = setMeta('meta[property="og:description"]', 'content', description);
      prevTwDesc = setMeta('meta[name="twitter:description"]', 'content', description);
    }

    return () => {
      document.title = prevTitle;
      const setBack = (selector: string, val: string | null) => {
        const el = document.head.querySelector<HTMLMetaElement>(selector);
        if (el && val != null) el.setAttribute('content', val);
      };
      setBack('meta[property="og:title"]', prevOgTitle);
      setBack('meta[name="twitter:title"]', prevTwTitle);
      if (description) {
        setBack('meta[property="og:description"]', prevOgDesc);
        setBack('meta[name="twitter:description"]', prevTwDesc);
      }
    };
  }, [title, description]);
}
