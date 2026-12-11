import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Activity, Bell, ChevronDown, FolderKanban, LayoutDashboard, LogOut, Menu, Plus, Settings, UserRound, Users, X } from 'lucide-react';
import { keys, useNotifications, useOrgBySlug, useOrgs, useProjects } from '../api/hooks';
import { useMyInvitations } from '../pages/OnboardingPages';
import { useAuth } from '../lib/auth';
import { OrgProvider } from '../lib/org';
import { useRoom, useSocketEvent } from '../lib/socket';
import { toast } from '../lib/toast';
import { NotificationBell } from './NotificationBell';
import { Avatar, PageLoader, RoleBadge } from './ui';
import type { Organization } from '../api/types';

function OrgSwitcher({ current }: { current: Organization }) {
  const [open, setOpen] = useState(false);
  const { data: orgs } = useOrgs();
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-[10px] bg-slate-50 p-2 text-left transition hover:bg-slate-100"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">{current.name[0]?.toUpperCase()}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{current.name}</span>
          <span className="block text-xs text-slate-500">Organization</span>
        </span>
        <ChevronDown className={clsx('size-4 text-slate-500 transition', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="card absolute inset-x-0 z-30 mt-1 p-1 shadow-lg" onMouseLeave={() => setOpen(false)}>
          {orgs?.map((o) => (
            <Link key={o.id} to={`/o/${o.slug}`} onClick={() => setOpen(false)} className={clsx('flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-slate-100', o.id === current.id && 'font-medium')}>
              <span className="truncate">{o.name}</span>
              <RoleBadge role={o.role} />
            </Link>
          ))}
          <Link to="/onboarding" className="mt-1 flex items-center gap-2 rounded-md border-t border-slate-100 px-2 py-1.5 text-sm text-indigo-600 hover:bg-slate-100">
            <Plus className="size-4" /> New organization
          </Link>
        </div>
      )}
    </div>
  );
}

function Sidebar({ org, onNavigate }: { org: Organization; onNavigate(): void }) {
  const { data: projects } = useProjects(org.id);
  const { data: notifications } = useNotifications();
  const { data: invites } = useMyInvitations();
  const unread = (notifications?.unreadCount ?? 0) + (invites?.length ?? 0);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const base = `/o/${org.slug}`;
  const nav = [
    { to: base, label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: `${base}/projects`, label: 'Projects', icon: FolderKanban, end: true },
    { to: `${base}/members`, label: 'Members', icon: Users },
    { to: `${base}/activity`, label: 'Activity', icon: Activity },
    { to: `${base}/notifications`, label: 'Notifications', icon: Bell, badge: unread },
    { to: `${base}/settings`, label: 'Settings', icon: Settings },
  ];
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    clsx('flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition', isActive ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-600 hover:bg-slate-100');

  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-[22px] px-3 py-3.5 text-slate-900" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate()}>
      <OrgSwitcher current={org} />
      <div className="flex flex-col gap-0.5">
        {nav.map(({ to, label, icon: Icon, end, badge }) => (
          <NavLink key={to} to={to} end={end} className={linkCls}>
            <Icon className="size-4" aria-hidden /> <span className="flex-1">{label}</span>
            {!!badge && (
              <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-indigo-600 px-[5px] text-[11px] font-bold text-white" aria-label={`${badge} new`}>
                {badge > 99 ? '99+' : badge}
              </span>
            )}
          </NavLink>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Projects</p>
        <div className="flex flex-col gap-0.5">
          {projects?.map((p) => (
            <NavLink key={p.id} to={`${base}/projects/${p.id}`} className={({ isActive }) => clsx('flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-sm transition', isActive ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-600 hover:bg-slate-100')}>
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
              <span className="truncate">{p.name}</span>
            </NavLink>
          ))}
          {projects?.length === 0 && <p className="px-2.5 text-sm text-slate-500">No projects yet</p>}
        </div>
      </div>
      {user && (
        <div className="flex items-center gap-1 rounded-[10px] border border-slate-200 p-1">
          <NavLink to={`${base}/profile`} title="Profile & theme" className={({ isActive }) => clsx('flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 transition hover:bg-slate-50', isActive && 'bg-indigo-50')}>
            <Avatar user={user} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{user.name}</span>
              <span className="block truncate text-xs text-slate-500">{user.email}</span>
            </span>
          </NavLink>
          <button
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            aria-label="Sign out"
            title="Sign out"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      )}
    </nav>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const { slug } = useParams();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg p-1 hover:bg-slate-100" aria-label="Account menu">
        <Avatar user={user} size="sm" />
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 w-56 p-1 shadow-lg" onMouseLeave={() => setOpen(false)}>
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          {slug && (
            <Link to={`/o/${slug}/profile`} onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
              <UserRound className="size-4" /> Profile &amp; theme
            </Link>
          )}
          <button
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function OrgLayout() {
  const { slug = '' } = useParams();
  const { data, isLoading, error } = useOrgBySlug(slug);
  const [mobileOpen, setMobileOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const orgId = data?.organization.id;

  useRoom('org', orgId);
  useSocketEvent('project:changed', () => orgId && qc.invalidateQueries({ queryKey: keys.projects(orgId) }));
  useSocketEvent('workspace:changed', () => orgId && qc.invalidateQueries({ queryKey: keys.workspaces(orgId) }));
  useSocketEvent('member:updated', () => {
    if (!orgId) return;
    qc.invalidateQueries({ queryKey: keys.members(orgId) });
    qc.invalidateQueries({ queryKey: keys.org(slug) }); // our own role may have changed
  });
  // An Admin changed our role or project access: reload everything for this org (projects, boards,
  // tasks, activity). A board we can no longer open then returns 404 and sends us to Projects.
  useSocketEvent<{ orgId: string }>('access:changed', (p) => {
    if (p.orgId !== orgId) return;
    qc.invalidateQueries();
    toast.info('Your project access changed');
  });
  // Joining or leaving also changes the Removed history ("Rejoined", new rows) and pending invites.
  const refreshPeople = () => {
    if (!orgId) return;
    qc.invalidateQueries({ queryKey: keys.members(orgId) });
    qc.invalidateQueries({ queryKey: keys.removed(orgId) });
    qc.invalidateQueries({ queryKey: keys.invitations(orgId) }); // an accepted invite is no longer pending
  };
  useSocketEvent<{ userId: string }>('member:added', refreshPeople);
  useSocketEvent<{ userId: string }>('member:removed', refreshPeople);
  useSocketEvent<{ id: string; actorId?: string }>('org:deleted', (p) => {
    // Our own delete already shows "Organization deleted"; only tell people when someone else did it.
    if (p.actorId !== user?.id) toast.info('This organization was deleted');
    qc.invalidateQueries({ queryKey: keys.orgs });
    navigate('/');
  });

  useEffect(() => {
    setMobileOpen(false);
  }, [slug]);

  if (isLoading) return <PageLoader />;
  if (error || !data) return <Navigate to="/" replace />;

  const org = data.organization;
  return (
    <OrgProvider org={org} permissions={data.permissions}>
      <div className="flex h-full">
        <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block">
          <Sidebar org={org} onNavigate={() => undefined} />
        </aside>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">
              <button className="btn-ghost absolute top-3 right-3 p-1.5" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                <X className="size-4" />
              </button>
              <Sidebar org={org} onNavigate={() => setMobileOpen(false)} />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-[60px] shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-7">
            <button className="btn-ghost p-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu className="size-5" />
            </button>
            <Link to={`/o/${org.slug}`} className="flex items-center gap-2 font-semibold lg:hidden">
              DevFlow
            </Link>
            <div className="flex-1" />
            <NotificationBell />
            <UserMenu />
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
            <Outlet />
          </main>
        </div>
      </div>
    </OrgProvider>
  );
}
