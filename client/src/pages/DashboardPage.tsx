import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { format, formatDistanceStrict, isToday } from 'date-fns';
import { Info, Plus, RefreshCw, UserPlus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { keys, useActivity, useAnalytics, useMyTasks, useOrgOpenTasks } from '../api/hooks';
import { useAuth } from '../lib/auth';
import { useOrg } from '../lib/org';
import { useSocketEvent } from '../lib/socket';
import { KpiStrip, MyKpiStrip } from '../components/dashboard/KpiStrip';
import { AttentionQueue } from '../components/dashboard/AttentionQueue';
import { TrendCard } from '../components/dashboard/TrendCard';
import { ProjectProgress, StatusBreakdown, TeamWorkload } from '../components/dashboard/InsightPanels';
import { RecentActivity } from '../components/dashboard/RecentActivity';
import { Segmented, isDueSoon } from '../components/dashboard/shared';

type Period = 7 | 30 | 90;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** Re-renders every 30 s so "Updated 2 min ago" and due-date notes stay current. */
function useNow(interval = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

export function DashboardPage() {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const now = useNow();
  const [days, setDays] = useState<Period>(30);
  const canAnalytics = can('analytics:read');
  // Admins see the whole org; Members get "My work": their own tasks and the projects they can open.
  const isAdmin = org.role === 'OWNER';

  const analyticsQ = useAnalytics(org.id, undefined, days, canAnalytics);
  const orgTasksQ = useOrgOpenTasks(org.id);
  const myTasksQ = useMyTasks(org.id);
  const tasksQ = isAdmin ? orgTasksQ : myTasksQ;
  const activityQ = useActivity(org.id, {}, 3);

  const refreshDashboard = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.analytics(org.id) }),
      qc.invalidateQueries({ queryKey: keys.myTasks(org.id) }), // includes the org-wide open-task list
      qc.invalidateQueries({ queryKey: keys.activity(org.id) }),
    ]);
  // Any change anywhere in the org refreshes the dashboard in real time.
  useSocketEvent('activity:new', () => void refreshDashboard());

  const fetching = analyticsQ.isFetching || tasksQ.isFetching || activityQ.isFetching;
  const updatedAt = Math.max(canAnalytics ? analyticsQ.dataUpdatedAt : 0, tasksQ.dataUpdatedAt, activityQ.dataUpdatedAt);
  const updatedText = fetching
    ? 'Refreshing…'
    : !updatedAt
      ? 'Loading…'
      : now - updatedAt < 60_000
        ? 'Updated just now'
        : `Updated ${formatDistanceStrict(updatedAt, now)} ago`;

  const analytics = analyticsQ.data;
  const tasks = tasksQ.data;
  const dueToday = (tasks ?? []).filter((t) => isDueSoon(t, now) && isToday(new Date(t.dueDate!))).length;
  const analyticsLoading = canAnalytics && analyticsQ.isLoading;
  const recent = activityQ.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-[22px] p-4 sm:p-7">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-indigo-700">{format(now, 'EEEE, MMMM d')}</p>
          <h1 className="mt-1 text-[28px] leading-tight font-bold tracking-tight">
            {greeting()}, {user?.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{isAdmin ? `Here's what's happening in ${org.name}.` : `Here's your work in ${org.name}.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="flex h-[38px] items-center gap-2 rounded-[10px] border border-slate-200 bg-white pr-1 pl-3 text-[13px] text-slate-600">
            <span className="size-2 rounded-full bg-green-600" aria-hidden />
            <span aria-live="polite" title={updatedAt ? format(updatedAt, 'PPpp') : undefined}>{updatedText}</span>
            <button
              onClick={() => void refreshDashboard()}
              disabled={fetching}
              aria-label="Refresh dashboard"
              title="Refresh"
              className="flex size-[30px] items-center justify-center rounded-lg bg-slate-100 text-slate-700 transition hover:bg-slate-200 disabled:opacity-70"
            >
              <RefreshCw className={`size-[15px] ${fetching ? 'animate-spin' : ''}`} />
            </button>
          </span>
          {canAnalytics && (
            <Segmented<Period>
              label="Time period"
              value={days}
              onChange={setDays}
              options={[
                { value: 7, label: '7 days' },
                { value: 30, label: '30 days' },
                { value: 90, label: '90 days' },
              ]}
            />
          )}
          {can('member:invite') && (
            <Link to={`/o/${org.slug}/members`} className="flex h-[38px] items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
              <UserPlus className="size-4" /> Invite people
            </Link>
          )}
          {can('project:create') && (
            <Link to={`/o/${org.slug}/projects?new=1`} className="flex h-[38px] items-center gap-1.5 rounded-[10px] bg-indigo-600 px-3.5 text-[13px] font-semibold text-white hover:bg-indigo-700">
              <Plus className="size-4" /> Create project
            </Link>
          )}
        </div>
      </section>

      {!isAdmin ? (
        <MyKpiStrip me={analytics?.me} days={days} dueToday={dueToday} />
      ) : canAnalytics ? (
        <KpiStrip totals={analytics?.totals} days={days} dueToday={dueToday} />
      ) : (
        <p className="flex items-center gap-2 rounded-[14px] border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          <Info className="size-4 shrink-0 text-slate-500" /> Your role doesn't include analytics, so totals and charts are hidden.
        </p>
      )}

      <AttentionQueue tasks={tasks} loading={tasksQ.isLoading} userId={user?.id} slug={org.slug} now={now} mineOnly={!isAdmin} />

      {isAdmin ? (
        <>
          <div className="grid gap-[18px] lg:grid-cols-3">
            {canAnalytics && <TrendCard trend={analytics?.trend} days={days} loading={analyticsLoading} />}
            <StatusBreakdown tasks={tasks} loading={tasksQ.isLoading} />
          </div>

          <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
            {canAnalytics && <TeamWorkload rows={analytics?.byAssignee} loading={analyticsLoading} slug={org.slug} />}
            {canAnalytics && <ProjectProgress rows={analytics?.byProject} tasks={tasks} loading={analyticsLoading} slug={org.slug} now={now} />}
            <RecentActivity items={recent} loading={activityQ.isLoading} slug={org.slug} />
          </div>
        </>
      ) : (
        <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          <StatusBreakdown title="My open work by status" tasks={tasks} loading={tasksQ.isLoading} />
          <ProjectProgress title="My projects" limit={6} rows={analytics?.byProject} tasks={orgTasksQ.data} loading={analyticsLoading} slug={org.slug} now={now} />
          <RecentActivity items={recent} loading={activityQ.isLoading} slug={org.slug} />
        </div>
      )}
    </div>
  );
}
