'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** The tab row; on narrow screens it scrolls sideways, so bring the current tab into view. */
export function TabBar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // Scroll only the tab row: scrollIntoView would also pan the page on phones.
    const nav = ref.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  }, [children]);
  return (
    <nav ref={ref} aria-label="Household sections" className="relative -mx-2 -mb-px flex gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {children}
    </nav>
  );
}
