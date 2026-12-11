import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import clsx from 'clsx';
import { api } from '../api/client';
import { keys, useNotifications } from '../api/hooks';
import type { Notification } from '../api/types';
import { useSocketEvent } from '../lib/socket';
import { toast } from '../lib/toast';
import { timeAgo } from './ui';

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data } = useNotifications();

  useSocketEvent<Notification>('notification:new', (n) => {
    qc.invalidateQueries({ queryKey: keys.notifications });
    toast.info(n.title, n.body ?? undefined);
  });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const refresh = () => qc.invalidateQueries({ queryKey: keys.notifications });

  async function openNotification(n: Notification) {
    if (!n.readAt) api(`/notifications/${n.id}/read`, { method: 'POST' }).then(refresh);
    setOpen(false);
    if (n.link) navigate(n.link);
  }

  const unread = data?.unreadCount ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="btn-ghost relative p-2" aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}>
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] leading-4 font-semibold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 w-96 max-w-[calc(100vw-2rem)] overflow-hidden shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="font-semibold">Notifications</p>
            {unread > 0 && (
              <button className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline" onClick={() => api('/notifications/read-all', { method: 'POST' }).then(refresh)}>
                <CheckCheck className="size-3.5" /> Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {data?.notifications.length ? (
              data.notifications.map((n) => (
                <li key={n.id}>
                  <button onClick={() => openNotification(n)} className={clsx('flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50', !n.readAt && 'bg-brand-50/40')}>
                    <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-500')} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{n.title}</span>
                      {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-slate-500">{n.body}</span>}
                      <span className="mt-1 block text-xs text-slate-400">{timeAgo(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))
            ) : (
              <li className="px-4 py-10 text-center text-sm text-slate-500">You're all caught up.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
