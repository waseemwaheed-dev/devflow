import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { AlertTriangle, ArrowUpDown, History, RotateCcw, CalendarDays, Check, CheckCircle2, Copy, FolderKanban, Info, LogOut, Mail, MoreHorizontal, Search, Send, UserMinus, UserPlus, X } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import { keys, useInvitations, useMembers, useRemovedMembers } from '../api/hooks';
import type { Invitation, Member, ProjectAccess, RemovedMember, Role } from '../api/types';
import { useAuth } from '../lib/auth';
import { useOrg } from '../lib/org';
import { toast } from '../lib/toast';
import { confirmDialog } from '../lib/dialog';
import { Avatar, FieldError, Modal, PageLoader, ROLE_LABEL, Spinner } from '../components/ui';
import { ProjectAccessPicker, accessSummary, useAllProjects } from '../components/ProjectAccessPicker';

const ALL_PROJECTS: ProjectAccess = { allProjects: true, projectIds: [] };

const ROLE_HELP: Record<Role, string> = {
  OWNER: 'Full control: projects, members, invites, workspaces and settings.',
  MEMBER: 'Works on tasks: create, edit, move and delete them, comment and upload files.',
};

/** Mirrors the server rule: only Admins invite, change roles and remove people. */
function assignableRoles(actor: Role): Role[] {
  return actor === 'OWNER' ? ['OWNER', 'MEMBER'] : [];
}
const canManageTarget = (actor: Role) => actor === 'OWNER';

const BTN_OUTLINE = 'flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50';
const BTN_DANGER = 'flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-red-700 transition hover:border-red-200 hover:bg-red-50';
const CARD = 'rounded-[14px] border border-slate-200 bg-white';

const copy = (link: string) =>
  navigator.clipboard
    .writeText(link)
    .then(() => toast.success('Link copied'))
    .catch(() => toast.error('Could not copy the link'));

const expiresIn = (date: string) => {
  const days = Math.max(0, Math.ceil((new Date(date).getTime() - Date.now()) / 86_400_000));
  return days <= 1 ? 'expires within a day' : `expires in ${days} days`;
};

const SELECT_ROLE_ORDER: Role[] = ['OWNER', 'MEMBER'];
type Sort = 'name' | 'workload' | 'joined';

/** Invite dialog: email, a role picked from described cards, then the share link. */
interface InvitePrefill {
  email: string;
  role: Role;
  access: ProjectAccess;
}

function InviteDialog({ open, onClose, prefill }: { open: boolean; onClose(): void; prefill?: InvitePrefill | null }) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const roles = assignableRoles(org.role);
  const [role, setRole] = useState<Role>(prefill?.role ?? 'MEMBER');
  const [access, setAccess] = useState<ProjectAccess>(prefill?.access ?? ALL_PROJECTS);
  const [accessInvalid, setAccessInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Invitation | null>(null);
  const { projects } = useAllProjects();

  const reset = () => {
    setSent(null);
    setError(null);
    setRole('MEMBER');
    setAccess(ALL_PROJECTS);
    setAccessInvalid(false);
  };
  const close = () => {
    reset();
    onClose();
  };

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const chosen = role === 'OWNER' ? ALL_PROJECTS : access;
    if (!chosen.allProjects && !chosen.projectIds.length) return setAccessInvalid(true);
    setBusy(true);
    setError(null);
    try {
      const { invitation } = await api<{ invitation: Invitation }>(`/orgs/${org.id}/invitations`, { method: 'POST', body: { email: f.get('email'), role, ...chosen } });
      setSent(invitation);
      qc.invalidateQueries({ queryKey: keys.invitations(org.id) });
      qc.invalidateQueries({ queryKey: keys.removed(org.id) });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title={sent ? 'Invitation sent' : `Invite people to ${org.name}`}>
      {sent ? (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center gap-3 rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden />
            <span>
              <b className="font-semibold">{sent.email}</b> was invited as {ROLE_LABEL[sent.role].toLowerCase()}
              {sent.role === 'MEMBER' && <> with access to <b className="font-semibold">{accessSummary(sent, projects).label.replace(/^All/, 'all')}</b></>}. If they already have an account they'll get a notification.
            </span>
          </div>
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-500">Or share this link (expires in 7 days)</span>
            <div className="flex items-center gap-2 rounded-[10px] border border-slate-200 bg-slate-50 py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-slate-600">{sent.link}</span>
              <button className={BTN_OUTLINE} onClick={() => copy(sent.link)}>
                <Copy className="size-3.5" aria-hidden /> Copy
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button className="h-10 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={reset}>
              Invite another
            </button>
            <button className="h-10 rounded-[10px] bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700" onClick={close}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4 p-5">
          <div>
            <label htmlFor="inv-email" className="mb-1.5 block text-sm font-medium">Email address</label>
            <input id="inv-email" name="email" type="email" required autoFocus defaultValue={prefill?.email} placeholder="name@company.com" className="h-[42px] w-full rounded-[10px] border border-slate-300 px-3 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none" />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Role</legend>
            <div className="flex flex-col gap-2">
              {roles.map((r) => (
                <label key={r} className={`flex cursor-pointer items-start gap-3 rounded-[10px] border px-3.5 py-2.5 transition ${role === r ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/15' : 'border-slate-200 hover:bg-slate-50'}`}>
                  <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-1 accent-indigo-600" />
                  <span>
                    <span className="block text-sm font-semibold">{ROLE_LABEL[r]}</span>
                    <span className="block text-xs text-slate-500">{ROLE_HELP[r]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {role === 'MEMBER' ? (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Project access</legend>
              <ProjectAccessPicker
                value={access}
                invalid={accessInvalid}
                onChange={(v) => {
                  setAccess(v);
                  if (v.allProjects || v.projectIds.length) setAccessInvalid(false);
                }}
              />
            </fieldset>
          ) : (
            <p className="flex items-center gap-2 rounded-[10px] bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              <FolderKanban className="size-4 shrink-0 text-slate-400" aria-hidden /> Admins can open every project.
            </p>
          )}
          <FieldError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="h-10 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={close}>
              Cancel
            </button>
            <button className="flex h-10 items-center gap-2 rounded-[10px] bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy}>
              {busy ? <Spinner className="size-4 text-white" /> : <Send className="size-4" aria-hidden />} Send invite
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Admins change which projects a Member can open. Warns how many open tasks would become unassigned. */
function ProjectAccessDialog({ member, onClose }: { member: Member | null; onClose(): void }) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const [access, setAccess] = useState<ProjectAccess>(ALL_PROJECTS);
  const [invalid, setInvalid] = useState(false);
  const [unassign, setUnassign] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!member) return;
    setAccess({ allProjects: member.allProjects, projectIds: member.projectIds });
    setInvalid(false);
    setError(null);
    setUnassign(0);
  }, [member]);

  // Ask the server how many of their open tasks the change would unassign (nothing is saved).
  const key = `${access.allProjects}|${access.projectIds.join(',')}`;
  useEffect(() => {
    if (!member || access.allProjects || !access.projectIds.length) return setUnassign(0);
    setUnassign(null);
    let live = true;
    const t = setTimeout(() => {
      api<{ unassign: number }>(`/orgs/${org.id}/members/${member.id}/access`, { method: 'PUT', query: { preview: '1' }, body: access })
        .then((r) => live && setUnassign(r.unassign))
        .catch(() => live && setUnassign(0));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [member, org.id, key]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!member) return;
    if (!access.allProjects && !access.projectIds.length) return setInvalid(true);
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ unassigned: number }>(`/orgs/${org.id}/members/${member.id}/access`, { method: 'PUT', body: access });
      qc.invalidateQueries({ queryKey: keys.members(org.id) });
      qc.invalidateQueries({ queryKey: keys.projects(org.id) });
      toast.success('Project access updated', r.unassigned ? `${r.unassigned} open ${r.unassigned === 1 ? 'task was' : 'tasks were'} unassigned.` : undefined);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const name = member?.user.name ?? '';
  return (
    <Modal open={!!member} onClose={onClose} title={`Project access for ${name}`}>
      <form onSubmit={save} className="flex flex-col gap-4 p-5">
        <p className="text-sm text-slate-600">Choose which projects {name} can open. They only see these projects’ boards, tasks, files and activity.</p>
        <ProjectAccessPicker
          value={access}
          invalid={invalid}
          onChange={(v) => {
            setAccess(v);
            if (v.allProjects || v.projectIds.length) setInvalid(false);
          }}
        />
        {unassign === null ? (
          <p className="flex items-center gap-2 text-xs text-slate-500"><Spinner className="size-3.5" /> Checking their open tasks…</p>
        ) : unassign > 0 ? (
          <p className="flex items-start gap-2 rounded-[10px] bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800" role="status">
            <AlertTriangle className="mt-px size-4 shrink-0" aria-hidden />
            <span>
              {unassign} open {unassign === 1 ? 'task' : 'tasks'} assigned to {name} {unassign === 1 ? 'is' : 'are'} in projects they will lose, and will become unassigned.
            </span>
          </p>
        ) : null}
        <FieldError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="h-10 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={onClose}>
            Cancel
          </button>
          <button className="flex h-10 items-center gap-2 rounded-[10px] bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy || unassign === null}>
            {busy && <Spinner className="size-4 text-white" />} Save access
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Remove someone, with an optional note kept in the "Removed" history (Admins only see it). */
function RemoveDialog({ member, onClose, onRemoved }: { member: Member | null; onClose(): void; onRemoved(): void }) {
  const { org } = useOrg();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setNote('');
    setError(null);
  }, [member]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!member) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/orgs/${org.id}/members/${member.id}`, { method: 'DELETE', body: { note: note.trim() || undefined } });
      toast.success(`${member.user.name} was removed`, 'You can find them under the Removed tab.');
      onRemoved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const open = member?.openTaskCount ?? 0;
  return (
    <Modal open={!!member} onClose={() => !busy && onClose()} title={member ? `Remove ${member.user.name} from ${org.name}?` : ''}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <ul className="flex flex-col gap-1.5 rounded-[10px] bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <li>• They lose access to {org.name} right away.</li>
          <li>• {open ? `Their ${open} open ${open === 1 ? 'task becomes' : 'tasks become'} unassigned.` : 'They have no open tasks.'}</li>
          <li>• You can invite them again later from the Removed tab.</li>
        </ul>
        <div>
          <label htmlFor="remove-note" className="mb-1.5 flex items-baseline justify-between text-sm font-medium">
            <span>Note <span className="font-normal text-slate-500">(optional)</span></span>
            <span className={`text-xs font-normal ${note.length > 500 ? 'text-red-700' : 'text-slate-500'}`}>{note.length}/500</span>
          </label>
          <textarea
            id="remove-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Why are they leaving? Only admins can see this."
            className="w-full rounded-[10px] border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none"
          />
        </div>
        <FieldError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} className="h-10 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={onClose}>
            Cancel
          </button>
          <button className="flex h-10 items-center gap-2 rounded-[10px] bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60" disabled={busy}>
            {busy ? <Spinner className="size-4 text-white" /> : <UserMinus className="size-4" aria-hidden />} Remove
          </button>
        </div>
      </form>
    </Modal>
  );
}

const fmtDate = (d: string) => format(new Date(d), 'd MMM yyyy');

/** A history note, clamped to two lines; "Show more" appears only when the text is actually cut off. */
function RemovalNote({ note }: { note: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [note, open]);
  return (
    <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-700">
      <p ref={ref} className={`whitespace-pre-line ${open ? '' : 'line-clamp-2'}`}>{note}</p>
      {long && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 text-xs font-semibold text-indigo-700 hover:underline" aria-expanded={open}>
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

/** "Removed" tab: past members with role, projects, dates, note and Re-invite. */
function RemovedList({ onReinvite }: { onReinvite(r: RemovedMember): void }) {
  const { org } = useOrg();
  const { data, isLoading } = useRemovedMembers(org.id);
  const { projects } = useAllProjects();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  if (isLoading) return <PageLoader />;
  const q = query.trim().toLowerCase();
  const rows = (data ?? [])
    .filter((r) => !q || `${r.name} ${r.email} ${r.note ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : new Date(b.removedAt).getTime() - new Date(a.removedAt).getTime()));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-500 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/15 sm:w-[300px]">
          <Search className="size-4" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or note" aria-label="Search removed members" className="flex-1 border-0 bg-transparent text-slate-900 outline-0 placeholder:text-slate-500" />
          {query && (
            <button onClick={() => setQuery('')} aria-label="Clear search" className="text-slate-400 hover:text-slate-700">
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <label className="ml-auto flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white pl-3 text-[13px] text-slate-500">
          <ArrowUpDown className="size-3.5" aria-hidden />
          <select value={sort} onChange={(e) => setSort(e.target.value as 'recent' | 'name')} aria-label="Sort removed members" className="h-full rounded-lg bg-transparent pr-2 text-slate-800 outline-0">
            <option value="recent">Most recently removed</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      {rows.length ? (
        <ul className={`${CARD} overflow-hidden`}>
          {rows.map((r) => {
            const access = accessSummary({ allProjects: r.allProjects, projectIds: r.projectIds.filter((id) => projects.some((p) => p.id === id)) }, projects);
            const blocked = r.memberAgain ? 'Already a member again' : r.pendingInvite ? 'An invitation is already pending' : r.accountDeleted && !r.email ? 'Their account was deleted' : null;
            return (
              <li key={r.id} className="flex flex-wrap items-start gap-3.5 border-b border-slate-100 px-5 py-4 last:border-0">
                <span className="opacity-90"><Avatar user={{ name: r.name, avatarUrl: r.avatarUrl }} /></span>
                <div className="min-w-[240px] flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {r.name}
                    {r.kind === 'LEFT' && <span className="rounded-full bg-amber-50 px-2 py-px text-[11px] font-semibold text-amber-800">Left on their own</span>}
                    {r.rejoinedAt && <span className="rounded-full bg-green-50 px-2 py-px text-[11px] font-semibold text-green-700">Rejoined on {fmtDate(r.rejoinedAt)}</span>}
                  </p>
                  <p className="truncate text-[13px] text-slate-500">{r.email || 'Account deleted'}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className={`rounded-full px-2 py-px font-medium ${ROLE_PILL[r.role]}`}>{ROLE_LABEL[r.role]}</span>
                    <span className="flex items-center gap-1" title={`Project access: ${access.title}`}><FolderKanban className="size-3.5" aria-hidden /> {access.label}</span>
                    <span className="flex items-center gap-1">
                      <CalendarDays className="size-3.5" aria-hidden />
                      {r.joinedAt ? `Joined ${fmtDate(r.joinedAt)} · ` : ''}
                      {r.kind === 'LEFT' ? `Left ${fmtDate(r.removedAt)}` : `Removed ${fmtDate(r.removedAt)}${r.removedByName ? ` by ${r.removedByName}` : ''}`}
                    </span>
                  </p>
                  {r.note && <RemovalNote note={r.note} />}
                </div>
                <span title={blocked ?? undefined}>
                  <button className={`${BTN_OUTLINE} disabled:cursor-not-allowed disabled:opacity-50`} disabled={!!blocked} onClick={() => onReinvite(r)} aria-label={`Re-invite ${r.name}`}>
                    <RotateCcw className="size-3.5" aria-hidden /> Re-invite
                  </button>
                  {blocked && <span className="mt-1 block text-right text-[11px] text-slate-500">{blocked}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={`${CARD} flex flex-col items-center gap-3 px-5 py-14 text-center`}>
          <span className="flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><History className="size-5" aria-hidden /></span>
          <div>
            <p className="text-sm font-semibold">{q ? 'No one matches your search' : 'No removed members'}</p>
            <p className="mt-0.5 text-[13px] text-slate-500">{q ? 'Try a different name or email.' : 'People you remove, or who leave, will be listed here.'}</p>
          </div>
        </div>
      )}
    </>
  );
}

/** "⋯" menu on a member card: change role, project access, remove or leave. */
function MemberMenu({ name, role, roles, self, onRole, onAccess, onRemove }: { name: string; role: Role; roles: Role[]; self: boolean; onRole(r: Role): void; onAccess?: () => void; onRemove(): void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${name}`} className="flex size-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <div role="menu" className="absolute top-9 right-0 z-20 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {roles.length > 0 && (
            <>
              <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Change role</p>
              {roles.map((r) => (
                <button key={r} role="menuitemradio" aria-checked={r === role} onClick={() => { setOpen(false); if (r !== role) onRole(r); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50">
                  <Check className={`size-4 ${r === role ? 'text-indigo-600' : 'invisible'}`} aria-hidden />
                  {ROLE_LABEL[r]}
                </button>
              ))}
              <div className="my-1 border-t border-slate-100" />
            </>
          )}
          {onAccess && (
            <>
              <button role="menuitem" onClick={() => { setOpen(false); onAccess(); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50">
                <FolderKanban className="size-4 text-slate-500" aria-hidden /> Project access…
              </button>
              <div className="my-1 border-t border-slate-100" />
            </>
          )}
          <button role="menuitem" onClick={() => { setOpen(false); onRemove(); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-red-700 hover:bg-red-50">
            {self ? <LogOut className="size-4" aria-hidden /> : <UserMinus className="size-4" aria-hidden />}
            {self ? 'Leave organization' : 'Remove from organization'}
          </button>
        </div>
      )}
    </div>
  );
}

const ROLE_PILL: Record<Role, string> = {
  OWNER: 'bg-violet-50 text-violet-700',
  MEMBER: 'bg-slate-100 text-slate-700',
};

function workload(open: number) {
  if (open === 0) return { label: 'Free', bar: 'bg-slate-300', text: 'text-slate-500' };
  if (open <= 5) return { label: 'Light', bar: 'bg-green-500', text: 'text-green-700' };
  if (open <= 9) return { label: 'Busy', bar: 'bg-amber-500', text: 'text-amber-700' };
  return { label: 'Heavy', bar: 'bg-red-500', text: 'text-red-700' };
}

export function MembersPage() {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canInvite = can('member:invite');
  const { data: members, isLoading } = useMembers(org.id);
  const { data: invitations } = useInvitations(org.id, canInvite);
  const [tab, setTab] = useState<'members' | 'invites' | 'removed'>('members');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | 'ALL'>('ALL');
  const [sort, setSort] = useState<Sort>('name');
  const [inviting, setInviting] = useState(false);
  const [editingAccess, setEditingAccess] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [prefill, setPrefill] = useState<InvitePrefill | null>(null);
  const [showRoles, setShowRoles] = useState(false);
  const canManage = can('member:manage');
  const { projects } = useAllProjects();
  const { data: removed } = useRemovedMembers(org.id, canManage);

  const refresh = () => qc.invalidateQueries({ queryKey: keys.members(org.id) });

  async function changeRole(memberId: string, role: Role) {
    try {
      await api(`/orgs/${org.id}/members/${memberId}`, { method: 'PATCH', body: { role } });
      refresh();
      qc.invalidateQueries({ queryKey: keys.org(org.slug) });
      toast.success('Role updated');
    } catch (err) {
      toast.error('Could not change role', errorMessage(err));
    }
  }

  /** Leaving: a plain confirm. Removing someone else uses RemoveDialog (with the optional note). */
  async function remove(memberId: string, _name: string, self: boolean) {
    if (!self) {
      const m = members?.find((x) => x.id === memberId);
      if (m) setRemoving(m);
      return;
    }
    const ok = await confirmDialog({ title: `Leave ${org.name}?`, message: 'You will lose access to its projects until someone invites you again.', confirmLabel: 'Leave organization', danger: true });
    if (!ok) return;
    try {
      await api(`/orgs/${org.id}/members/${memberId}`, { method: 'DELETE' });
      if (self) {
        await qc.invalidateQueries({ queryKey: keys.orgs });
        navigate('/');
      } else refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function revoke(id: string) {
    try {
      await api(`/orgs/${org.id}/invitations/${id}`, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: keys.invitations(org.id) });
      toast.success('Invitation revoked');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (isLoading) return <PageLoader />;
  const all = members ?? [];
  const me = all.find((m) => m.userId === user?.id);
  const pending = invitations ?? [];
  const openTotal = all.reduce((n, m) => n + (m.openTaskCount ?? 0), 0);
  const maxOpen = Math.max(1, ...all.map((m) => m.openTaskCount ?? 0));
  const roleCounts = SELECT_ROLE_ORDER.map((r) => [r, all.filter((m) => m.role === r).length] as const).filter(([, n]) => n > 0);
  const q = query.trim().toLowerCase();
  const shown = all
    .filter((m) => roleFilter === 'ALL' || m.role === roleFilter)
    .filter((m) => !q || `${m.user.name} ${m.user.email}`.toLowerCase().includes(q))
    .sort((a, b) =>
      sort === 'workload'
        ? (b.openTaskCount ?? 0) - (a.openTaskCount ?? 0)
        : sort === 'joined'
          ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          : a.user.name.localeCompare(b.user.name),
    );
  const chip = (active: boolean) =>
    `flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition ${active ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`;
  const count = (active: boolean) => `rounded-full px-1.5 text-[11px] ${active ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`;

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 p-4 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Members</h1>
          <p className="mt-1 text-sm text-slate-500">
            {all.length} {all.length === 1 ? 'person' : 'people'} in {org.name} · {openTotal} open tasks
            {canInvite && pending.length > 0 && ` · ${pending.length} pending ${pending.length === 1 ? 'invite' : 'invites'}`}
          </p>
        </div>
        {!canManage && me && (
          <button onClick={() => remove(me.id, me.user.name, true)} className="flex h-10 items-center gap-2 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-semibold text-red-700 transition hover:border-red-200 hover:bg-red-50">
            <LogOut className="size-4" aria-hidden /> Leave organization
          </button>
        )}
        {canInvite && (
          <button onClick={() => setInviting(true)} className="flex h-10 items-center gap-2 rounded-[10px] bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700">
            <UserPlus className="size-4" aria-hidden /> Invite people
          </button>
        )}
      </div>

      {canInvite && (
        <div role="tablist" aria-label="Members sections" className="flex gap-6 border-b border-slate-200">
          {([['members', 'Members', all.length], ['invites', 'Pending invites', pending.length], ...(canManage ? [['removed', 'Removed', removed?.length ?? 0] as const] : [])] as const).map(([id, label, n]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`-mb-px flex items-center gap-2 border-b-2 pb-2.5 text-sm font-medium transition ${tab === id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              {label}
              <span className={`rounded-full px-2 py-0.5 text-xs ${tab === id ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{n}</span>
            </button>
          ))}
        </div>
      )}

      {tab === 'removed' && canManage ? (
        <RemovedList
          onReinvite={(r) => {
            // Old project list, minus projects deleted since; empty means all projects.
            const ids = r.projectIds.filter((id) => projects.some((p) => p.id === id));
            setPrefill({ email: r.email, role: r.role, access: r.allProjects || !ids.length ? ALL_PROJECTS : { allProjects: false, projectIds: ids } });
            setInviting(true);
          }}
        />
      ) : tab === 'members' ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-500 focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/15 sm:w-[260px]">
              <Search className="size-4" aria-hidden />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or email" aria-label="Search people" className="flex-1 border-0 bg-transparent text-slate-900 outline-0 placeholder:text-slate-500" />
              {query && (
                <button onClick={() => setQuery('')} aria-label="Clear search" className="text-slate-400 hover:text-slate-700">
                  <X className="size-3.5" />
                </button>
              )}
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by role">
              <button className={chip(roleFilter === 'ALL')} aria-pressed={roleFilter === 'ALL'} onClick={() => setRoleFilter('ALL')}>
                All <span className={count(roleFilter === 'ALL')}>{all.length}</span>
              </button>
              {roleCounts.map(([r, n]) => (
                <button key={r} className={chip(roleFilter === r)} aria-pressed={roleFilter === r} onClick={() => setRoleFilter(roleFilter === r ? 'ALL' : r)}>
                  {ROLE_LABEL[r]} <span className={count(roleFilter === r)}>{n}</span>
                </button>
              ))}
            </div>
            <div className="relative ml-auto flex items-center gap-2">
              <button onClick={() => setShowRoles((v) => !v)} aria-expanded={showRoles} className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100">
                <Info className="size-4" aria-hidden /> Roles
              </button>
              <label className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white pl-3 text-[13px] text-slate-500">
                <ArrowUpDown className="size-3.5" aria-hidden />
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort members" className="h-full rounded-lg bg-transparent pr-2 text-slate-800 outline-0">
                  <option value="name">Name</option>
                  <option value="workload">Most open tasks</option>
                  <option value="joined">Recently joined</option>
                </select>
              </label>
              {showRoles && (
                <div className="absolute top-11 right-0 z-20 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
                  <p className="mb-2.5 text-sm font-semibold">What each role can do</p>
                  <dl className="flex flex-col gap-2.5 text-[13px]">
                    {SELECT_ROLE_ORDER.map((r) => (
                      <div key={r} className="flex items-start gap-2.5">
                        <dt className={`w-16 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-medium ${ROLE_PILL[r]}`}>{ROLE_LABEL[r]}</dt>
                        <dd className="text-slate-600">{ROLE_HELP[r]}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          </div>

          {shown.length ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((m) => {
                const self = m.userId === user?.id;
                const manageable = can('member:manage') && !self && canManageTarget(org.role);
                const open = m.openTaskCount ?? 0;
                const w = workload(open);
                return (
                  <li key={m.id} className={`${CARD} flex flex-col p-5 transition hover:border-slate-300 hover:shadow-sm`}>
                    <div className="flex items-start gap-3.5">
                      <span className="[&>*]:size-12! [&>*]:text-base!"><Avatar user={m.user} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
                          <span className="truncate">{m.user.name}</span>
                          {self && <span className="rounded-full bg-indigo-600 px-1.5 py-px text-[10px] font-semibold text-white">YOU</span>}
                        </p>
                        <a href={`mailto:${m.user.email}`} className="block truncate text-[13px] text-slate-500 hover:text-indigo-700" title={m.user.email}>
                          {m.user.email}
                        </a>
                      </div>
                      {/* Members get a read-only list; they leave with the button in the header. */}
                      {(manageable || (self && canManage)) && (
                        <MemberMenu
                          name={m.user.name}
                          role={m.role}
                          roles={manageable ? [...new Set([m.role, ...assignableRoles(org.role)])].sort((a, b) => SELECT_ROLE_ORDER.indexOf(a) - SELECT_ROLE_ORDER.indexOf(b)) : []}
                          self={self}
                          onRole={(r) => changeRole(m.id, r)}
                          onAccess={manageable && m.role === 'MEMBER' ? () => setEditingAccess(m) : undefined}
                          onRemove={() => remove(m.id, m.user.name, self)}
                        />
                      )}
                    </div>

                    <div className="mt-4">
                      <div className="flex items-baseline justify-between text-[13px]">
                        <span className="text-slate-600">{open ? `${open} open ${open === 1 ? 'task' : 'tasks'}` : 'No open tasks'}</span>
                        <span className={`text-xs font-semibold ${w.text}`}>{w.label}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-slate-100" role="meter" aria-label={`Workload of ${m.user.name}`} aria-valuemin={0} aria-valuemax={maxOpen} aria-valuenow={open}>
                        <div className={`h-1.5 rounded-full ${w.bar}`} style={{ width: `${Math.max(open ? 6 : 0, (open / maxOpen) * 100)}%` }} />
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${ROLE_PILL[m.role]}`}>{ROLE_LABEL[m.role]}</span>
                        {canManage && (() => {
                          const s = accessSummary(m, projects);
                          return (
                            <span className="flex min-w-0 items-center gap-1 text-xs text-slate-500" title={`Project access: ${s.title}`}>
                              <FolderKanban className="size-3.5 shrink-0" aria-hidden />
                              <span className="truncate">{s.label}</span>
                            </span>
                          );
                        })()}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                        <CalendarDays className="size-3.5" aria-hidden /> Joined {format(new Date(m.createdAt), 'MMM d, yyyy')}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className={`${CARD} flex flex-col items-center gap-2 px-5 py-14 text-center`}>
              <Search className="size-6 text-slate-400" aria-hidden />
              <p className="text-sm font-medium">No one matches your filters</p>
              <button className="text-sm font-semibold text-indigo-700 hover:underline" onClick={() => { setQuery(''); setRoleFilter('ALL'); }}>
                Clear filters
              </button>
            </div>
          )}
        </>
      ) : (
        pending.length ? (
          <ul className={`${CARD} overflow-hidden`}>
            {pending.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3.5 border-b border-slate-100 px-5 py-4 last:border-0">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500" aria-hidden>
                  <Mail className="size-4" />
                </span>
                <span className="min-w-[200px] flex-1">
                  <span className="block truncate text-sm font-semibold">{i.email}</span>
                  <span className="block text-xs text-slate-500">
                    Invited by {i.invitedBy.name} · {expiresIn(i.expiresAt)}
                  </span>
                </span>
                <span className="flex items-center gap-1 text-xs text-slate-500" title={`Project access: ${accessSummary(i, projects).title}`}>
                  <FolderKanban className="size-3.5" aria-hidden /> {accessSummary(i, projects).label}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${ROLE_PILL[i.role]}`}>{ROLE_LABEL[i.role]}</span>
                <button className={BTN_OUTLINE} onClick={() => copy(i.link)}>
                  <Copy className="size-3.5" aria-hidden /> Copy link
                </button>
                <button className={BTN_DANGER} aria-label={`Revoke invite for ${i.email}`} onClick={() => revoke(i.id)}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className={`${CARD} flex flex-col items-center gap-3 px-5 py-14 text-center`}>
            <span className="flex size-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-600"><Mail className="size-5" aria-hidden /></span>
            <div>
              <p className="text-sm font-semibold">No pending invitations</p>
              <p className="mt-0.5 text-[13px] text-slate-500">Invite teammates by email or share a link.</p>
            </div>
            <button onClick={() => setInviting(true)} className="flex h-9 items-center gap-2 rounded-[10px] bg-indigo-600 px-3.5 text-sm font-semibold text-white hover:bg-indigo-700">
              <UserPlus className="size-4" aria-hidden /> Invite people
            </button>
          </div>
        )
      )}

      {canInvite && (
        <InviteDialog
          key={prefill ? `re-${prefill.email}` : 'new'}
          open={inviting}
          prefill={prefill}
          onClose={() => {
            setInviting(false);
            setPrefill(null);
          }}
        />
      )}
      {canManage && (
        <RemoveDialog
          member={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            refresh();
            qc.invalidateQueries({ queryKey: keys.removed(org.id) });
          }}
        />
      )}
      {canManage && <ProjectAccessDialog member={editingAccess} onClose={() => setEditingAccess(null)} />}
    </div>
  );
}
