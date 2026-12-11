import { useState } from 'react';
import { Link } from 'react-router';
import { CheckCircle2 } from 'lucide-react';
import type { Task } from '../../api/types';
import { Avatar, PriorityBadge } from '../ui';
import { Card, CardLink, Loading, Segmented, dueInfo, isDueSoon, isOverdue, statusColor } from './shared';

type Queue = 'overdue' | 'soon' | 'unassigned' | 'open';
const LIMIT = 8;

/**
 * Overdue / upcoming / unassigned tasks with key, title, owner, status, priority and due date.
 * With `mineOnly` (Member dashboard) `tasks` are the user's own: queues are Overdue, Due in 7 days and All open.
 */
export function AttentionQueue({ tasks, loading, userId, slug, now, mineOnly = false }: { tasks: Task[] | undefined; loading: boolean; userId?: string; slug: string; now: number; mineOnly?: boolean }) {
  const [queue, setQueue] = useState<Queue>('overdue');
  const [onlyMine, setMine] = useState(false);
  const mine = onlyMine && !mineOnly;

  const all = tasks ?? [];
  const lists: Record<Queue, Task[]> = {
    overdue: all.filter((t) => isOverdue(t, now)),
    soon: all.filter((t) => isDueSoon(t, now)),
    unassigned: all.filter((t) => !t.assigneeId),
    open: all,
  };
  const chosen = lists[queue].filter((t) => !mine || t.assigneeId === userId);
  const rows = chosen.slice(0, LIMIT);
  const label: Partial<Record<Queue, string>> = mineOnly
    ? { overdue: 'Overdue', soon: 'Due in 7 days', open: 'All open' }
    : { overdue: 'Overdue', soon: 'Due in 7 days', unassigned: 'Unassigned' };

  return (
    <Card
      id="attention"
      flush
      title="Needs attention"
      subtitle={mineOnly ? 'Your overdue and upcoming tasks' : 'Overdue and upcoming tasks across every project'}
      action={
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<Queue>
            label="Task queue"
            value={queue}
            onChange={setQueue}
            options={(Object.keys(label) as Queue[]).map((q) => ({
              value: q,
              label: (
                <>
                  {label[q]}
                  <span className={`rounded-full px-1.5 text-[11px] ${q === 'overdue' && lists.overdue.length ? 'bg-red-100 text-red-700' : 'bg-slate-200 text-slate-700'}`}>{lists[q].length}</span>
                </>
              ),
            }))}
          />
          {!mineOnly && (
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setMine(e.target.checked)} className="size-4 accent-indigo-600" />
              Only my tasks
            </label>
          )}
        </div>
      }
    >
      {loading ? (
        <Loading />
      ) : rows.length ? (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <th scope="col" className="w-[10%] py-2.5 pr-3 pl-5 font-semibold">Key</th>
                <th scope="col" className="w-[33%] px-3 py-2.5 font-semibold">Task</th>
                <th scope="col" className="w-[18%] px-3 py-2.5 font-semibold">Assignee</th>
                <th scope="col" className="w-[14%] px-3 py-2.5 font-semibold">Status</th>
                <th scope="col" className="w-[11%] px-3 py-2.5 font-semibold">Priority</th>
                <th scope="col" className="w-[14%] py-2.5 pr-5 pl-3 text-right font-semibold">Due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const due = dueInfo(t.dueDate, now);
                const link = `/o/${slug}/projects/${t.projectId}?task=${t.id}`;
                return (
                  <tr key={t.id} className="border-t border-slate-100 transition hover:bg-slate-50">
                    <td className="py-3 pr-3 pl-5 font-mono text-xs whitespace-nowrap text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-[2px]" style={{ background: t.project?.color ?? '#94A3B8' }} aria-hidden />
                        {t.project?.key}-{t.number}
                      </span>
                    </td>
                    <th scope="row" className="px-3 py-3 text-left font-medium">
                      <Link to={link} className="line-clamp-1 text-slate-900 hover:text-indigo-700 hover:underline" title={t.title}>{t.title}</Link>
                      <span className="block text-xs font-normal text-slate-500">{t.project?.name}</span>
                    </th>
                    <td className="px-3 py-3">
                      {t.assignee ? (
                        <span className="flex items-center gap-2">
                          <Avatar user={t.assignee} size="sm" />
                          <span className="truncate">{t.assignee.name}</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-2 text-slate-500">
                          <span className="size-6 rounded-full border-[1.5px] border-dashed border-slate-400" aria-hidden /> Unassigned
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {t.column && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-slate-700">
                          <span className="size-[7px] rounded-full" style={{ background: statusColor(t.column.name) }} aria-hidden />
                          {t.column.name}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3"><PriorityBadge priority={t.priority} /></td>
                    <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap">
                      <span className={`block font-semibold ${due.tone === 'late' ? 'text-red-700' : due.tone === 'today' ? 'text-amber-700' : due.tone === 'muted' ? 'text-slate-500' : 'text-slate-900'}`}>{due.label}</span>
                      {due.note && <span className="block text-xs text-slate-500">{due.note}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="flex flex-col items-center gap-2 border-t border-slate-100 px-5 py-10 text-center text-sm text-slate-600">
          <CheckCircle2 className="size-6 text-green-600" aria-hidden />
          {mine || mineOnly ? `Nothing ${label[queue]?.toLowerCase()} assigned to you.` : 'Nothing here. You’re all caught up.'}
        </p>
      )}
      <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-[13px] text-slate-500">
        <span>{loading ? '' : `Showing ${rows.length} of ${chosen.length}${mine || mineOnly ? ' assigned to you' : ''}`}</span>
        <CardLink to={`/o/${slug}/projects`}>Open projects →</CardLink>
      </div>
    </Card>
  );
}
