import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { differenceInCalendarDays, format } from 'date-fns';
import type { Task } from '../../api/types';
import { Spinner } from '../ui';

export const DAY = 86_400_000;

// Trend chart colours: same hue, different lightness, so the series differ without colour vision.
export const SERIES_CREATED = '#A5B4FC';
export const SERIES_COMPLETED = '#3730A3';
export interface TrendBucket {
  label: string;
  /** Long label for the tooltip, e.g. "Dec 2 – Dec 8". */
  title: string;
  created: number;
  completed: number;
}

/** Same rules as the server's analytics totals, so tiles and the queue always agree. */
export const isOverdue = (t: Task, now: number) => !!t.dueDate && new Date(t.dueDate).getTime() < now;
export const isDueSoon = (t: Task, now: number) => {
  if (!t.dueDate) return false;
  const d = new Date(t.dueDate).getTime();
  return d >= now && d <= now + 7 * DAY;
};

/** "Dec 7" plus a short note: "3 days late", "Today", "in 2 days". */
export function dueInfo(date: string | null, now: number) {
  if (!date) return { label: 'No date', note: '', tone: 'muted' as const };
  const d = new Date(date);
  const diff = differenceInCalendarDays(d, now);
  const label = format(d, 'MMM d');
  if (diff < 0) return { label, note: `${-diff} ${diff === -1 ? 'day' : 'days'} late`, tone: 'late' as const };
  if (d.getTime() < now) return { label, note: 'Due today', tone: 'late' as const };
  if (diff === 0) return { label: 'Today', note: format(d, 'EEE, MMM d'), tone: 'today' as const };
  if (diff === 1) return { label: 'Tomorrow', note: format(d, 'EEE, MMM d'), tone: 'normal' as const };
  return { label, note: `in ${diff} days`, tone: 'normal' as const };
}

const STATUS_COLORS: Record<string, string> = {
  backlog: '#94A3B8',
  'to do': '#0EA5E9',
  todo: '#0EA5E9',
  'in progress': '#F59E0B',
  'in review': '#8B5CF6',
  review: '#8B5CF6',
  done: '#10B981',
};
const FALLBACK = ['#94A3B8', '#0EA5E9', '#F59E0B', '#8B5CF6', '#EC4899'];
export const statusColor = (name: string, i = 0) => STATUS_COLORS[name.trim().toLowerCase()] ?? FALLBACK[i % FALLBACK.length];
export const STATUS_ORDER = ['backlog', 'to do', 'todo', 'in progress', 'in review', 'review'];

export function Card({ title, subtitle, action, children, className, flush, id }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean; id?: string }) {
  return (
    <section id={id} className={`flex min-w-0 flex-col rounded-[14px] border border-slate-200 bg-white ${className ?? ''}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className={`flex-1 ${flush ? '' : 'px-5 pb-5'}`}>{children}</div>
    </section>
  );
}

export function CardLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="shrink-0 text-[13px] font-semibold text-indigo-700 hover:underline">
      {children}
    </Link>
  );
}

export function Loading() {
  return (
    <div className="flex justify-center py-10">
      <Spinner />
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange(v: T): void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-[10px] bg-slate-100 p-[3px]">
      {options.map((o) => (
        <button
          key={String(o.value)}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition ${o.value === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
