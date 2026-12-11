import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type {
  Activity,
  ActivitySummary,
  Analytics,
  Board,
  Invitation,
  Member,
  Notification,
  Organization,
  Permission,
  Project,
  RemovedMember,
  Task,
  TaskDetail,
  Workspace,
} from './types';

export const keys = {
  orgs: ['orgs'] as const,
  org: (slug: string) => ['org', slug] as const,
  members: (orgId: string) => ['members', orgId] as const,
  invitations: (orgId: string) => ['invitations', orgId] as const,
  workspaces: (orgId: string) => ['workspaces', orgId] as const,
  projects: (orgId: string) => ['projects', orgId] as const,
  board: (orgId: string, projectId: string) => ['board', orgId, projectId] as const,
  task: (orgId: string, taskId: string) => ['task', orgId, taskId] as const,
  myTasks: (orgId: string) => ['myTasks', orgId] as const,
  analytics: (orgId: string) => ['analytics', orgId] as const,
  activity: (orgId: string) => ['activity', orgId] as const,
  notifications: ['notifications'] as const,
  removed: (orgId: string) => ['removedMembers', orgId] as const,
};

// ── Organizations ────────────────────────────────────────────────────────────

export const useOrgs = () =>
  useQuery({ queryKey: keys.orgs, queryFn: () => api<{ organizations: Organization[] }>('/orgs').then((r) => r.organizations) });

export const useOrgBySlug = (slug: string) =>
  useQuery({
    queryKey: keys.org(slug),
    queryFn: () => api<{ organization: Organization; permissions: Permission[] }>(`/orgs/by-slug/${slug}`),
    retry: false,
  });

export function useCreateOrg() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<{ organization: Organization }>('/orgs', { method: 'POST', body: { name } }).then((r) => r.organization),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.orgs }),
  });
}

export const useMembers = (orgId: string) =>
  useQuery({ queryKey: keys.members(orgId), queryFn: () => api<{ members: Member[] }>(`/orgs/${orgId}/members`).then((r) => r.members) });

export const useRemovedMembers = (orgId: string, enabled = true) =>
  useQuery({
    queryKey: keys.removed(orgId),
    queryFn: () => api<{ removed: RemovedMember[] }>(`/orgs/${orgId}/removed-members`).then((r) => r.removed),
    enabled,
  });

export const useInvitations = (orgId: string, enabled = true) =>
  useQuery({
    queryKey: keys.invitations(orgId),
    queryFn: () => api<{ invitations: Invitation[] }>(`/orgs/${orgId}/invitations`).then((r) => r.invitations),
    enabled,
  });

export const useWorkspaces = (orgId: string) =>
  useQuery({ queryKey: keys.workspaces(orgId), queryFn: () => api<{ workspaces: Workspace[] }>(`/orgs/${orgId}/workspaces`).then((r) => r.workspaces) });

// ── Projects & boards ────────────────────────────────────────────────────────

export const useProjects = (orgId: string, archived = false) =>
  useQuery({
    queryKey: [...keys.projects(orgId), { archived }],
    queryFn: () => api<{ projects: Project[] }>(`/orgs/${orgId}/projects`, { query: { archived } }).then((r) => r.projects),
  });

export const useBoard = (orgId: string, projectId: string) =>
  useQuery({
    queryKey: keys.board(orgId, projectId),
    queryFn: () => api<{ project: Board }>(`/orgs/${orgId}/projects/${projectId}`).then((r) => r.project),
    retry: false,
  });

export const useTask = (orgId: string, taskId: string | null) =>
  useQuery({
    queryKey: keys.task(orgId, taskId ?? ''),
    queryFn: () => api<{ task: TaskDetail }>(`/orgs/${orgId}/tasks/${taskId}`).then((r) => r.task),
    enabled: !!taskId,
    retry: false,
  });

export const useMyTasks = (orgId: string) =>
  useQuery({ queryKey: keys.myTasks(orgId), queryFn: () => api<{ tasks: Task[] }>(`/orgs/${orgId}/tasks`, { query: { assignee: 'me' } }).then((r) => r.tasks) });

/**
 * Every open task in the org (same endpoint as useMyTasks, without the assignee filter).
 * Its key sits under keys.myTasks so everything that already invalidates "my tasks" refreshes it too.
 */
export const useOrgOpenTasks = (orgId: string) =>
  useQuery({ queryKey: [...keys.myTasks(orgId), 'org'], queryFn: () => api<{ tasks: Task[] }>(`/orgs/${orgId}/tasks`).then((r) => r.tasks) });

export const useAnalytics = (orgId: string, projectId: string | undefined, days: number, enabled = true) =>
  useQuery({
    queryKey: [...keys.analytics(orgId), projectId ?? 'all', days],
    queryFn: () => api<Analytics>(`/orgs/${orgId}/analytics`, { query: { projectId, days } }),
    enabled,
  });

export const useActivity = (orgId: string, filters: { projectId?: string; actorId?: string; entityType?: string } = {}, limit = 30) =>
  useInfiniteQuery({
    queryKey: [...keys.activity(orgId), filters, limit],
    queryFn: ({ pageParam }) =>
      api<{ items: Activity[]; nextCursor: string | null }>(`/orgs/${orgId}/activity`, { query: { ...filters, cursor: pageParam, limit } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** Real 7-day totals for the Activity page; `from` is the local midnight 6 days ago. Lives under the activity key, so live events refresh it too. */
export const useActivitySummary = (orgId: string, filters: { projectId?: string; actorId?: string; entityType?: string }, from: string) =>
  useQuery({
    queryKey: [...keys.activity(orgId), 'summary', filters, from],
    queryFn: () => api<ActivitySummary>(`/orgs/${orgId}/activity/summary`, { query: { ...filters, from } }),
  });

export const useNotifications = () =>
  useQuery({
    queryKey: keys.notifications,
    queryFn: () => api<{ notifications: Notification[]; unreadCount: number }>('/notifications'),
  });

/** Invalidates everything derived from a project's tasks. */
export function useInvalidateProject() {
  const qc = useQueryClient();
  return (orgId: string, projectId?: string, taskId?: string) => {
    if (projectId) qc.invalidateQueries({ queryKey: keys.board(orgId, projectId) });
    if (taskId) qc.invalidateQueries({ queryKey: keys.task(orgId, taskId) });
    qc.invalidateQueries({ queryKey: keys.analytics(orgId) });
    qc.invalidateQueries({ queryKey: keys.myTasks(orgId) });
    qc.invalidateQueries({ queryKey: keys.projects(orgId) });
  };
}
