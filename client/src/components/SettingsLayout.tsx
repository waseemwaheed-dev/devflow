import { useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface SettingsNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  danger?: boolean;
}

/** One settings block: explanation on the left, controls on the right (stacked on small screens). */
export function SettingsSection({ id, title, description, children }: { id: string; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="grid scroll-mt-6 gap-4 border-b border-slate-200 pb-8 last:border-0 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)] md:gap-8">
      <div>
        <h2 id={`${id}-title`} className="text-[15px] font-semibold">{title}</h2>
        <div className="mt-1 text-[13px] leading-relaxed text-slate-500">{description}</div>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/**
 * Section menu plus content. The menu stays in view while scrolling (wide screens) and highlights
 * the section on screen: the last one whose top has passed the upper part of the scroll area,
 * or the last section once the page is scrolled to the bottom.
 */
export function SettingsLayout({ sections, label, children }: { sections: SettingsNavItem[]; label: string; children: ReactNode }) {
  const [active, setActive] = useState(sections[0]?.id);
  const ids = sections.map((s) => s.id).join('|');

  useEffect(() => {
    const list = ids.split('|');
    const scroller: HTMLElement | null = document.getElementById(list[0])?.closest('main') ?? null;
    const target: HTMLElement | Window = scroller ?? window;
    const onScroll = () => {
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const atBottom = scroller
        ? scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4
        : window.scrollY > 0 && window.innerHeight + window.scrollY >= document.body.scrollHeight - 4;
      if (atBottom) return setActive(list[list.length - 1]);
      let current = list[0];
      for (const id of list) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top - top <= 140) current = id;
      }
      setActive(current);
    };
    onScroll();
    target.addEventListener('scroll', onScroll, { passive: true });
    return () => target.removeEventListener('scroll', onScroll);
  }, [ids]);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label={label} className="flex gap-1 overflow-x-auto lg:sticky lg:top-7 lg:flex-col">
        {sections.map(({ id, label: text, icon: Icon, danger }) => (
          <a
            key={id}
            href={`#${id}`}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              setActive(id);
            }}
            aria-current={active === id ? 'true' : undefined}
            className={`flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition ${
              active === id ? 'bg-indigo-50 text-indigo-700' : danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className="size-4" aria-hidden /> {text}
          </a>
        ))}
      </nav>
      <div className="flex min-w-0 flex-col gap-8">{children}</div>
    </div>
  );
}
