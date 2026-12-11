import { useMemo, useState } from 'react';
import { Archive, Search, X } from 'lucide-react';
import { useProjects } from '../api/hooks';
import type { Member, Project, ProjectAccess } from '../api/types';
import { useOrg } from '../lib/org';
import { Spinner } from './ui';

/** Whether a member can open a project. Admins and "All projects" members can open everything. */
export const canOpenProject = (m: Pick<Member, 'role' | 'allProjects' | 'projectIds'>, projectId: string) =>
  m.role === 'OWNER' || m.allProjects !== false || (m.projectIds ?? []).includes(projectId);

/** Short description of someone's access, e.g. "All projects" or "TallyPal, API Platform". */
export function accessSummary(access: ProjectAccess, projects: Project[] | undefined) {
  if (access.allProjects !== false) return { label: 'All projects', title: 'Every project, including new ones' };
  const ids = access.projectIds ?? [];
  const names = (projects ?? []).filter((p) => ids.includes(p.id)).map((p) => p.name);
  const n = ids.length;
  const label = names.length && names.length <= 2 && names.length === n ? names.join(', ') : `${n} ${n === 1 ? 'project' : 'projects'}`;
  return { label, title: names.join(', ') || label };
}

/** Every project in the org (active first, then archived), for Admins choosing access. */
export function useAllProjects() {
  const { org } = useOrg();
  const active = useProjects(org.id);
  const archived = useProjects(org.id, true);
  const projects = useMemo(() => [...(active.data ?? []), ...(archived.data ?? [])], [active.data, archived.data]);
  return { projects, isLoading: active.isLoading || archived.isLoading };
}

/**
 * "All projects (including future ones)" switch; switched off, a searchable checklist of projects
 * grouped by workspace, with "Select all" per group.
 */
export function ProjectAccessPicker({ value, onChange, invalid }: { value: ProjectAccess; onChange(v: ProjectAccess): void; invalid?: boolean }) {
  const { projects, isLoading } = useAllProjects();
  const [query, setQuery] = useState('');
  const selected = new Set(value.projectIds);
  const q = query.trim().toLowerCase();

  const groups = useMemo(() => {
    const map = new Map<string, { name: string; archived: boolean; items: Project[] }>();
    for (const p of projects) {
      const archived = !!p.archivedAt;
      const key = archived ? '__archived' : (p.workspace?.id ?? p.workspaceId);
      const g = map.get(key) ?? { name: archived ? 'Archived' : (p.workspace?.name ?? 'Workspace'), archived, items: [] };
      g.items.push(p);
      map.set(key, g);
    }
    return [...map.values()]
      .map((g) => ({ ...g, items: g.items.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
  }, [projects]);

  const set = (ids: Set<string>) => onChange({ allProjects: false, projectIds: projects.filter((p) => ids.has(p.id)).map((p) => p.id) });
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set(next);
  };
  const setGroup = (items: Project[], on: boolean) => {
    const next = new Set(selected);
    for (const p of items) if (on) next.add(p.id);
    else next.delete(p.id);
    set(next);
  };
  const chosen = projects.filter((p) => selected.has(p.id)).length;

  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex cursor-pointer items-start justify-between gap-3 rounded-[10px] border border-slate-200 px-3.5 py-2.5">
        <span>
          <span className="block text-sm font-semibold">All projects</span>
          <span className="block text-xs text-slate-500">Including projects created later.</span>
        </span>
        <span className="relative mt-0.5 inline-flex shrink-0">
          <input
            type="checkbox"
            role="switch"
            className="peer sr-only"
            checked={value.allProjects}
            onChange={(e) => onChange({ allProjects: e.target.checked, projectIds: e.target.checked ? [] : value.projectIds })}
            aria-label="Access to all projects, including future ones"
          />
          <span className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-indigo-600 peer-focus-visible:ring-4 peer-focus-visible:ring-indigo-500/25" />
          <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
        </span>
      </label>

      {!value.allProjects && (
        <div className={`overflow-hidden rounded-[10px] border ${invalid ? 'border-red-400 ring-2 ring-red-500/15' : 'border-slate-200'}`}>
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            <Search className="size-4 text-slate-400" aria-hidden />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" className="min-w-0 flex-1 bg-transparent text-sm outline-0 placeholder:text-slate-400" />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear project search" className="text-slate-400 hover:text-slate-700">
                <X className="size-3.5" />
              </button>
            )}
            <span className="shrink-0 text-xs text-slate-500" aria-live="polite">
              {chosen} of {projects.length} selected
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {isLoading ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : !projects.length ? (
              <p className="px-3.5 py-5 text-center text-sm text-slate-500">This organization has no projects yet.</p>
            ) : (
              (() => {
                const visible = groups.map((g) => ({ ...g, items: g.items.filter((p) => !q || `${p.name} ${p.key}`.toLowerCase().includes(q)) })).filter((g) => g.items.length);
                if (!visible.length) return <p className="px-3.5 py-5 text-center text-sm text-slate-500">No projects match “{query}”.</p>;
                return visible.map((g) => {
                  const allOn = g.items.every((p) => selected.has(p.id));
                  return (
                    <div key={g.name} role="group" aria-label={g.name} className="py-1">
                      <div className="flex items-center justify-between px-3.5 py-1">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                          {g.archived && <Archive className="size-3" aria-hidden />}
                          {g.name}
                        </span>
                        <button type="button" onClick={() => setGroup(g.items, !allOn)} className="text-xs font-semibold text-indigo-700 hover:underline">
                          {allOn ? 'Clear' : 'Select all'}
                        </button>
                      </div>
                      {g.items.map((p) => (
                        <label key={p.id} className="flex cursor-pointer items-center gap-2.5 px-3.5 py-1.5 text-sm hover:bg-slate-50">
                          <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="size-4 accent-indigo-600" />
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{p.name}</span>
                          <span className="font-mono text-[11px] text-slate-500">{p.key}</span>
                        </label>
                      ))}
                    </div>
                  );
                });
              })()
            )}
          </div>
        </div>
      )}
      {invalid && <p className="text-xs text-red-700" role="alert">Choose at least one project, or switch on “All projects”.</p>}
    </div>
  );
}
