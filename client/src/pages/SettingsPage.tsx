import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Check, ChevronRight, Copy, Folder, Layers, Moon, Pencil, Plus, Sun, Trash2, UserRound, X } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import { keys, useMembers, useProjects, useWorkspaces } from '../api/hooks';
import type { Workspace } from '../api/types';
import { useAuth } from '../lib/auth';
import { useOrg } from '../lib/org';
import { useTheme } from '../lib/theme';
import { toast } from '../lib/toast';
import { Avatar, FieldError, Modal, ROLE_LABEL, Spinner } from '../components/ui';
import { SettingsLayout, SettingsSection, type SettingsNavItem } from '../components/SettingsLayout';

const CARD = 'rounded-[14px] border border-slate-200 bg-white';
const INPUT = 'box-border h-10 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600';
const BTN_PRIMARY = 'flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60';
const BTN_OUTLINE = 'flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60';
const ICON_BTN = 'flex size-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800';

const SECTIONS: SettingsNavItem[] = [
  { id: 'general', label: 'General', icon: Building2 },
  { id: 'workspaces', label: 'Workspaces', icon: Layers },
  { id: 'account', label: 'Your account', icon: UserRound },
  { id: 'danger', label: 'Danger zone', icon: AlertTriangle, danger: true },
];

const copy = (text: string, what: string) =>
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(`${what} copied`))
    .catch(() => toast.error('Could not copy'));

function GeneralSection() {
  const { org, can } = useOrg();
  const qc = useQueryClient();
  const { data: members } = useMembers(org.id);
  const { data: projects } = useProjects(org.id);
  const { data: workspaces } = useWorkspaces(org.id);
  const [name, setName] = useState(org.name);
  const [busy, setBusy] = useState(false);
  const canEdit = can('org:update');
  const address = `${location.host}/o/${org.slug}`;
  const dirty = name.trim() !== org.name && name.trim().length >= 2;
  useEffect(() => setName(org.name), [org.name]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    setBusy(true);
    try {
      await api(`/orgs/${org.id}`, { method: 'PATCH', body: { name: name.trim() } });
      qc.invalidateQueries({ queryKey: keys.org(org.slug) });
      qc.invalidateQueries({ queryKey: keys.orgs });
      toast.success('Organization renamed');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const stats = [
    { label: 'Members', value: members?.length, to: `/o/${org.slug}/members` },
    { label: 'Projects', value: projects?.length, to: `/o/${org.slug}/projects` },
    { label: 'Workspaces', value: workspaces?.length, to: '#workspaces' },
    { label: 'Your role', value: ROLE_LABEL[org.role] },
  ];

  return (
    <SettingsSection id="general" title="General" description="Your organization's name and web address. Everyone in the organization sees this name.">
      <form onSubmit={save} className={`${CARD} overflow-hidden`}>
        <div className="flex items-center gap-4 border-b border-slate-100 px-5 py-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white" aria-hidden>
            {org.name.trim()[0]?.toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold">{org.name}</span>
            <span className="block truncate text-[13px] text-slate-500">{address}</span>
          </span>
        </div>
        <dl className="grid grid-cols-2 border-b border-slate-100 sm:grid-cols-4">
          {stats.map((s) => {
            const body = (
              <>
                <dt className="text-xs text-slate-500">{s.label}</dt>
                <dd className="mt-0.5 text-lg font-semibold">{s.value ?? '—'}</dd>
              </>
            );
            if (!s.to) return <div key={s.label} className="px-5 py-3">{body}</div>;
            return s.to.startsWith('#') ? (
              <a key={s.label} href={s.to} className="block px-5 py-3 text-slate-900 transition hover:bg-slate-50">{body}</a>
            ) : (
              <Link key={s.label} to={s.to} className="block px-5 py-3 text-slate-900 transition hover:bg-slate-50">{body}</Link>
            );
          })}
        </dl>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="st-name" className="mb-1.5 block text-[13px] font-medium">Organization name</label>
            <input id="st-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} disabled={!canEdit} className={INPUT} />
            {!canEdit && <p className="mt-1.5 text-xs text-slate-500">Only admins can rename the organization.</p>}
          </div>
          <div>
            <label htmlFor="st-slug" className="mb-1.5 block text-[13px] font-medium">Web address</label>
            <div className="flex gap-2">
              <input id="st-slug" value={address} readOnly className={`${INPUT} border-slate-200 bg-slate-50 text-slate-600`} />
              <button type="button" onClick={() => copy(`${location.origin}/o/${org.slug}`, 'Address')} className="flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] border border-slate-200 px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
                <Copy className="size-3.5" aria-hidden /> Copy
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">The address can't be changed.</p>
          </div>
        </div>
        {canEdit && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
            {dirty && (
              <button type="button" onClick={() => setName(org.name)} className="h-9 rounded-lg px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100">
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

function WorkspaceRow({ w, projectNames, manage, onRename, onDelete }: { w: Workspace; projectNames: string[]; manage: boolean; onRename(name: string): Promise<unknown>; onDelete(): void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(w.name);
  const [busy, setBusy] = useState(false);
  const n = w._count?.projects ?? projectNames.length;
  const cancel = () => {
    setName(w.name);
    setEditing(false);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = name.trim();
    if (!next || next === w.name) return cancel();
    setBusy(true);
    await onRename(next);
    setBusy(false);
    setEditing(false);
  }

  return (
    <li className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500" aria-hidden>
        <Folder className="size-4" />
      </span>
      {editing ? (
        <form onSubmit={submit} className="flex min-w-0 flex-1 items-center gap-2">
          <label htmlFor={`ws-${w.id}`} className="sr-only">Workspace name</label>
          <input id={`ws-${w.id}`} autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && cancel()} className={`${INPUT} h-9`} />
          <button className={ICON_BTN} aria-label="Save name" disabled={busy}>{busy ? <Spinner className="size-4" /> : <Check className="size-4" />}</button>
          <button type="button" className={ICON_BTN} aria-label="Cancel renaming" onClick={cancel}><X className="size-4" /></button>
        </form>
      ) : (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{w.name}</span>
            <span className="block truncate text-xs text-slate-500" title={projectNames.join(', ')}>
              {n ? `${n} ${n === 1 ? 'project' : 'projects'}${projectNames.length ? ` · ${projectNames.join(', ')}` : ''}` : 'No projects yet'}
            </span>
          </span>
          {manage && (
            <span className="flex shrink-0 gap-1">
              <button className={ICON_BTN} aria-label={`Rename ${w.name}`} title="Rename" onClick={() => setEditing(true)}><Pencil className="size-4" /></button>
              <button className={`${ICON_BTN} hover:bg-red-50! hover:text-red-700!`} aria-label={`Delete ${w.name}`} title="Delete" onClick={onDelete}><Trash2 className="size-4" /></button>
            </span>
          )}
        </>
      )}
    </li>
  );
}

function WorkspacesSection() {
  const { org, can } = useOrg();
  const { data: workspaces } = useWorkspaces(org.id);
  const { data: projects } = useProjects(org.id);
  const qc = useQueryClient();
  const manage = can('workspace:manage');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Workspace | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: keys.workspaces(org.id) });
    qc.invalidateQueries({ queryKey: keys.projects(org.id) });
  };
  const run = (p: Promise<unknown>, ok: string) =>
    p
      .then(() => {
        refresh();
        toast.success(ok);
      })
      .catch((err) => toast.error(errorMessage(err)));

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    await run(api(`/orgs/${org.id}/workspaces`, { method: 'POST', body: { name: newName.trim() } }), 'Workspace created');
    setBusy(false);
    setNewName('');
    setAdding(false);
  }
  const closeAdd = () => {
    setAdding(false);
    setNewName('');
  };

  const deletingCount = deleting ? (deleting._count?.projects ?? projects?.filter((p) => p.workspaceId === deleting.id).length ?? 0) : 0;

  return (
    <SettingsSection id="workspaces" title="Workspaces" description="Workspaces group related projects, for example by team or product. Deleting a workspace deletes its projects too.">
      <div className={`${CARD} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <span className="text-sm font-semibold">
            {workspaces?.length ?? 0} {workspaces?.length === 1 ? 'workspace' : 'workspaces'}
          </span>
          {manage && !adding && (
            <button className={BTN_OUTLINE} onClick={() => setAdding(true)}>
              <Plus className="size-3.5" aria-hidden /> New workspace
            </button>
          )}
        </div>
        {adding && (
          <form onSubmit={add} className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-indigo-50/40 px-5 py-3">
            <label htmlFor="ws-new" className="sr-only">New workspace name</label>
            <input id="ws-new" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && closeAdd()} placeholder="Workspace name, e.g. Marketing" className={`${INPUT} h-9 min-w-[200px] flex-1`} />
            <button className={BTN_PRIMARY} disabled={busy || !newName.trim()}>{busy && <Spinner className="size-4 text-white" />} Create</button>
            <button type="button" className="h-9 rounded-lg px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100" onClick={closeAdd}>Cancel</button>
          </form>
        )}
        <ul>
          {workspaces?.map((w) => (
            <WorkspaceRow
              key={w.id}
              w={w}
              manage={manage}
              projectNames={projects?.filter((p) => p.workspaceId === w.id).map((p) => p.name) ?? []}
              onRename={(name) => run(api(`/orgs/${org.id}/workspaces/${w.id}`, { method: 'PATCH', body: { name } }), 'Workspace renamed')}
              onDelete={() => setDeleting(w)}
            />
          ))}
          {workspaces && !workspaces.length && <li className="px-5 py-8 text-center text-sm text-slate-500">No workspaces yet.</li>}
        </ul>
      </div>

      <Modal open={!!deleting} onClose={() => setDeleting(null)} title={`Delete “${deleting?.name ?? ''}”?`}>
        <div className="flex flex-col gap-4 p-5 text-sm text-slate-600">
          <p>
            {deletingCount
              ? `This also deletes its ${deletingCount} ${deletingCount === 1 ? 'project' : 'projects'} and every task and file in them. This can't be undone.`
              : "The workspace is empty. This can't be undone."}
          </p>
          <div className="flex justify-end gap-2">
            <button className="h-9 rounded-lg border border-slate-200 px-4 text-[13px] font-semibold text-slate-700 hover:bg-slate-50" onClick={() => setDeleting(null)}>Cancel</button>
            <button
              className="h-9 rounded-lg bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700"
              onClick={() => {
                const w = deleting!;
                setDeleting(null);
                void run(api(`/orgs/${org.id}/workspaces/${w.id}`, { method: 'DELETE' }), 'Workspace deleted');
              }}
            >
              Delete workspace
            </button>
          </div>
        </div>
      </Modal>
    </SettingsSection>
  );
}

function AccountSection() {
  const { org } = useOrg();
  const { user } = useAuth();
  const [theme, setTheme] = useTheme();
  return (
    <SettingsSection id="account" title="Your account" description="These settings are personal. They apply to you in every organization.">
      <div className={`${CARD} overflow-hidden`}>
        <Link to={`/o/${org.slug}/profile`} className="flex items-center gap-3.5 border-b border-slate-100 px-5 py-4 text-slate-900 transition hover:bg-slate-50">
          <span className="[&>*]:size-10! [&>*]:text-[13px]!"><Avatar user={user} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{user?.name}</span>
            <span className="block truncate text-xs text-slate-500">{user?.email} · photo, name and password</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-indigo-700">Edit profile <ChevronRight className="size-4" aria-hidden /></span>
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <span>
            <span className="block text-sm font-medium">Appearance</span>
            <span className="block text-xs text-slate-500">Saved on this device</span>
          </span>
          <div role="radiogroup" aria-label="Theme" className="flex rounded-[10px] bg-slate-100 p-[3px]">
            {([['light', 'Light', Sun], ['dark', 'Dark', Moon]] as const).map(([value, label, Icon]) => (
              <button
                key={value}
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition ${theme === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}

function DangerSection() {
  const { org, can } = useOrg();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOwner = can('org:delete');

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api(`/orgs/${org.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: keys.orgs });
      toast.success('Organization deleted', `${org.name} and everything in it is gone.`);
      navigate('/');
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <SettingsSection id="danger" title="Danger zone" description="Actions here can't be undone.">
      <div className="flex flex-wrap items-center gap-4 rounded-[14px] border border-red-200 bg-white p-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700" aria-hidden>
          <Trash2 className="size-5" />
        </span>
        <span className="min-w-[220px] flex-1">
          <span className="block text-sm font-semibold">Delete {org.name}</span>
          <span className="mt-0.5 block text-[13px] text-slate-600">
            {isOwner ? 'Permanently removes every workspace, project, task and file for all members.' : `Only an admin of ${org.name} can delete it.`}
          </span>
        </span>
        <button
          onClick={() => {
            setTyped('');
            setError(null);
            setOpen(true);
          }}
          disabled={!isOwner}
          className="h-9 rounded-lg border border-red-300 bg-white px-4 text-[13px] font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Delete organization
        </button>
      </div>

      <Modal open={open} onClose={() => !busy && setOpen(false)} title="Delete organization">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === org.name) void remove();
          }}
          className="flex flex-col gap-4 p-5"
        >
          <p className="rounded-lg bg-red-50 px-3.5 py-3 text-[13px] text-red-800">
            This permanently deletes <b>{org.name}</b> with every workspace, project, task and file, for all members. It can't be undone.
          </p>
          <div>
            <label htmlFor="del-confirm" className="mb-1.5 block text-[13px] font-medium">
              Type <b className="font-semibold">{org.name}</b> to confirm
            </label>
            <input id="del-confirm" autoFocus autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className={INPUT} />
            <FieldError message={error} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="h-9 rounded-lg border border-slate-200 px-4 text-[13px] font-semibold text-slate-700 hover:bg-slate-50" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            <button className="flex h-9 items-center gap-2 rounded-lg bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50" disabled={typed !== org.name || busy}>
              {busy && <Spinner className="size-4 text-white" />} Delete forever
            </button>
          </div>
        </form>
      </Modal>
    </SettingsSection>
  );
}

export function SettingsPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 p-4 sm:p-7">
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">Manage your organization, its workspaces and your own account</p>
      </div>
      <SettingsLayout sections={SECTIONS} label="Settings sections">
        <GeneralSection />
        <WorkspacesSection />
        <AccountSection />
        <DangerSection />
      </SettingsLayout>
    </div>
  );
}
