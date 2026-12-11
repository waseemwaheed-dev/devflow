import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { FolderKanban, Plus, Search } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import { keys, useProjects, useWorkspaces } from '../api/hooks';
import type { Project } from '../api/types';
import { useOrg } from '../lib/org';
import { toast } from '../lib/toast';
import { Avatar, EmptyState, FieldError, Modal, PageLoader, Spinner, plural } from '../components/ui';

export const PROJECT_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6', '#64748b'];

export function CreateProjectModal({ open, onClose, defaultWorkspaceId }: { open: boolean; onClose(): void; defaultWorkspaceId?: string }) {
  const { org } = useOrg();
  const { data: workspaces } = useWorkspaces(org.id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const key = String(f.get('key')).trim();
      const { project } = await api<{ project: Project }>(`/orgs/${org.id}/projects`, {
        method: 'POST',
        body: { name: f.get('name'), description: f.get('description') || null, workspaceId: f.get('workspaceId'), color, ...(key ? { key } : {}) },
      });
      qc.invalidateQueries({ queryKey: keys.projects(org.id) });
      toast.success('Project created');
      onClose();
      navigate(`/o/${org.slug}/projects/${project.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New project">
      <form onSubmit={onSubmit} className="space-y-4 p-5">
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <div>
            <label className="label" htmlFor="p-name">Name</label>
            <input id="p-name" name="name" required maxLength={80} className="input" autoFocus placeholder="Mobile app v2" />
          </div>
          <div>
            <label className="label" htmlFor="p-key">Key</label>
            <input id="p-key" name="key" maxLength={10} pattern="[A-Za-z][A-Za-z0-9]{1,9}" className="input uppercase" placeholder="Auto" title="2–10 letters or digits" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="p-ws">Workspace</label>
          <select id="p-ws" name="workspaceId" className="input" defaultValue={defaultWorkspaceId ?? workspaces?.[0]?.id} required>
            {workspaces?.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="p-desc">Description</label>
          <textarea id="p-desc" name="description" rows={3} className="input" placeholder="What is this project about?" />
        </div>
        <div>
          <span className="label">Color</span>
          <div className="flex flex-wrap gap-2">
            {PROJECT_COLORS.map((c) => (
              <button type="button" key={c} onClick={() => setColor(c)} className={`size-7 rounded-full ring-offset-2 ${color === c ? 'ring-2 ring-slate-900' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={color === c} />
            ))}
          </div>
        </div>
        <FieldError message={error} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>
            {busy && <Spinner className="size-4 text-white" />} Create project
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Descriptions are Markdown; a card shows them as plain text. */
const plainText = (md: string | null) =>
  (md ?? '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>~]+/g, '').replace(/\s+/g, ' ').trim();

export function ProjectsPage() {
  const { org, can } = useOrg();
  const [params, setParams] = useSearchParams();
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState('');
  const { data: projects, isLoading } = useProjects(org.id, archived);
  const creating = params.get('new') === '1';
  const canCreate = can('project:create');
  const openCreate = () => setParams({ new: '1' });

  const q = query.trim().toLowerCase();
  const list = (projects ?? []).filter((p) => !q || `${p.name} ${p.key} ${p.description ?? ''} ${p.workspace?.name ?? ''}`.toLowerCase().includes(q));
  const count = projects?.length ?? 0;

  return (
    <div className="flex w-full max-w-[1120px] flex-col gap-5 p-4 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Projects</h1>
          <p className="mt-1 text-sm text-slate-500">
            {count} {archived ? 'archived ' : ''}{count === 1 ? 'project' : 'projects'} in {org.name}
          </p>
        </div>
        {canCreate && (
          <button onClick={openCreate} className="flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700">
            <Plus className="size-4" aria-hidden /> New project
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2.5">
        <label className="flex h-[38px] max-w-[340px] min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-500 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/15">
          <Search className="size-4" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter projects" placeholder="Filter projects" className="flex-1 border-0 bg-transparent text-slate-900 outline-0 placeholder:text-slate-500" />
        </label>
        <div className="flex rounded-lg bg-slate-100 p-[3px] text-[13px] font-semibold" role="group" aria-label="Project status">
          {[false, true].map((a) => (
            <button
              key={String(a)}
              onClick={() => setArchived(a)}
              aria-pressed={archived === a}
              className={clsx('rounded-md px-3 py-1.5 transition', archived === a ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}
            >
              {a ? 'Archived' : 'Active'}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <PageLoader />
      ) : !list.length && (archived || q || !canCreate) ? (
        <EmptyState
          icon={FolderKanban}
          title={q ? 'No projects match your filter' : archived ? 'No archived projects' : 'No projects yet'}
          body={q || archived ? undefined : 'Ask an admin to create a project.'}
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
          {list.map((p) => {
            const total = p._count?.tasks ?? 0;
            const open = p.openTaskCount ?? 0;
            const done = total - open;
            const pct = total ? Math.round((done / total) * 100) : 0;
            const people = p.people ?? [];
            return (
              <Link key={p.id} to={`/o/${org.slug}/projects/${p.id}`} className="group flex flex-col gap-3.5 rounded-[14px] border border-slate-200 bg-white p-5 text-slate-900 transition hover:border-slate-300 hover:shadow-md">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] text-sm font-bold text-white" style={{ background: p.color }}>
                    {p.key.slice(0, 2)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold group-hover:text-indigo-700">{p.name}</span>
                    <span className="block truncate text-xs text-slate-500">{p.key}{p.workspace && ` · ${p.workspace.name}`}</span>
                  </span>
                </div>
                <p className="line-clamp-2 text-[13px] leading-normal text-slate-600">{plainText(p.description) || <span className="text-slate-500 italic">No description</span>}</p>
                <div>
                  <div className="mb-1.5 flex justify-between text-xs text-slate-500">
                    <span>{done} of {plural(total, 'task')} done</span>
                    <span className="font-semibold text-slate-700">{pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-[3px] bg-slate-100" role="progressbar" aria-label={`${p.name} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-1.5 rounded-[3px]" style={{ width: `${pct}%`, background: p.color }} />
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="flex">
                    {people.slice(0, 4).map((u) => (
                      <span key={u.id} className="-mr-1 flex rounded-full">
                        <Avatar user={u} size="sm" />
                      </span>
                    ))}
                    {people.length > 4 && <span className="ml-2.5 text-xs text-slate-500">+{people.length - 4}</span>}
                    {!people.length && <span className="text-xs text-slate-500">No assignees yet</span>}
                  </span>
                  <span className="text-xs text-slate-500">{open} open {open === 1 ? 'task' : 'tasks'}</span>
                </div>
              </Link>
            );
          })}
          {canCreate && !archived && !q && (
            <button onClick={openCreate} className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed border-slate-300 text-slate-600 transition hover:border-indigo-400 hover:bg-white">
              <span className="flex size-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                <Plus className="size-5" aria-hidden />
              </span>
              <span className="text-sm font-semibold">Create a project</span>
              <span className="text-xs text-slate-500">Name, key and colour</span>
            </button>
          )}
        </div>
      )}
      <CreateProjectModal open={creating} onClose={() => setParams({})} />
    </div>
  );
}
