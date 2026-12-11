import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, ArchiveRestore, Check, Columns3, FileText, Palette, Trash2 } from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import { keys, useWorkspaces } from '../../api/hooks';
import type { Board } from '../../api/types';
import { useOrg } from '../../lib/org';
import { toast } from '../../lib/toast';
import { FieldError, Modal, Spinner, plural } from '../ui';
import { SettingsLayout, SettingsSection, type SettingsNavItem } from '../SettingsLayout';
import { PROJECT_COLORS } from '../../pages/ProjectsPage';

const CARD = 'rounded-[14px] border border-slate-200 bg-white';
const INPUT = 'box-border h-10 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600';
const BTN_PRIMARY = 'flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60';
const BTN_SECONDARY = 'flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60';

const SECTIONS: SettingsNavItem[] = [
  { id: 'p-details', label: 'Details', icon: FileText },
  { id: 'p-appearance', label: 'Appearance', icon: Palette },
  { id: 'p-board', label: 'Board columns', icon: Columns3 },
  { id: 'p-danger', label: 'Danger zone', icon: AlertTriangle, danger: true },
];

function useProjectApi(board: Board) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const base = `/orgs/${org.id}/projects/${board.id}`;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: keys.board(org.id, board.id) });
    qc.invalidateQueries({ queryKey: keys.projects(org.id) });
    qc.invalidateQueries({ queryKey: keys.analytics(org.id) });
  };
  const patch = (body: Record<string, unknown>) => api(base, { method: 'PATCH', body }).then(refresh);
  return { base, patch, refresh };
}

function DetailsSection({ board, canEdit }: { board: Board; canEdit: boolean }) {
  const { org } = useOrg();
  const { data: workspaces } = useWorkspaces(org.id);
  const { patch } = useProjectApi(board);
  const initial = { name: board.name, key: board.key, workspaceId: board.workspaceId, description: board.description ?? '' };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Pick up changes saved elsewhere (another tab, a teammate).
  useEffect(() => setForm({ name: board.name, key: board.key, workspaceId: board.workspaceId, description: board.description ?? '' }), [board.name, board.key, board.workspaceId, board.description]);

  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => form[k].trim() !== initial[k]);
  const keyChanged = form.key.trim().toUpperCase() !== board.key;
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await patch({ name: form.name.trim(), key: form.key.trim().toUpperCase(), workspaceId: form.workspaceId, description: form.description.trim() || null });
      toast.success('Project saved');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection id="p-details" title="Details" description="The project's name, short key and the workspace it belongs to.">
      <form onSubmit={save} className={`${CARD} overflow-hidden`}>
        <fieldset disabled={!canEdit} className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_140px]">
          <div>
            <label htmlFor="ps-name" className="mb-1.5 block text-[13px] font-medium">Project name</label>
            <input id="ps-name" value={form.name} onChange={set('name')} required className={INPUT} />
          </div>
          <div>
            <label htmlFor="ps-key" className="mb-1.5 block text-[13px] font-medium">Key</label>
            <input id="ps-key" value={form.key} onChange={set('key')} required pattern="[A-Za-z][A-Za-z0-9]{1,9}" title="2–10 letters or digits, starting with a letter" className={`${INPUT} font-mono uppercase`} />
          </div>
          {keyChanged && (
            <p className="-mt-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:col-span-2">
              Task keys will change too, for example {board.key}-7 becomes {form.key.trim().toUpperCase() || '…'}-7. Links that use the old key will stop matching.
            </p>
          )}
          <div className="sm:col-span-2">
            <label htmlFor="ps-ws" className="mb-1.5 block text-[13px] font-medium">Workspace</label>
            <select id="ps-ws" value={form.workspaceId} onChange={set('workspaceId')} className={INPUT}>
              {workspaces?.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ps-desc" className="mb-1.5 block text-[13px] font-medium">Description</label>
            <textarea id="ps-desc" value={form.description} onChange={set('description')} rows={4} placeholder="What is this project about?" className={`${INPUT} h-auto py-2.5`} />
          </div>
        </fieldset>
        {!canEdit && <p className="px-5 pb-4 text-xs text-slate-500">Your role can view these details but not change them.</p>}
        {canEdit && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
            <div className="mr-auto"><FieldError message={error} /></div>
            {dirty && (
              <button type="button" onClick={() => (setForm(initial), setError(null))} className="h-9 rounded-lg px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100">
                Cancel
              </button>
            )}
            <button className={BTN_PRIMARY} disabled={!dirty || busy}>
              {busy && <Spinner className="size-4 text-white" />} Save changes
            </button>
          </div>
        )}
      </form>
    </SettingsSection>
  );
}

function AppearanceSection({ board, canEdit }: { board: Board; canEdit: boolean }) {
  const { patch } = useProjectApi(board);
  const [saving, setSaving] = useState<string | null>(null);

  async function pick(c: string) {
    if (c === board.color || saving) return;
    setSaving(c);
    try {
      await patch({ color: c });
      toast.success('Colour updated');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  return (
    <SettingsSection id="p-appearance" title="Appearance" description="The colour marks this project in the sidebar, on cards and next to its tasks. Changes save right away.">
      <div className={`${CARD} grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_220px]`}>
        <div>
          <p className="mb-2.5 text-[13px] font-medium">Colour</p>
          <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Project colour">
            {PROJECT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={board.color === c}
                aria-label={`Colour ${c}`}
                disabled={!canEdit}
                onClick={() => pick(c)}
                className={`flex size-9 items-center justify-center rounded-full ring-offset-2 transition disabled:cursor-not-allowed ${board.color === c ? 'ring-2 ring-slate-900' : 'hover:scale-110'}`}
                style={{ background: c }}
              >
                {saving === c ? <Spinner className="size-4 text-white" /> : board.color === c && <Check className="size-4 text-white" />}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5" aria-label="Preview">
          <p className="mb-2 text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Preview</p>
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg text-xs font-bold text-white" style={{ background: board.color }}>{board.key.slice(0, 2)}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{board.name}</span>
              <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className="size-2 rounded-[2px]" style={{ background: board.color }} /> {board.key}-1</span>
            </span>
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}

function BoardSection({ board }: { board: Board }) {
  const { org } = useOrg();
  const counts = new Map<string, number>();
  for (const t of board.tasks) counts.set(t.columnId, (counts.get(t.columnId) ?? 0) + 1);
  const columns = [...board.columns].sort((a, b) => a.position - b.position);
  return (
    <SettingsSection id="p-board" title="Board columns" description="The stages tasks move through. Add, rename or reorder columns on the board itself.">
      <div className={`${CARD} overflow-hidden`}>
        <ol>
          {columns.map((c, i) => {
            const n = counts.get(c.id) ?? 0;
            const over = c.wipLimit != null && n > c.wipLimit;
            return (
              <li key={c.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0">
                <span className="w-5 text-xs text-slate-500 tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                {c.isDone && <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700">Done column</span>}
                {c.wipLimit != null && (
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${over ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'}`} title="Work-in-progress limit">
                    WIP {n}/{c.wipLimit}
                  </span>
                )}
                <span className="w-16 text-right text-xs text-slate-500 tabular-nums">{n} {n === 1 ? 'task' : 'tasks'}</span>
              </li>
            );
          })}
        </ol>
        <div className="border-t border-slate-100 px-5 py-3 text-[13px]">
          <Link to={`/o/${org.slug}/projects/${board.id}`} className="font-semibold text-indigo-700 hover:underline">Edit columns on the board →</Link>
        </div>
      </div>
    </SettingsSection>
  );
}

function DangerSection({ board, canEdit, canDelete }: { board: Board; canEdit: boolean; canDelete: boolean }) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { base, patch } = useProjectApi(board);
  const [dialog, setDialog] = useState<'archive' | 'delete' | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archived = !!board.archivedAt;

  const open = (d: 'archive' | 'delete') => {
    setTyped('');
    setError(null);
    setDialog(d);
  };

  async function toggleArchive() {
    setBusy(true);
    try {
      await patch({ archived: !archived });
      toast.success(archived ? 'Project restored' : 'Project archived');
      setDialog(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api(base, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: keys.projects(org.id) });
      toast.success('Project deleted');
      navigate(`/o/${org.slug}/projects`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const row = 'flex flex-wrap items-center gap-4 px-5 py-4';
  return (
    <SettingsSection id="p-danger" title="Danger zone" description="Archiving can be undone. Deleting can't.">
      <div className="overflow-hidden rounded-[14px] border border-red-200 bg-white">
        <div className={`${row} border-b border-red-100`}>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700" aria-hidden>
            {archived ? <ArchiveRestore className="size-5" /> : <Archive className="size-5" />}
          </span>
          <span className="min-w-[220px] flex-1">
            <span className="block text-sm font-semibold">{archived ? 'Restore project' : 'Archive project'}</span>
            <span className="mt-0.5 block text-[13px] text-slate-600">
              {archived ? 'Make the board editable again and show it on dashboards.' : 'The board becomes read-only and leaves dashboards. You can restore it any time.'}
            </span>
          </span>
          <button onClick={() => open('archive')} disabled={!canEdit} className={`${BTN_SECONDARY} disabled:cursor-not-allowed`}>
            {archived ? 'Restore' : 'Archive'}
          </button>
        </div>
        <div className={row}>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700" aria-hidden>
            <Trash2 className="size-5" />
          </span>
          <span className="min-w-[220px] flex-1">
            <span className="block text-sm font-semibold">Delete project</span>
            <span className="mt-0.5 block text-[13px] text-slate-600">
              {canDelete ? `Permanently deletes the board with its ${plural(board.tasks.length, 'task')}, comments and files.` : 'Only admins can delete projects.'}
            </span>
          </span>
          <button onClick={() => open('delete')} disabled={!canDelete} className="h-9 rounded-lg border border-red-300 bg-white px-4 text-[13px] font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">
            Delete project
          </button>
        </div>
      </div>

      <Modal open={dialog === 'archive'} onClose={() => !busy && setDialog(null)} title={archived ? `Restore ${board.name}?` : `Archive ${board.name}?`}>
        <div className="flex flex-col gap-4 p-5 text-sm text-slate-600">
          <p>{archived ? 'The board becomes editable again and reappears on dashboards.' : 'Nobody can change tasks on an archived board, and it disappears from dashboards. You can restore it later from here.'}</p>
          <FieldError message={error} />
          <div className="flex justify-end gap-2">
            <button className={BTN_SECONDARY} onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
            <button className={BTN_PRIMARY} onClick={toggleArchive} disabled={busy}>
              {busy && <Spinner className="size-4 text-white" />} {archived ? 'Restore project' : 'Archive project'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={dialog === 'delete'} onClose={() => !busy && setDialog(null)} title="Delete project">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim().toUpperCase() === board.key) void remove();
          }}
          className="flex flex-col gap-4 p-5"
        >
          <p className="rounded-lg bg-red-50 px-3.5 py-3 text-[13px] text-red-800">
            This permanently deletes <b>{board.name}</b> with {plural(board.tasks.length, 'task')} and every comment and file. It can't be undone.
          </p>
          <div>
            <label htmlFor="pd-confirm" className="mb-1.5 block text-[13px] font-medium">
              Type the key <b className="font-mono font-semibold">{board.key}</b> to confirm
            </label>
            <input id="pd-confirm" autoFocus autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${INPUT} font-mono uppercase`} />
            <FieldError message={error} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={BTN_SECONDARY} onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
            <button className="flex h-9 items-center gap-2 rounded-lg bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50" disabled={typed.trim().toUpperCase() !== board.key || busy}>
              {busy && <Spinner className="size-4 text-white" />} Delete forever
            </button>
          </div>
        </form>
      </Modal>
    </SettingsSection>
  );
}

export function ProjectSettings({ board }: { board: Board }) {
  const { can } = useOrg();
  const canEdit = can('project:update');
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Project settings</h2>
        <p className="mt-1 text-sm text-slate-500">Details, appearance and board structure for {board.name}</p>
      </div>
      {board.archivedAt && (
        <p className="flex items-center gap-2 rounded-[14px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <Archive className="size-4 shrink-0" aria-hidden /> This project is archived, so its board is read-only. Restore it in the Danger zone below.
        </p>
      )}
      <SettingsLayout sections={SECTIONS} label="Project settings sections">
        <DetailsSection board={board} canEdit={canEdit} />
        <AppearanceSection board={board} canEdit={canEdit} />
        <BoardSection board={board} />
        <DangerSection board={board} canEdit={canEdit} canDelete={can('project:delete')} />
      </SettingsLayout>
    </div>
  );
}
