/** Two roles. OWNER is shown as "Admin" everywhere in the app. */
export type Role = 'OWNER' | 'MEMBER';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type Permission =
  | 'org:read'
  | 'org:update'
  | 'org:delete'
  | 'member:invite'
  | 'member:manage'
  | 'workspace:manage'
  | 'project:create'
  | 'project:update'
  | 'project:delete'
  | 'board:manage'
  | 'task:write'
  | 'task:delete'
  | 'comment:write'
  | 'attachment:write'
  | 'analytics:read'
  | 'activity:read';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt?: string;
}
export type UserSummary = Pick<User, 'id' | 'name' | 'email' | 'avatarUrl'>;

export interface Organization {
  id: string;
  name: string;
  slug: string;
  role: Role;
  createdAt: string;
  _count?: { memberships: number; projects: number };
  /** The signed-in user's project access (from the org endpoints). */
  access?: ProjectAccess;
}

/** Which projects a Member can open. Admins always have `allProjects`. */
export interface ProjectAccess {
  allProjects: boolean;
  projectIds: string[];
}

export interface Member {
  id: string;
  userId: string;
  orgId: string;
  role: Role;
  createdAt: string;
  user: UserSummary;
  openTaskCount?: number;
  allProjects: boolean;
  projectIds: string[];
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  allProjects: boolean;
  projectIds: string[];
  token: string;
  link: string;
  expiresAt: string;
  createdAt: string;
  invitedBy: UserSummary;
}

/** A past member (removed or left), from the Members page "Removed" tab. Admins only. */
export interface RemovedMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  allProjects: boolean;
  projectIds: string[];
  joinedAt: string | null;
  removedAt: string;
  removedById: string | null;
  removedByName: string | null;
  note: string | null;
  kind: 'REMOVED' | 'LEFT';
  rejoinedAt: string | null;
  avatarUrl: string | null;
  accountDeleted: boolean;
  memberAgain: boolean;
  pendingInvite: boolean;
}

export interface Workspace {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  _count?: { projects: number };
}

export interface Project {
  id: string;
  orgId: string;
  workspaceId: string;
  name: string;
  key: string;
  description: string | null;
  color: string;
  archivedAt: string | null;
  createdAt: string;
  workspace?: { id: string; name: string };
  _count?: { tasks: number };
  openTaskCount?: number;
  people?: { id: string; name: string; avatarUrl: string | null }[];
}

export interface Column {
  id: string;
  projectId: string;
  name: string;
  position: number;
  isDone: boolean;
  wipLimit: number | null;
}

export interface Task {
  id: string;
  projectId: string;
  columnId: string;
  number: number;
  title: string;
  description: string;
  priority: Priority;
  dueDate: string | null;
  position: number;
  assigneeId: string | null;
  reporterId: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  assignee: UserSummary | null;
  reporter: UserSummary;
  _count: { comments: number; attachments: number };
  project?: { id: string; key: string; name: string; color?: string };
  column?: { id: string; name: string };
}

export interface Board extends Project {
  columns: Column[];
  tasks: Task[];
}

export interface Comment {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: UserSummary;
}

export interface Attachment {
  id: string;
  taskId: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploader: UserSummary;
}

export interface Activity {
  id: string;
  orgId: string;
  projectId: string | null;
  taskId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string; avatarUrl: string | null } | null;
  project?: { id: string; name: string; color: string } | null;
}

/** Server-counted totals for the Activity page over 7 days (oldest day first, today last). */
export interface ActivitySummary {
  days: number[];
  total: number;
  today: number;
  completed: number;
  peopleActive: number;
  topPeople: { actor: NonNullable<Activity['actor']>; n: number }[];
  topProjects: { id: string; name: string; color: string; n: number }[];
}

export interface TaskDetail extends Task {
  project: { id: string; key: string; name: string; color: string; archivedAt: string | null };
  column: Column;
  comments: Comment[];
  attachments: Attachment[];
  activities: Activity[];
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Analytics {
  /** The signed-in user's own work (Member dashboard). */
  me?: { open: number; overdue: number; dueThisWeek: number; completedInPeriod: number };
  totals: {
    total: number;
    open: number;
    completed: number;
    overdue: number;
    dueThisWeek: number;
    unassigned: number;
    completionRate: number;
    completedInPeriod: number;
    avgCycleTimeHours: number | null;
  };
  byStatus: { name: string; count: number }[];
  byPriority: { priority: Priority; open: number; completed: number }[];
  byAssignee: { id: string | null; name: string; avatarUrl: string | null; open: number; completed: number; overdue: number }[];
  byProject: { id: string; name: string; color: string; open: number; completed: number }[];
  trend: { date: string; created: number; completed: number; open: number }[];
  days: number;
}
