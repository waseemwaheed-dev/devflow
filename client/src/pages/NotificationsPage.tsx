import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, AtSign, Bell, MessageSquare, Shield, UserPlus } from 'lucide-react';
import { api } from '../api/client';
import { keys, useNotifications } from '../api/hooks';
import type { Notification } from '../api/types';
import { toast } from '../lib/toast';
import { FieldError, PageLoader, Spinner, timeAgo } from '../components/ui';
import { OrgInitial, useInviteActions, useMyInvitations } from './OnboardingPages';

/** Icon for each notification type; anything else gets a bell. */
function iconFor(type: string) {
  if (type === 'task.assigned') return UserPlus;
  if (type === 'task.commented') return MessageSquare;
  if (type === 'org.invited') return AtSign;
  if (type === 'member.role_changed' || type === 'member.access_changed') return Shield;
  if (type.startsWith('task.due') || type.includes('overdue') || type.includes('deadline')) return AlertTriangle;
  return Bell;
}

type Tab = 'invitations' | 'all';

/** Team invitations and updates on your tasks. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: invites = [], isLoading: invitesLoading } = useMyInvitations();
  const { data, isLoading } = useNotifications();
  const { run, pending, error } = useInviteActions();
  const [tab, setTab] = useState<Tab>('invitations');
  const notifications = data?.notifications ?? [];
  const unread = data?.unreadCount ?? 0;
  const refresh = () => qc.invalidateQueries({ queryKey: keys.notifications });

  function open(n: Notification) {
    if (!n.readAt) api(`/notifications/${n.id}/read`, { method: 'POST' }).then(refresh);
    if (n.link) navigate(n.link);
  }

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'invitations', label: 'Invitations', count: invites.length },
    { id: 'all', label: 'All notifications', count: unread },
  ];

  return (
    <div className="flex w-full max-w-[820px] flex-col gap-[18px] p-4 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="mt-1 text-sm text-slate-500">Invitations to join teams, and updates on your tasks.</p>
        </div>
        {tab === 'all' && unread > 0 && (
          <button
            className="h-[38px] rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
            onClick={() => api('/notifications/read-all', { method: 'POST' }).then(refresh).catch(() => toast.error('Could not mark notifications as read'))}
          >
            Mark all as read
          </button>
        )}
      </div>

      <div role="tablist" aria-label="Notification type" className="inline-flex self-start rounded-[10px] bg-slate-100 p-1 text-[13px]">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={clsx('flex items-center gap-2 rounded-[7px] px-3.5 py-[7px] font-semibold transition', tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}
          >
            {t.label}
            {t.count > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-indigo-600 px-[5px] text-[11px] text-white">{t.count}</span>}
          </button>
        ))}
      </div>

      <section role="tabpanel" className="overflow-hidden rounded-[14px] border border-slate-200 bg-white">
        {tab === 'invitations' ? (
          invitesLoading ? (
            <PageLoader />
          ) : (
            <>
              {invites.map((inv) => (
                <div key={inv.token} className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
                  <OrgInitial name={inv.org.name} className="size-[42px] rounded-[10px]" />
                  <span className="min-w-[200px] flex-1">
                    <span className="block text-sm font-semibold">{inv.org.name}</span>
                    <span className="block text-xs text-slate-500">{inv.invitedBy.name} invited you · {timeAgo(inv.createdAt)}</span>
                  </span>
                  <button
                    onClick={() => run(inv.token, 'accept')}
                    disabled={!!pending}
                    className="flex h-[38px] items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {pending === `${inv.token}:accept` && <Spinner className="size-3.5 text-white" />} Accept
                  </button>
                  <button
                    onClick={() => run(inv.token, 'decline')}
                    disabled={!!pending}
                    className="flex h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    {pending === `${inv.token}:decline` && <Spinner className="size-3.5" />} Decline
                  </button>
                </div>
              ))}
              {error && <div className="px-5 pt-3"><FieldError message={error} /></div>}
              <p className="px-5 py-3.5 text-[13px] text-slate-500">
                {invites.length ? 'When someone invites you to their organization, it shows up here.' : 'No pending invitations. When someone invites you to their organization, it shows up here.'}
              </p>
            </>
          )
        ) : isLoading ? (
          <PageLoader />
        ) : notifications.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">You're all caught up.</p>
        ) : (
          <ul>
            {notifications.map((n) => {
              const Icon = iconFor(n.type);
              const isUnread = !n.readAt;
              return (
                <li key={n.id} className="border-b border-slate-100 last:border-0">
                  <button onClick={() => open(n)} className={clsx('flex w-full items-start gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50', isUnread && 'bg-indigo-50/60')}>
                    <span className={clsx('flex size-9 shrink-0 items-center justify-center rounded-full', isUnread ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600')}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{n.title}</span>
                      {n.body && <span className="mt-0.5 line-clamp-2 block text-[13px] text-slate-600">{n.body}</span>}
                      <span className="mt-1 block text-xs text-slate-500">{timeAgo(n.createdAt)}</span>
                    </span>
                    {isUnread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-indigo-600" aria-label="Unread" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
