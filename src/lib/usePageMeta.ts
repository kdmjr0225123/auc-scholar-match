import { useEffect } from 'react';

// Client-side title/meta for the SPA landing variants. Helps browser tabs,
// bookmarks, and JS-rendering crawlers; link unfurls still read the static
// index.html card (per-school static shells are a separate follow-up).
// Restores previous values on unmount so other routes never inherit a
// school title.
export function usePageMeta(title: string, description: string, canonicalPath: string) {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = title;
    const set = (sel: string, attr: string, val: string) => {
      const el = document.querySelector(sel);
      const prev = el?.getAttribute(attr) ?? null;
      el?.setAttribute(attr, val);
      return () => { if (el && prev !== null) el.setAttribute(attr, prev); };
    };
    const undo = [
      set('meta[name="description"]', 'content', description),
      set('meta[property="og:title"]', 'content', title),
      set('meta[property="og:description"]', 'content', description),
      set('meta[property="og:url"]', 'content', `https://elevaid.pro${canonicalPath}`),
      set('meta[name="twitter:title"]', 'content', title),
      set('meta[name="twitter:description"]', 'content', description),
    ];
    let canon = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const created = !canon;
    if (!canon) {
      canon = document.createElement('link');
      canon.rel = 'canonical';
      document.head.appendChild(canon);
    }
    const canonical = canon;
    const prevHref = canonical.href;
    canonical.href = `https://elevaid.pro${canonicalPath}`;
    return () => {
      document.title = prevTitle;
      undo.forEach((f) => f());
      if (created) canonical.remove();
      else canonical.href = prevHref;
    };
  }, [title, description, canonicalPath]);
}
