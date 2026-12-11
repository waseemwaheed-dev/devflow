import { useState, type ComponentType } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { format, isToday, isYesterday, startOfDay, subDays } from 'date-fns';
import {
  ArrowRight, Building2, CheckCircle2, ExternalLink, FolderKanban, History, Layers, Mail, MessageSquare, Paperclip, Pencil, Plus, Search, Trash2, UserCheck, UserPlus, Users, X,
} from 'lucide-react';
import { keys, useActivity, useActivitySummary, useMembers, useProjects } from '../api/hooks';
import type { Activity } from '../api/types';
import { useOrg } from '../lib/org';
import { useSocketEvent } from '../lib/socket';
import { describeActivity } from '../components/ActivityItem';
import { Avatar, PageLoader, Spinner, timeAgo } from '../components/ui';

type Icon = ComponentType<{ className?: string }>;

const TYPES: { value: string; label: string; icon: Icon }[] = [
  { value: '', label: 'All', icon: History },
  { value: 'task', label: 'Tasks', icon: CheckCircle2 },
  { value: 'comment', label: 'Comments', icon: MessageSquare },
  { value: 'attachment', label: 'Files', icon: Paperclip },
  { value: 'project', label: 'Projects', icon: FolderKanban },
  { value: 'member', label: 'People', icon: Users },
  { value: 'workspace', label: 'Workspaces', icon: Layers },
];

/** Icon and colour for each kind of event on the timeline. */
function eventStyle(action: string): { icon: Icon; tone: string } {
  const tone = {
    indigo: 'bg-indigo-50 text-indigo-700',
    green: 'bg-green-50 text-green-700',
    amber: 'bg-amber-50 text-amber-700',
    red: 'bg-red-50 text-red-700',
    violet: 'bg-violet-50 text-violet-700',
    slate: 'bg-slate-100 text-slate-600',
  };
  if (action.endsWith('.deleted') || action === 'member.removed' || action === 'member.left' || action === 'attachment.removed') return { icon: Trash2, tone: tone.red };
  switch (action) {
    case 'task.created': return { icon: Plus, tone: tone.indigo };
    case 'task.completed': return { icon: CheckCircle2, tone: tone.green };
    case 'task.moved': return { icon: ArrowRight, tone: tone.indigo };
    case 'task.assigned': return { icon: UserCheck, tone: tone.violet };
    case 'comment.created': return { icon: MessageSquare, tone: tone.amber };
    case 'attachment.added': return { icon: Paperclip, tone: tone.slate };
    case 'member.joined': return { icon: UserPlus, tone: tone.green };
    case 'invitation.created': return { icon: Mail, tone: tone.violet };
  }
  if (action.startsWith('project.') || action.startsWith('column.')) return { icon: FolderKanban, tone: tone.indigo };
  if (action.startsWith('member.')) return { icon: Users, tone: tone.violet };
  if (action.startsWith('workspace.')) return { icon: Layers, tone: tone.slate };
  if (action.startsWith('organization.')) return { icon: Building2, tone: tone.slate };
  return { icon: Pencil, tone: tone.slate };
}

function dayLabel(d: Date) {
  return isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, d.getFullYear() === new Date().getFullYear() ? 'EEEE, MMMM d' : 'MMMM d, yyyy');
}

function TimelineEvent({ a, slug, last, showProject }: { a: Activity; slug: string; last: boolean; showProject: boolean }) {
  const { icon: I, tone } = eventStyle(a.action);
  const excerpt = typeof a.metadata?.excerpt === 'string' ? a.metadata.excerpt : null;
  const taskLink = a.taskId && a.projectId && a.action !== 'task.deleted' ? `/o/${slug}/projects/${a.projectId}?task=${a.taskId}` : null;
  return (
    <li className="group relative flex gap-4 pb-5">
      {!last && <span className="absolute top-9 bottom-0 left-[17px] w-px bg-slate-200" aria-hidden />}
      <span className={`relative z-[1] flex size-9 shrink-0 items-center justify-center rounded-full ring-4 ring-slate-50 ${tone}`} aria-hidden>
        <I className="size-4" />
      </span>
      <div className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 transition group-hover:border-slate-300 group-hover:shadow-sm">
        <div className="flex items-start gap-2.5">
          <Avatar user={a.actor ?? { name: 'Deleted user' }} size="sm" />
          <p className="min-w-0 flex-1 text-sm leading-6 text-slate-700">
            <b className="font-semibold text-slate-900">{a.actor?.name ?? 'Someone'}</b> {describeActivity(a)}
          </p>
          <time dateTime={a.createdAt} title={format(new Date(a.createdAt), 'PPpp')} className="pt-0.5 text-xs whitespace-nowrap text-slate-500">
            {format(new Date(a.createdAt), 'h:mm a')}
          </time>
        </div>
        {excerpt && <p className="mt-2 ml-[34px] line-clamp-3 rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-600">“{excerpt}”</p>}
        {((showProject && a.project) || taskLink) && (
          <div className="mt-2 ml-[34px] flex flex-wrap items-center gap-2 text-xs">
            {showProject && a.project && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                <span className="size-2 rounded-full" style={{ background: a.project.color }} aria-hidden /> {a.project.name}
              </span>
            )}
            <span className="text-slate-400">{timeAgo(a.createdAt)}</span>
            {taskLink && (
              <Link to={taskLink} className="ml-auto inline-flex items-center gap-1 font-semibold text-indigo-700 opacity-70 transition group-hover:opacity-100 hover:underline">
                Open task <ExternalLink className="size-3" aria-hidden />
              </Link>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function ActivityPage() {
  const { org } = useOrg();
  // Members see only their projects' events, from the day they joined (the server enforces this).
  const subtitle = org.role === 'OWNER' ? `Everything your team did in ${org.name}, newest first` : 'Showing activity from your projects since you joined, newest first';
  return <ActivityView title="Activity" subtitle={subtitle} />;
}

/**
 * Searchable, filterable activity timeline. With `projectId` it is locked to that project:
 * the project filter, project tags and per-project summary are hidden.
 */
export function ActivityView({ projectId, title, subtitle, headingLevel = 1 }: { projectId?: string; title: string; subtitle: string; headingLevel?: 1 | 2 }) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const scoped = !!projectId;
  const [filters, setFilters] = useState({ projectId: projectId ?? '', actorId: '', entityType: '' });
  const [query, setQuery] = useState('');
  const { data: projects } = useProjects(org.id);
  const { data: members } = useMembers(org.id);
  const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useActivity(org.id, clean);

  useSocketEvent('activity:new', () => qc.invalidateQueries({ queryKey: keys.activity(org.id) }));

  const loaded = data?.pages.flatMap((p) => p.items) ?? [];
  const q = query.trim().toLowerCase();
  const items = q ? loaded.filter((a) => `${a.actor?.name ?? ''} ${describeActivity(a)} ${a.project?.name ?? ''}`.toLowerCase().includes(q)) : loaded;

  const days: { label: string; items: Activity[] }[] = [];
  for (const a of items) {
    const label = dayLabel(new Date(a.createdAt));
    if (days.at(-1)?.label === label) days.at(-1)!.items.push(a);
    else days.push({ label, items: [a] });
  }

  // Header and side panel numbers: counted on the server over the last 7 days (same filters as the feed),
  // so they don't stop at the size of the loaded page.
  const weekStart = startOfDay(subDays(new Date(), 6));
  const { data: summary } = useActivitySummary(org.id, clean, weekStart.toISOString());
  const week = Array.from({ length: 7 }, (_, i) => ({ day: startOfDay(subDays(new Date(), 6 - i)), n: summary?.days[i] ?? 0 }));
  const maxDay = Math.max(1, ...week.map((d) => d.n));
  const topPeople = summary?.topPeople ?? [];
  const topProjects = summary?.topProjects ?? [];
  const maxProject = topProjects[0]?.n ?? 1;
  const stats = [
    { label: 'Today', value: summary?.today, hint: 'Events since midnight' },
    { label: 'Last 7 days', value: summary?.total, hint: 'Events in the last 7 days, including today' },
    { label: 'Tasks completed', value: summary?.completed, hint: 'Tasks moved to a done column in the last 7 days' },
    { label: 'People active', value: summary?.peopleActive, hint: 'People with at least one event in the last 7 days' },
  ];

  const filtering = !!((!scoped && filters.projectId) || filters.actorId || filters.entityType || q);
  const clearAll = () => {
    setFilters({ projectId: projectId ?? '', actorId: '', entityType: '' });
    setQuery('');
  };
  const select = 'h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800';
  const panel = 'rounded-[14px] border border-slate-200 bg-white p-5';
  const h3 = 'mb-2.5 text-xs font-semibold tracking-[0.06em] text-slate-500 uppercase';

  const Heading = headingLevel === 1 ? 'h1' : 'h2';

  return (
    <div className={`mx-auto flex w-full max-w-[1280px] flex-col gap-5 ${scoped ? '' : 'p-4 sm:p-7'}`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Heading className={`flex items-center gap-2.5 font-semibold ${headingLevel === 1 ? 'text-2xl' : 'text-xl'}`}>
            {title}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700" title="New events appear automatically">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-green-500 opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-green-500" />
              </span>
              Live
            </span>
          </Heading>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 sm:flex">
          {stats.map((s) => (
            <div key={s.label} title={s.hint} className="min-w-[112px] rounded-xl border border-slate-200 bg-white px-4 py-2.5">
              <dt className="text-xs text-slate-500">{s.label}</dt>
              <dd className="text-xl font-semibold">{s.value ?? <span className="text-slate-300">–</span>}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="flex flex-col gap-3 rounded-[14px] border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[13px] text-slate-500 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/15">
            <Search className="size-4" aria-hidden />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={scoped ? 'Search activity, e.g. a task or person' : 'Search activity, e.g. a task, person or project'} aria-label="Search activity" className="flex-1 border-0 bg-transparent text-slate-900 outline-0 placeholder:text-slate-500" />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="text-slate-400 hover:text-slate-700"><X className="size-3.5" /></button>
            )}
          </label>
          {!scoped && (
            <select className={select} value={filters.projectId} onChange={(e) => setFilters({ ...filters, projectId: e.target.value })} aria-label="Project">
              <option value="">All projects</option>
              {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <select className={select} value={filters.actorId} onChange={(e) => setFilters({ ...filters, actorId: e.target.value })} aria-label="Person">
            <option value="">Everyone</option>
            {members?.map((m) => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}
          </select>
          {filtering && (
            <button onClick={clearAll} className="h-9 rounded-lg px-2.5 text-[13px] font-semibold text-indigo-700 hover:bg-indigo-50">Clear all</button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Event type">
          {TYPES.filter((ty) => (!scoped && org.role === 'OWNER') || (ty.value !== 'member' && ty.value !== 'workspace')).map(({ value, label, icon: I }) => {
            const on = filters.entityType === value;
            return (
              <button key={label} aria-pressed={on} onClick={() => setFilters({ ...filters, entityType: value })} className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition ${on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                <I className="size-3.5" /> {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {isLoading ? (
            <PageLoader />
          ) : items.length === 0 ? (
            <div className={`${panel} flex flex-col items-center gap-2 py-14 text-center`}>
              <History className="size-6 text-slate-400" aria-hidden />
              <p className="text-sm font-semibold">No activity matches</p>
              <p className="text-[13px] text-slate-500">Try another filter, or load older events.</p>
              {filtering && <button onClick={clearAll} className="mt-1 text-sm font-semibold text-indigo-700 hover:underline">Clear all filters</button>}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {days.map((d, di) => (
                <section key={d.label}>
                  <h2 className="sticky top-0 z-[2] -mx-1 mb-3 flex items-center gap-2 bg-slate-50/95 px-1 py-1.5 text-[13px] font-semibold text-slate-800 backdrop-blur">
                    {d.label}
                    <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600" title={di === days.length - 1 && hasNextPage ? 'More events from this day are not loaded yet' : undefined}>
                      {d.items.length}
                      {/* The oldest loaded day may continue on the next page. */}
                      {di === days.length - 1 && hasNextPage ? '+' : ''}
                    </span>
                  </h2>
                  <ol>
                    {d.items.map((a, i) => <TimelineEvent key={a.id} a={a} slug={org.slug} last={i === d.items.length - 1} showProject={!scoped} />)}
                  </ol>
                </section>
              ))}
            </div>
          )}
          {!isLoading && hasNextPage && (
            <div className="mt-1 flex justify-center">
              <button className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
                {isFetchingNextPage && <Spinner className="size-4" />} Load older activity
              </button>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-5 lg:sticky lg:top-7">
          <section className={panel}>
            <h2 className="text-[15px] font-semibold">Last 7 days</h2>
            <div className="mt-4 flex h-24 items-end gap-2" role="img" aria-label={week.map((d) => `${format(d.day, 'EEE')}: ${d.n}`).join(', ')}>
              {week.map((d) => (
                <div key={d.day.toISOString()} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[10px] text-slate-500">{d.n || ''}</span>
                  <span className={`w-full rounded-md ${isToday(d.day) ? 'bg-indigo-600' : 'bg-indigo-200'}`} style={{ height: `${Math.max(4, (d.n / maxDay) * 64)}px` }} />
                </div>
              ))}
            </div>
            <div className="mt-1.5 flex gap-2">
              {week.map((d) => (
                <span key={d.day.toISOString()} className={`flex-1 text-center text-[11px] ${isToday(d.day) ? 'font-semibold text-indigo-700' : 'text-slate-500'}`}>{format(d.day, 'EEEEE')}</span>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">{summary ? `${summary.total} ${summary.total === 1 ? 'event' : 'events'} this week${(!scoped && filters.projectId) || filters.actorId || filters.entityType ? ', matching the filters' : ''}.` : 'Counting…'}</p>
          </section>

          {topPeople.length > 0 && (
            <section className={panel}>
              <h3 className={h3}>Most active · 7 days</h3>
              <ul className="flex flex-col gap-0.5">
                {topPeople.map(({ actor, n }) => {
                  const on = filters.actorId === actor.id;
                  return (
                    <li key={actor.id}>
                      <button onClick={() => setFilters({ ...filters, actorId: on ? '' : actor.id })} aria-pressed={on} className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-slate-50 ${on ? 'bg-indigo-50' : ''}`}>
                        <Avatar user={actor} size="sm" />
                        <span className="min-w-0 flex-1 truncate">{actor.name}</span>
                        <span className="text-xs text-slate-500">{n}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {!scoped && topProjects.length > 0 && (
            <section className={panel}>
              <h3 className={h3}>By project · 7 days</h3>
              <ul className="flex flex-col gap-1">
                {topProjects.map((p) => {
                  const on = filters.projectId === p.id;
                  return (
                    <li key={p.id}>
                      <button onClick={() => setFilters({ ...filters, projectId: on ? '' : p.id })} aria-pressed={on} className={`w-full rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-slate-50 ${on ? 'bg-indigo-50' : ''}`}>
                        <span className="flex justify-between">
                          <span className="truncate">{p.name}</span>
                          <span className="text-xs text-slate-500">{p.n}</span>
                        </span>
                        <span className="mt-1 block h-1.5 rounded-full bg-slate-100">
                          <span className="block h-1.5 rounded-full" style={{ width: `${(p.n / maxProject) * 100}%`, background: p.color }} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
