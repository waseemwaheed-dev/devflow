import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Building2, House, LogOut, MailX } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import { keys, useCreateOrg, useOrgs } from '../api/hooks';
import type { Role } from '../api/types';
import { useAuth } from '../lib/auth';
import { Avatar, FieldError, PageLoader, ROLE_LABEL, Spinner, timeAgo } from '../components/ui';
import { orgSlug } from '../lib/slug';

/** `/` — send the user to their first organization, or to onboarding if they have none. */
export function HomeRedirect() {
  const { data, isLoading } = useOrgs();
  if (isLoading) return <PageLoader />;
  if (!data?.length) return <Navigate to="/onboarding" replace />;
  return <Navigate to={`/o/${data[0].slug}`} replace />;
}

export interface MyInvitation {
  token: string;
  role: Role;
  createdAt: string;
  invitedBy: { name: string; avatarUrl: string | null };
  org: { id: string; name: string; slug: string };
}

export const myInvitesKey = ['myInvitations'] as const;

/** Pending invitations addressed to the signed-in user. */
export const useMyInvitations = () =>
  useQuery({ queryKey: myInvitesKey, queryFn: () => api<{ invitations: MyInvitation[] }>('/invitations').then((r) => r.invitations) });

/** Accept / decline an invitation by token, then refresh the org list. */
export function useInviteActions() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(token: string, action: 'accept' | 'decline') {
    setPending(`${token}:${action}`);
    setError(null);
    try {
      if (action === 'accept') {
        const { organization } = await api<{ organization: { slug: string } }>(`/invitations/${token}/accept`, { method: 'POST' });
        await qc.invalidateQueries({ queryKey: keys.orgs });
        qc.invalidateQueries({ queryKey: myInvitesKey });
        navigate(`/o/${organization.slug}`);
      } else {
        await api(`/invitations/${token}/decline`, { method: 'POST' });
        await qc.invalidateQueries({ queryKey: myInvitesKey });
      }
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setPending(null);
    }
  }
  return { run, pending, error };
}

// Before anything is typed, show a friendly placeholder instead of the server's "org" fallback.
const previewSlug = (name: string) => (name.trim() ? orgSlug(name) : 'your-organization');

export const OrgInitial = ({ name, className }: { name: string; className: string }) => (
  <span className={`flex flex-none items-center justify-center bg-indigo-600 font-bold text-white ${className}`}>{name.trim()[0]?.toUpperCase()}</span>
);

/** `/onboarding`: the Home screen for people with no organization (or creating another). */
export function OnboardingPage() {
  const { user, logout } = useAuth();
  const create = useCreateOrg();
  const navigate = useNavigate();
  const { data: orgs } = useOrgs();
  const { data: invites = [] } = useMyInvitations();
  const { run, pending, error: inviteError } = useInviteActions();
  const [name, setName] = useState('');
  const first = invites[0];

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const org = await create.mutateAsync(name.trim());
    navigate(`/o/${org.slug}`);
  }

  const inviteButtons = (token: string, size: string) => (
    <>
      <button onClick={() => run(token, 'accept')} disabled={!!pending} className={`flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60 ${size}`}>
        {pending === `${token}:accept` && <Spinner className="size-3.5 text-white" />} Accept
      </button>
      <button onClick={() => run(token, 'decline')} disabled={!!pending} className={`flex items-center gap-1.5 rounded-lg border bg-white px-4 font-semibold transition hover:bg-slate-50 disabled:opacity-60 ${size}`}>
        {pending === `${token}:decline` && <Spinner className="size-3.5" />} Decline
      </button>
    </>
  );

  return (
    <div className="flex min-h-full flex-wrap bg-slate-50 text-slate-900">
      <nav aria-label="Main" className="flex max-w-full flex-[1_1_240px] flex-col gap-5 border-r border-slate-200 bg-white px-3 py-3.5 md:max-w-[240px]">
        <div className="flex items-center gap-2.5 p-2 text-base font-bold">
          <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-sm text-white">D</span>DevFlow
        </div>
        <div className="flex flex-col gap-0.5 text-sm">
          <span aria-current="page" className="flex h-9 items-center gap-2.5 rounded-lg bg-indigo-50 px-2.5 font-semibold text-indigo-700">
            <House className="size-4" aria-hidden /> Home
          </span>
          {!!orgs?.length && (
            <Link to="/" className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-slate-600 hover:bg-slate-100">
              <ArrowLeft className="size-4" aria-hidden /> My organizations
            </Link>
          )}
        </div>
      </nav>

      <div className="flex min-w-0 flex-[999_1_560px] flex-col">
        <header className="flex h-[60px] items-center justify-end gap-3 border-b border-slate-200 bg-white px-7">
          <span className="hidden text-sm text-slate-500 sm:inline">{user?.email}</span>
          <Avatar user={user} />
          <button onClick={logout} className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-slate-600 hover:bg-slate-100">
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </header>

        {first && (
          <div role="status" className="flex flex-wrap items-center gap-3 border-b border-indigo-100 bg-indigo-50 px-7 py-3">
            <Avatar user={first.invitedBy} />
            <p className="m-0 min-w-[220px] flex-1 text-sm text-indigo-950">
              <b className="font-semibold">{first.invitedBy.name}</b> invited you to join <b className="font-semibold">{first.org.name}</b>
            </p>
            <div className="flex gap-3 text-[13px] [&>button:last-child]:border-indigo-200 [&>button:last-child]:text-indigo-800">{inviteButtons(first.token, 'h-[34px]')}</div>
          </div>
        )}

        <main className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-7 py-9">
          <div>
            <h1 className="text-[26px] font-bold tracking-tight">
              {orgs?.length ? 'Create another organization' : `Let's set up your workspace, ${user?.name.split(' ')[0]}`}
            </h1>
            <p className="mt-1.5 text-[15px] text-slate-500">
              {invites.length
                ? 'Create an organization to start adding projects and tasks, or join the team that invited you.'
                : 'Create an organization to start adding projects and tasks. Waiting for an invite? Open the link you were sent.'}
            </p>
          </div>

          <section className="flex flex-wrap gap-[18px] rounded-[14px] border border-slate-200 bg-white p-6">
            <span className="flex size-12 flex-none items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Building2 className="size-6" aria-hidden />
            </span>
            <div className="min-w-[260px] flex-1">
              <h2 className="text-lg font-semibold">Create your organization</h2>
              <p className="mt-1 text-sm text-slate-500">Your organization holds your projects, tasks and team. You can invite people once it's created.</p>
              <form onSubmit={onSubmit} className="mt-[18px] flex flex-wrap gap-2.5">
                <label htmlFor="org-name" className="sr-only">Organization name</label>
                <input
                  id="org-name"
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={60}
                  placeholder="Organization name, e.g. Acme Inc"
                  autoFocus
                  className="h-11 min-w-[220px] flex-1 rounded-[10px] border border-slate-300 px-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15"
                />
                <button disabled={create.isPending} className="flex h-11 items-center gap-2 rounded-[10px] bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60">
                  {create.isPending && <Spinner className="size-4 text-white" />} Create
                </button>
              </form>
              <p className="mt-2 text-xs text-slate-500">
                Address: <span className="font-mono text-slate-700" data-testid="org-address">{location.host}/o/{previewSlug(name)}</span>
                <span className="text-slate-400"> · a short code is added if it’s taken</span>
              </p>
              <FieldError message={create.error ? errorMessage(create.error) : null} />
            </div>
          </section>

          {invites.length > 0 && (
            <section className="overflow-hidden rounded-[14px] border border-slate-200 bg-white">
              <h2 className="border-b border-slate-100 px-5 py-3.5 text-sm font-semibold">
                Invitations <span className="ml-1 rounded-full bg-indigo-600 px-[7px] py-px text-[11px] text-white">{invites.length}</span>
              </h2>
              {invites.map((inv) => (
                <div key={inv.token} className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4 last:border-0">
                  <OrgInitial name={inv.org.name} className="size-10 rounded-[10px]" />
                  <div className="min-w-[180px] flex-1">
                    <p className="text-sm font-semibold">{inv.org.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {inv.invitedBy.name} invited you as {ROLE_LABEL[inv.role].toLowerCase()} · {timeAgo(inv.createdAt)}
                    </p>
                  </div>
                  <div className="flex gap-3 text-[13px] [&>button:last-child]:border-slate-200 [&>button:last-child]:text-slate-700">{inviteButtons(inv.token, 'h-[38px]')}</div>
                </div>
              ))}
              {inviteError && <div className="px-5 pb-4"><FieldError message={inviteError} /></div>}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

export interface InvitePreview {
  email: string;
  role: Role;
  expiresAt: string;
  invitedBy: { name: string; avatarUrl: string | null };
  org: { id: string; name: string; slug: string };
  stats: { projects: number; people: number };
  /** Which projects they'll get: all, or the names of the chosen ones. */
  access?: { allProjects: boolean; projects: string[] };
}

/** Public preview of an invitation (org, inviter, and the address it was sent to). Shared with the
 *  sign-up and sign-in pages, which use it when they were opened from an invite link. */
export function useInvitePreview(token: string | null) {
  return useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<{ invitation: InvitePreview }>(`/invitations/${token}`).then((r) => r.invitation),
    enabled: !!token,
    retry: false,
  });
}

function InviteFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-7 bg-slate-100 px-5 py-12 text-slate-900">
      <div className="flex items-center gap-2.5 text-[17px] font-bold">
        <span className="flex size-8 items-center justify-center rounded-[9px] bg-indigo-600 text-sm text-white">D</span>DevFlow
      </div>
      <main className="w-full max-w-[420px] rounded-[18px] border border-slate-200 bg-white px-8 py-9 text-center">{children}</main>
    </div>
  );
}

const BTN_PRIMARY = 'flex h-[46px] w-full items-center justify-center gap-2 rounded-[10px] bg-indigo-600 text-[15px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60';
const BTN_SECONDARY = 'flex h-[46px] w-full items-center justify-center gap-2 rounded-[10px] border border-slate-300 bg-white text-[15px] font-semibold text-slate-900 transition hover:bg-slate-50 disabled:opacity-60';

/** `/invite/:token`: public, so people without an account can see the invite before signing up. */
export function InvitePage() {
  const { token = '' } = useParams();
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const { run, pending, error } = useInviteActions();
  const { data, isLoading, isError } = useInvitePreview(token);

  if (isLoading || loading) return <PageLoader />;
  if (isError || !data) {
    return (
      <InviteFrame>
        <MailX className="mx-auto size-8 text-slate-400" aria-hidden />
        <h1 className="mt-3 text-lg font-semibold">Invitation not found</h1>
        <p className="mt-1 text-sm text-slate-500">It may have expired or already been used. Ask for a new invite.</p>
        <Link to="/" className={`${BTN_SECONDARY} mt-6`}>Go home</Link>
      </InviteFrame>
    );
  }

  const next = `?next=${encodeURIComponent(`/invite/${token}`)}`;
  const wrongAccount = user && user.email.toLowerCase() !== data.email;
  const days = Math.max(1, Math.ceil((new Date(data.expiresAt).getTime() - Date.now()) / 86_400_000));

  return (
    <InviteFrame>
      <div className="relative mx-auto size-[72px]">
        <OrgInitial name={data.org.name} className="size-[72px] rounded-[18px] text-3xl" />
        <span className="absolute -bottom-2 -right-2 flex rounded-full">
          <Avatar user={data.invitedBy} />
        </span>
      </div>
      <p className="mt-6 text-[15px] text-slate-500">{data.invitedBy.name} invited you to join</p>
      <h1 className="mt-1 text-[26px] font-bold tracking-tight">{data.org.name}</h1>
      <p className="mt-2.5 text-sm leading-normal text-slate-500">
        Work on projects and tasks together with the team as {ROLE_LABEL[data.role].toLowerCase()}.
      </p>
      <div className="mt-[22px] flex justify-center gap-[18px] text-[13px] text-slate-600">
        <span><b className="font-bold text-slate-900">{data.stats.projects}</b> {data.stats.projects === 1 ? 'project' : 'projects'}</span>
        <span><b className="font-bold text-slate-900">{data.stats.people}</b> {data.stats.people === 1 ? 'person' : 'people'}</span>
      </div>
      {data.role === 'MEMBER' && data.access && (
        <p className="mx-auto mt-4 max-w-sm rounded-[10px] bg-slate-50 px-3.5 py-2.5 text-[13px] text-slate-600">
          {data.access.allProjects ? (
            <>You’ll have access to <b className="font-semibold text-slate-800">all projects</b>.</>
          ) : (
            <>You’ll have access to <b className="font-semibold text-slate-800">{data.access.projects.join(', ')}</b>.</>
          )}
        </p>
      )}

      {!user ? (
        <div className="mt-7 flex flex-col gap-2.5">
          <Link to={`/register${next}`} className={BTN_PRIMARY}>Create an account to join</Link>
          <Link to={`/login${next}`} className={BTN_SECONDARY}>I already have an account</Link>
        </div>
      ) : wrongAccount ? (
        <div className="mt-7 flex flex-col gap-3">
          <p className="rounded-[10px] bg-slate-50 px-3 py-2.5 text-[13px] text-slate-600">
            This invitation was sent to a different email address. You're signed in as <span className="font-medium text-slate-800">{user.email}</span>.
          </p>
          <button className={BTN_PRIMARY} onClick={() => logout().then(() => navigate(`/login${next}`))}>Sign out and continue</button>
        </div>
      ) : (
        <div className="mt-7 flex gap-2.5">
          <button className={BTN_PRIMARY} disabled={!!pending} onClick={() => run(token, 'accept')}>
            {pending?.endsWith(':accept') && <Spinner className="size-4 text-white" />} Accept and join
          </button>
          <button
            className={BTN_SECONDARY}
            disabled={!!pending}
            onClick={() => run(token, 'decline').then((ok) => ok && navigate('/', { replace: true }))}
          >
            {pending?.endsWith(':decline') && <Spinner className="size-4" />} Decline
          </button>
        </div>
      )}
      <FieldError message={error} />
      <p className="mt-[18px] text-xs text-slate-500">This invitation expires in {days} {days === 1 ? 'day' : 'days'}.</p>
    </InviteFrame>
  );
}
