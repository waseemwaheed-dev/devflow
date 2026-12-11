import { useEffect, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUp, Loader2, Minus, X } from 'lucide-react';
import { formatDistanceToNowStrict, isPast, isToday, format } from 'date-fns';
import type { Priority, Role } from '../api/types';

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('animate-spin text-slate-400', className ?? 'size-5')} aria-label="Loading" />;
}

export function PageLoader() {
  return (
    <div className="flex h-full min-h-60 items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}

const AVATAR_COLORS = ['bg-indigo-500', 'bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-violet-500', 'bg-teal-500'];

/** Our uploaded photos are served from /api/avatars on whatever host the app runs on; drop any saved host. */
/** Where to load a profile photo from: our own upload or an https: link. Anything else (javascript:,
 *  data:, http:) returns null so it is never put into the page; the initials are shown instead. */
export function avatarSrc(url: string): string | null {
  try {
    const u = new URL(url, window.location.origin);
    if (u.origin === window.location.origin && u.pathname.startsWith('/api/avatars/')) return u.pathname;
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function Avatar({ user, size = 'md' }: { user: { name: string; avatarUrl?: string | null } | null | undefined; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' }) {
  // Photos that fail to load (deleted file, dead link) fall back to initials instead of a broken image.
  const [failed, setFailed] = useState<string | null>(null);
  const dims = { xs: 'size-5 text-[10px]', sm: 'size-6 text-xs', md: 'size-8 text-sm', lg: 'size-10 text-base', xl: 'size-[88px] text-[28px]' }[size];
  // Ring + hairline + shadow (index.css): thinner on small avatars, stronger on the big profile photo.
  const ring = size === 'xl' ? 'avatar-ring-xl' : size === 'xs' || size === 'sm' ? 'avatar-ring-sm' : 'avatar-ring';
  if (!user) {
    return <span className={clsx(dims, 'inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400')} title="Unassigned">?</span>;
  }
  const src = user.avatarUrl ? avatarSrc(user.avatarUrl) : null;
  if (user.avatarUrl && src && failed !== user.avatarUrl) {
    const url = user.avatarUrl;
    return <img src={src} alt={user.name} title={user.name} onError={() => setFailed(url)} className={clsx(dims, ring, 'shrink-0 rounded-full bg-white object-cover')} referrerPolicy="no-referrer" />;
  }
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const color = AVATAR_COLORS[[...user.name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span title={user.name} className={clsx(dims, color, ring, 'inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white')}>
      {initials}
    </span>
  );
}

export const PRIORITY_META: Record<Priority, { label: string; className: string; Icon: typeof ArrowUp }> = {
  URGENT: { label: 'Urgent', className: 'bg-red-50 text-red-700 ring-red-600/20', Icon: ChevronsUp },
  HIGH: { label: 'High', className: 'bg-orange-50 text-orange-700 ring-orange-600/20', Icon: ArrowUp },
  MEDIUM: { label: 'Medium', className: 'bg-sky-50 text-sky-700 ring-sky-600/20', Icon: Minus },
  LOW: { label: 'Low', className: 'bg-slate-50 text-slate-600 ring-slate-500/20', Icon: ArrowDown },
};

export function PriorityBadge({ priority, compact }: { priority: Priority; compact?: boolean }) {
  const { label, className, Icon } = PRIORITY_META[priority];
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', className)} title={`${label} priority`}>
      <Icon className="size-3" aria-hidden />
      {!compact && label}
    </span>
  );
}

export function DueDate({ date, done }: { date: string | null; done?: boolean }) {
  if (!date) return null;
  const d = new Date(date);
  const overdue = !done && isPast(d) && !isToday(d);
  return (
    <span
      className={clsx('inline-flex items-center gap-1 text-xs', overdue ? 'font-medium text-red-600' : isToday(d) && !done ? 'font-medium text-amber-600' : 'text-slate-500')}
      title={format(d, 'PPP')}
    >
      {overdue && <AlertTriangle className="size-3" aria-hidden />}
      {overdue ? `Overdue · ${format(d, 'MMM d')}` : isToday(d) ? 'Due today' : format(d, 'MMM d')}
    </span>
  );
}

export const ROLE_LABEL: Record<Role, string> = { OWNER: 'Admin', MEMBER: 'Member' };

/** Role name for any stored value, including ADMIN/VIEWER in old activity entries. */
export const roleName = (role: unknown) => (typeof role === 'string' ? (ROLE_LABEL[role as Role] ?? role.charAt(0) + role.slice(1).toLowerCase()) : '');

export function RoleBadge({ role }: { role: Role }) {
  const cls = { OWNER: 'bg-violet-50 text-violet-700', MEMBER: 'bg-slate-100 text-slate-700' }[role];
  return <span className={clsx('rounded-md px-2 py-0.5 text-xs font-medium', cls)}>{ROLE_LABEL[role]}</span>;
}

export const timeAgo = (date: string) => formatDistanceToNowStrict(new Date(date), { addSuffix: true });

/** "1 task", "3 tasks", "0 tasks". Pass `many` for irregular plurals ("person" → "people"). */
export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose(): void; title?: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-[2px] sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal className={clsx('card w-full shadow-xl', wide ? 'max-w-5xl' : 'max-w-lg')}>
        {title && (
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="text-base font-semibold">{title}</h2>
            <button onClick={onClose} className="btn-ghost -mr-2 p-1.5" aria-label="Close">
              <X className="size-4" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: typeof X; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <Icon className="size-8 text-slate-400" aria-hidden />
      <p className="mt-3 font-medium">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-slate-500">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>;
}
