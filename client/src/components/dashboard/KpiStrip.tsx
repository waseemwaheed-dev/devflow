import type { Analytics } from '../../api/types';

function cycleTime(hours: number | null) {
  if (hours == null) return '—';
  return hours < 48 ? `${Math.round(hours)} h` : `${(hours / 24).toFixed(1)} days`;
}

/** "My work" numbers for Members: only tasks assigned to them. */
export function MyKpiStrip({ me, days, dueToday }: { me: Analytics['me'] | undefined; days: number; dueToday: number }) {
  const tiles = [
    { label: 'My open tasks', value: me?.open, hint: 'Assigned to you', dot: 'bg-indigo-500', href: '#attention' },
    { label: 'Overdue', value: me?.overdue, hint: me?.overdue ? 'Needs attention now' : 'Nothing overdue', dot: 'bg-red-600', href: '#attention', danger: !!me?.overdue },
    { label: 'Due this week', value: me?.dueThisWeek, hint: dueToday ? `${dueToday} due today` : 'None due today', dot: 'bg-amber-500', href: '#attention' },
    { label: 'Completed', value: me?.completedInPeriod, hint: `by you in the last ${days} days`, dot: 'bg-green-600', href: '#attention' },
  ];
  return (
    <section aria-label="My numbers" className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
      {tiles.map((s) => (
        <a key={s.label} href={s.href} className={`block rounded-[14px] border bg-white px-[18px] py-4 transition hover:shadow-sm ${s.danger ? 'border-red-200' : 'border-slate-200 hover:border-slate-300'}`}>
          <span className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
            <span className={`size-2 rounded-full ${s.dot}`} aria-hidden /> {s.label}
          </span>
          <span className={`mt-2 block text-[28px] leading-none font-bold tracking-tight tabular-nums ${s.danger ? 'text-red-700' : 'text-slate-900'}`}>{s.value ?? '—'}</span>
          <span className="mt-2 block text-xs text-slate-500">{s.hint}</span>
        </a>
      ))}
    </section>
  );
}

/** The dashboard's only row of headline numbers. Each tile jumps to the section that explains it. */
export function KpiStrip({ totals, days, dueToday }: { totals: Analytics['totals'] | undefined; days: number; dueToday: number }) {
  const t = totals;
  const tiles = [
    { label: 'Open tasks', value: t?.open, hint: t ? `${t.unassigned} not assigned to anyone` : '', dot: 'bg-indigo-500', href: '#attention' },
    { label: 'Completed', value: t?.completedInPeriod, hint: `in the last ${days} days`, dot: 'bg-green-600', href: '#trend' },
    { label: 'Overdue', value: t?.overdue, hint: t?.overdue ? 'Needs attention now' : 'Nothing overdue', dot: 'bg-red-600', href: '#attention', danger: !!t?.overdue },
    { label: 'Due in 7 days', value: t?.dueThisWeek, hint: dueToday ? `${dueToday} due today` : 'None due today', dot: 'bg-amber-500', href: '#attention' },
    { label: 'Avg. cycle time', value: t ? cycleTime(t.avgCycleTimeHours) : undefined, hint: 'from created to done', dot: 'bg-sky-500', href: '#trend' },
  ];
  return (
    <section aria-label="Key numbers" className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
      {tiles.map((s) => (
        <a key={s.label} href={s.href} className={`block rounded-[14px] border bg-white px-[18px] py-4 transition hover:shadow-sm ${s.danger ? 'border-red-200' : 'border-slate-200 hover:border-slate-300'}`}>
          <span className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
            <span className={`size-2 rounded-full ${s.dot}`} aria-hidden /> {s.label}
          </span>
          <span className={`mt-2 block text-[28px] leading-none font-bold tracking-tight tabular-nums ${s.danger ? 'text-red-700' : 'text-slate-900'}`}>{s.value ?? '—'}</span>
          <span className="mt-2 block text-xs text-slate-500">{s.hint}</span>
        </a>
      ))}
    </section>
  );
}
