import { useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import clsx from 'clsx';
import { BarChart3, History, KanbanSquare, Plus, Search, Settings2 } from 'lucide-react';
import { useBoard, useInvalidateProject, useMembers } from '../api/hooks';
import { canOpenProject } from '../components/ProjectAccessPicker';
import { useAuth } from '../lib/auth';
import { useOrg } from '../lib/org';
import { useRoom, useSocketEvent } from '../lib/socket';
import { toast } from '../lib/toast';
import { KanbanBoard, type BoardFilters } from '../components/KanbanBoard';
import { TaskModal } from '../components/TaskModal';
import { ProjectAnalytics } from '../components/project/ProjectAnalytics';
import { ProjectSettings } from '../components/project/ProjectSettings';
import { NewTaskDialog } from '../components/project/NewTaskDialog';
import { ActivityView } from './ActivityPage';
import { PRIORITY_META, PageLoader } from '../components/ui';

type Tab = 'board' | 'analytics' | 'activity' | 'settings';

export function ProjectPage() {
  const { projectId = '' } = useParams();
  const { org, can } = useOrg();
  const [params, setParams] = useSearchParams();
  const { data: board, isLoading, error } = useBoard(org.id, projectId);
  const { data: members } = useMembers(org.id);
  const invalidate = useInvalidateProject();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [filters, setFilters] = useState<BoardFilters>({ search: '', assigneeId: '', priority: '' });
  const [creating, setCreating] = useState(false);
  const tab = (params.get('tab') as Tab) || 'board';
  const taskId = params.get('task');

  useRoom('project', projectId);
  useSocketEvent<{ projectId: string; taskId: string }>('task:changed', (p) => p.projectId === projectId && invalidate(org.id, projectId));
  useSocketEvent<{ projectId: string }>('board:changed', (p) => p.projectId === projectId && invalidate(org.id, projectId));
  useSocketEvent<{ projectId: string; actorId?: string }>('project:deleted', (p) => {
    if (p.projectId !== projectId) return;
    // Our own delete already shows "Project deleted"; only tell people when someone else did it.
    if (p.actorId !== user?.id) toast.info('This project was deleted');
    navigate(`/o/${org.slug}/projects`);
  });

  const setParam = (key: string, value: string | null) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });

  if (isLoading) return <PageLoader />;
  if (error || !board) return <Navigate to={`/o/${org.slug}/projects`} replace />;

  const tabs: { id: Tab; label: string; icon: typeof KanbanSquare; show: boolean }[] = [
    { id: 'board', label: 'Board', icon: KanbanSquare, show: true },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, show: can('analytics:read') },
    { id: 'activity', label: 'Activity', icon: History, show: can('activity:read') },
    { id: 'settings', label: 'Settings', icon: Settings2, show: true },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 bg-white px-4 pt-[18px] sm:px-7">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] text-sm font-bold text-white" style={{ background: board.color }}>
            {board.key.slice(0, 2)}
          </span>
          <div className="min-w-[160px] flex-1">
            <h1 className="truncate text-xl font-semibold">{board.name}</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {board.workspace?.name && `${board.workspace.name} · `}{board.tasks.length} {board.tasks.length === 1 ? 'task' : 'tasks'}
            </p>
          </div>
          {board.archivedAt && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Archived · read-only</span>}
          {tab === 'board' && can('task:write') && !board.archivedAt && (
            <button className="flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700" onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden /> New task
            </button>
          )}
        </div>
        <nav aria-label="Project" className="mt-3.5 flex gap-[22px] overflow-x-auto overflow-y-hidden text-sm">
          {tabs.filter((t) => t.show).map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setParam('tab', id === 'board' ? null : id)}
              aria-current={tab === id ? 'page' : undefined}
              className={clsx('-mb-px border-b-2 py-2.5 whitespace-nowrap', tab === id ? 'border-indigo-600 font-semibold text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700')}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      {tab === 'board' && (
        <>
          <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-7">
            <label className="flex h-9 max-w-[280px] min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[13px] text-slate-500 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/15">
              <Search className="size-[15px]" aria-hidden />
              <input value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} placeholder="Filter tasks" aria-label="Filter tasks" className="flex-1 border-0 bg-transparent text-slate-900 outline-0 placeholder:text-slate-500" />
            </label>
            <select value={filters.assigneeId} onChange={(e) => setFilters({ ...filters, assigneeId: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" aria-label="Assignee">
              <option value="">Everyone</option>
              <option value="none">Unassigned</option>
              {members?.filter((m) => canOpenProject(m, projectId)).map((m) => (
                <option key={m.userId} value={m.userId}>{m.user.name}</option>
              ))}
            </select>
            <select value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" aria-label="Priority">
              <option value="">Any priority</option>
              {Object.entries(PRIORITY_META).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
            {(filters.search || filters.assigneeId || filters.priority) && (
              <button className="h-9 rounded-lg px-2.5 text-[13px] text-slate-500 hover:bg-slate-100" onClick={() => setFilters({ search: '', assigneeId: '', priority: '' })}>Clear</button>
            )}
          </div>
          <div className="min-h-0 flex-1">
            <KanbanBoard board={board} filters={filters} onOpenTask={(id) => setParam('task', id)} onChanged={() => invalidate(org.id, projectId)} />
          </div>
        </>
      )}
      {tab === 'analytics' && (
        <div className="mx-auto w-full max-w-[1280px] p-4 sm:p-7">
          <ProjectAnalytics board={board} />
        </div>
      )}
      {tab === 'activity' && (
        <div className="mx-auto w-full max-w-[1280px] p-4 sm:p-7">
          <ActivityView projectId={projectId} headingLevel={2} title="Project activity" subtitle={`Everything that happened in ${board.name}, newest first`} />
        </div>
      )}
      {tab === 'settings' && (
        <div className="mx-auto w-full max-w-[1240px] p-4 sm:p-7">
          <ProjectSettings board={board} />
        </div>
      )}

      <NewTaskDialog
        open={creating}
        board={board}
        onClose={() => setCreating(false)}
        onCreated={(id, openIt) => {
          setCreating(false);
          invalidate(org.id, projectId);
          if (openIt) setParam('task', id);
        }}
      />
      <TaskModal taskId={taskId} columns={board.columns} onClose={() => setParam('task', null)} />
    </div>
  );
}
