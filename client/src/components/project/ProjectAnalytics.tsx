import { useState } from 'react';
import { Link } from 'react-router';
import { CheckCircle2 } from 'lucide-react';
import { useAnalytics } from '../../api/hooks';
import type { Analytics, Board, Priority } from '../../api/types';
import { useOrg } from '../../lib/org';
import { Avatar, PRIORITY_META, PriorityBadge, plural } from '../ui';
import { TrendCard } from '../dashboard/TrendCard';
import { TeamWorkload } from '../dashboard/InsightPanels';
import { Card, Loading, Segmented, dueInfo, isDueSoon, isOverdue, statusColor } from '../dashboard/shared';

type Period = 7 | 30 | 90;

const PRIORITY_BAR: Record<Priority, string> = { URGENT: 'bg-red-500', HIGH: 'bg-orange-500', MEDIUM: 'bg-sky-500', LOW: 'bg-slate-400' };

function health(t: Analytics['totals']) {
  if (!t.open) return { label: 'No open work', cls: 'bg-slate-100 text-slate-700', dot: 'bg-slate-400' };
  const ratio = t.overdue / t.open;
  if (ratio === 0) return { label: 'On track', cls: 'bg-green-50 text-green-700', dot: 'bg-green-600' };
  if (ratio <= 0.2) return { label: 'At risk', cls: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500' };
  return { label: 'Off track', cls: 'bg-red-50 text-red-700', dot: 'bg-red-600' };
}

function cycleTime(hours: number | null) {
  if (hours == null) return '—';
  return hours < 48 ? `${Math.round(hours)} h` : `${(hours / 24).toFixed(1)} days`;
}

/** Tasks per board column, with WIP limits from the board. */
function BoardFlow({ rows, board }: { rows: Analytics['byStatus']; board: Board }) {
  const cols = [...board.columns].sort((a, b) => a.position - b.position);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Card title="Board flow" subtitle="Tasks in each column right now">
      <ul className="flex flex-col gap-3">
        {rows.map((r, i) => {
          const col = cols.find((c) => c.name === r.name);
          const over = col?.wipLimit != null && r.count > col.wipLimit;
          const color = col?.isDone ? '#10B981' : statusColor(r.name, i);
          return (
            <li key={r.name}>
              <span className="flex items-center gap-2 text-[13px]">
                <span className="size-2.5 rounded-[3px]" style={{ background: color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                {col?.wipLimit != null && (
                  <span className={`rounded-full px-1.5 text-[11px] font-semibold ${over ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'}`} title="Work-in-progress limit">
                    limit {col.wipLimit}
                  </span>
                )}
                <b className="w-6 text-right font-semibold tabular-nums">{r.count}</b>
              </span>
              <span className="mt-1.5 block h-2 rounded-full bg-slate-100">
                <span className="block h-2 rounded-full" style={{ width: `${(r.count / max) * 100}%`, minWidth: r.count ? 6 : 0, background: over ? '#DC2626' : color }} />
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function PriorityMix({ rows }: { rows: Analytics['byPriority'] }) {
  const totalOpen = rows.reduce((n, r) => n + r.open, 0);
  return (
    <Card title="Open work by priority" subtitle={`${totalOpen} open ${totalOpen === 1 ? 'task' : 'tasks'}`}>
      {totalOpen ? (
        <>
          <div className="flex h-3 gap-[3px] overflow-hidden rounded-md" role="img" aria-label={rows.map((r) => `${PRIORITY_META[r.priority].label} ${r.open}`).join(', ')}>
            {rows.filter((r) => r.open).map((r) => (
              <span key={r.priority} className={PRIORITY_BAR[r.priority]} style={{ flex: r.open }} />
            ))}
          </div>
          <ul className="mt-4 flex flex-col gap-2.5">
            {rows.map((r) => (
              <li key={r.priority} className="flex items-center gap-2.5 text-sm">
                <span className="w-[86px]"><PriorityBadge priority={r.priority} /></span>
                <span className="flex-1 text-xs text-slate-500">{r.completed} done</span>
                <b className="font-semibold tabular-nums">{r.open}</b>
                <span className="w-10 text-right text-xs text-slate-500 tabular-nums">{Math.round((r.open / totalOpen) * 100)}%</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">No open tasks.</p>
      )}
    </Card>
  );
}

/** Overdue first, then due within a week: straight from the board, so it is always current. */
function NeedsAttention({ board, slug, now }: { board: Board; slug: string; now: number }) {
  const open = board.tasks.filter((t) => !t.completedAt);
  const overdue = open.filter((t) => isOverdue(t, now));
  const soon = open.filter((t) => isDueSoon(t, now));
  const rows = [...overdue, ...soon].sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)).slice(0, 6);
  const colName = new Map(board.columns.map((c) => [c.id, c.name]));
  return (
    <Card title="Needs attention" subtitle={`${overdue.length} overdue · ${soon.length} due in 7 days`} flush>
      {rows.length ? (
        <ul className="border-t border-slate-100">
          {rows.map((t) => {
            const due = dueInfo(t.dueDate, now);
            return (
              <li key={t.id} className="border-b border-slate-100 last:border-0">
                <Link to={`/o/${slug}/projects/${board.id}?tab=analytics&task=${t.id}`} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-slate-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-slate-900">{t.title}</span>
                    <span className="block truncate text-xs text-slate-500">
                      <span className="font-mono">{board.key}-{t.number}</span> · {colName.get(t.columnId)} · {t.assignee?.name ?? 'Unassigned'}
                    </span>
                  </span>
                  {t.assignee && <Avatar user={t.assignee} size="sm" />}
                  <span className="w-[76px] text-right">
                    <span className={`block text-xs font-semibold ${due.tone === 'late' ? 'text-red-700' : due.tone === 'today' ? 'text-amber-700' : 'text-slate-900'}`}>{due.label}</span>
                    <span className="block text-[11px] text-slate-500">{due.note}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex flex-col items-center gap-2 border-t border-slate-100 px-5 py-10 text-center text-sm text-slate-600">
          <CheckCircle2 className="size-6 text-green-600" aria-hidden /> Nothing overdue or due this week.
        </p>
      )}
    </Card>
  );
}

/** Project → Analytics tab: one health summary, one trend chart and the breakdowns that explain it. */
export function ProjectAnalytics({ board }: { board: Board }) {
  const { org } = useOrg();
  const [days, setDays] = useState<Period>(30);
  const { data, isLoading } = useAnalytics(org.id, board.id, days);
  const [now] = useState(() => Date.now());
  const t = data?.totals;
  const h = t ? health(t) : null;

  const tiles = t
    ? [
        { label: 'Open', value: t.open, hint: `${t.unassigned} unassigned` },
        { label: 'Completed', value: t.completedInPeriod, hint: `in the last ${days} days` },
        { label: 'Overdue', value: t.overdue, hint: t.overdue ? 'needs attention' : 'nothing late', danger: t.overdue > 0 },
        { label: 'Due in 7 days', value: t.dueThisWeek, hint: 'still open' },
        { label: 'Avg. cycle time', value: cycleTime(t.avgCycleTimeHours), hint: 'from created to done' },
      ]
    : [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2.5 text-xl font-semibold">
            Project health
            {h && (
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${h.cls}`}>
                <span className={`size-2 rounded-full ${h.dot}`} aria-hidden /> {h.label}
              </span>
            )}
          </h2>
          <p className="mt-1 text-sm text-slate-500">How {board.name} is moving: progress, flow and who is carrying the work</p>
        </div>
        <Segmented<Period> label="Time period" value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />
      </div>

      {isLoading || !data || !t ? (
        <Loading />
      ) : (
        <>
          <section aria-label="Key numbers" className="grid gap-3.5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,3fr)]">
            <div className="rounded-[14px] border border-slate-200 bg-white px-5 py-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] font-medium text-slate-600">Progress</span>
                <span className="text-xs text-slate-500">{t.completed} of {plural(t.total, 'task')} done</span>
              </div>
              <p className="mt-2 text-[34px] leading-none font-bold tracking-tight tabular-nums">{t.completionRate}%</p>
              <div className="mt-3 h-2.5 rounded-full bg-slate-100" role="progressbar" aria-label="Project progress" aria-valuenow={t.completionRate} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-2.5 rounded-full" style={{ width: `${t.completionRate}%`, background: board.color }} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-5">
              {tiles.map((s) => (
                <div key={s.label} className={`rounded-[14px] border bg-white px-4 py-4 ${s.danger ? 'border-red-200' : 'border-slate-200'}`}>
                  <span className="block text-[13px] font-medium text-slate-600">{s.label}</span>
                  <span className={`mt-2 block text-2xl leading-none font-bold tracking-tight tabular-nums ${s.danger ? 'text-red-700' : ''}`}>{s.value}</span>
                  <span className="mt-2 block text-xs text-slate-500">{s.hint}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-[18px] lg:grid-cols-3">
            <TrendCard trend={data.trend} days={days} loading={false} />
            <BoardFlow rows={data.byStatus} board={board} />
          </div>

          <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
            <NeedsAttention board={board} slug={org.slug} now={now} />
            <TeamWorkload rows={data.byAssignee} loading={false} slug={org.slug} />
            <PriorityMix rows={data.byPriority} />
          </div>
        </>
      )}
    </div>
  );
}
