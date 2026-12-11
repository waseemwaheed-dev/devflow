import { Link } from 'react-router';
import type { Analytics, Task } from '../../api/types';
import { Avatar, plural } from '../ui';
import { Card, CardLink, Loading, STATUS_ORDER, isOverdue, statusColor } from './shared';

/** Open tasks grouped by board column name, across every project. */
export function StatusBreakdown({ tasks, loading, title = 'Open work by status' }: { tasks: Task[] | undefined; loading: boolean; title?: string }) {
  const counts = new Map<string, number>();
  for (const t of tasks ?? []) {
    const name = t.column?.name ?? 'Unknown';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const rank = (n: string) => {
    const i = STATUS_ORDER.indexOf(n.trim().toLowerCase());
    return i < 0 ? 99 : i;
  };
  const rows = [...counts.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1]).map(([name, n], i) => ({ name, n, color: statusColor(name, i) }));
  const total = rows.reduce((s, r) => s + r.n, 0);

  return (
    <Card title={title} subtitle={tasks ? `${total} open ${total === 1 ? 'task' : 'tasks'}` : undefined}>
      {loading ? (
        <Loading />
      ) : total ? (
        <>
          <div className="flex h-3 gap-[3px] overflow-hidden rounded-md" role="img" aria-label={rows.map((r) => `${r.name} ${r.n}`).join(', ')}>
            {rows.map((r) => (
              <span key={r.name} style={{ flex: r.n, background: r.color }} />
            ))}
          </div>
          <ul className="mt-4 flex flex-col gap-2.5">
            {rows.map((r) => (
              <li key={r.name} className="flex items-center gap-2.5 text-sm">
                <span className="size-2.5 rounded-[3px]" style={{ background: r.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <b className="font-semibold tabular-nums">{r.n}</b>
                <span className="w-10 text-right text-xs text-slate-500 tabular-nums">{Math.round((r.n / total) * 100)}%</span>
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

/** Open and overdue tasks per person (from analytics.byAssignee). */
export function TeamWorkload({ rows, loading, slug }: { rows: Analytics['byAssignee'] | undefined; loading: boolean; slug: string }) {
  const people = [...(rows ?? [])].filter((r) => r.open > 0).sort((a, b) => b.open - a.open).slice(0, 3);
  const max = Math.max(1, ...people.map((p) => p.open));
  return (
    <Card title="Team workload" action={<CardLink to={`/o/${slug}/members`}>Members</CardLink>}>
      {loading ? (
        <Loading />
      ) : people.length ? (
        <ul className="flex flex-col gap-3">
          {people.map((p) => (
            <li key={p.id ?? 'unassigned'}>
              <span className="flex items-center gap-2 text-[13px]">
                {p.id ? <Avatar user={p} size="sm" /> : <span className="size-6 rounded-full border-[1.5px] border-dashed border-slate-400" aria-hidden />}
                <span className={`min-w-0 flex-1 truncate font-medium ${p.id ? '' : 'text-slate-500'}`}>{p.name}</span>
                <span className="text-slate-600 tabular-nums">{p.open} open</span>
                <span className={`w-[74px] text-right text-xs font-semibold ${p.overdue ? 'text-red-700' : 'text-green-700'}`}>{p.overdue ? `${p.overdue} overdue` : 'on track'}</span>
              </span>
              <span className="mt-1.5 ml-8 block h-1.5 rounded-full bg-slate-100">
                <span className="block h-1.5 rounded-full bg-indigo-500" style={{ width: `${(p.open / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">No open work assigned.</p>
      )}
    </Card>
  );
}

/** Completion per project, plus how many of its open tasks are overdue. */
export function ProjectProgress({ rows, tasks, loading, slug, now, title = 'Project progress', limit = 3 }: { rows: Analytics['byProject'] | undefined; tasks: Task[] | undefined; loading: boolean; slug: string; now: number; title?: string; limit?: number }) {
  const overdueBy = new Map<string, number>();
  for (const t of tasks ?? []) if (isOverdue(t, now)) overdueBy.set(t.projectId, (overdueBy.get(t.projectId) ?? 0) + 1);
  const projects = (rows ?? []).map((p) => {
    const total = p.open + p.completed;
    return { ...p, total, pct: total ? Math.round((p.completed / total) * 100) : 0, overdue: overdueBy.get(p.id) ?? 0 };
  });
  return (
    <Card title={title} action={<CardLink to={`/o/${slug}/projects`}>All projects</CardLink>}>
      {loading ? (
        <Loading />
      ) : projects.length ? (
        <ul className="flex flex-col gap-4">
          {projects.slice(0, limit).map((p) => (
            <li key={p.id}>
              <Link to={`/o/${slug}/projects/${p.id}`} className="group block">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span className="size-2.5 rounded-[3px]" style={{ background: p.color }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate group-hover:text-indigo-700">{p.name}</span>
                  <span className="text-[13px] font-semibold tabular-nums">{p.pct}%</span>
                </span>
                <span className="mt-2 block h-1.5 rounded-full bg-slate-100" role="progressbar" aria-label={`${p.name} progress`} aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}>
                  <span className="block h-1.5 rounded-full" style={{ width: `${p.pct}%`, background: p.color }} />
                </span>
                <span className="mt-1.5 block text-xs text-slate-500">
                  {p.completed} of {plural(p.total, 'task')} done · {p.open} open
                  {p.overdue > 0 && <span className="text-red-700"> · {p.overdue} overdue</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">No project tasks yet.</p>
      )}
    </Card>
  );
}
