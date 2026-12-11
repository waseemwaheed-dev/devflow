import type { Activity } from '../api/types';
import { Avatar, plural, roleName, timeAgo } from './ui';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Renders an activity log entry as a human sentence. Unknown actions fall back to the raw action name. */
export function describeActivity(a: Activity): string {
  const m = a.metadata ?? {};
  const task = m.key ? `${str(m.key)} “${str(m.title)}”` : `“${str(m.title)}”`;
  switch (a.action) {
    case 'task.created':
      return `created ${task}`;
    case 'task.updated': {
      const fields = Array.isArray(m.fields) ? (m.fields as string[]).map((f) => (f === 'dueDate' ? 'due date' : f)).join(', ') : 'details';
      return `updated ${fields} on ${task}`;
    }
    case 'task.assigned':
      return m.assignee ? `assigned ${task} to ${str(m.assignee)}` : `unassigned ${task}`;
    case 'task.moved':
      return `moved ${task} from ${str(m.from)} to ${str(m.to)}`;
    case 'task.completed':
      return `completed ${task}`;
    case 'task.deleted':
      return `deleted ${task}`;
    case 'comment.created':
      return `commented on ${task}`;
    case 'attachment.added':
      return `attached ${(m.files as string[] | undefined)?.join(', ') ?? 'files'} to ${task}`;
    case 'attachment.removed':
      return `removed ${(m.files as string[] | undefined)?.join(', ') ?? 'a file'} from ${task}`;
    case 'project.created':
      return `created project ${str(m.name)}`;
    case 'project.updated':
      return `updated project ${str(m.name)}`;
    case 'project.archived':
      return `archived project ${str(m.name)}`;
    case 'project.restored':
      return `restored project ${str(m.name)}`;
    case 'project.deleted':
      return `deleted project ${str(m.name)}`;
    case 'column.created':
      return `added column ${str(m.name)} to ${str(m.project)}`;
    case 'column.deleted':
      return `removed column ${str(m.name)} from ${str(m.project)}`;
    case 'workspace.created':
      return `created workspace ${str(m.name)}`;
    case 'workspace.deleted':
      return `deleted workspace ${str(m.name)}`;
    case 'member.joined':
      return `joined the organization`;
    case 'member.left':
      return `left the organization`;
    case 'member.removed':
      return `removed ${str(m.name)} from the organization`;
    case 'member.role_changed':
      return `changed ${str(m.name)}’s role from ${roleName(m.from).toLowerCase()} to ${roleName(m.to).toLowerCase()}`;
    case 'member.access_changed': {
      const projects = Array.isArray(m.projects) ? m.projects.map(str) : [];
      const to = m.allProjects ? 'all projects' : projects.length <= 3 ? projects.join(', ') : `${projects.length} projects`;
      return `gave ${str(m.name)} access to ${to}`;
    }
    case 'invitation.created': {
      const scope = m.role === 'MEMBER' && m.allProjects === false ? ` with access to ${plural(Number(m.projectCount) || 0, 'project')}` : '';
      return `invited ${str(m.email)}${m.role ? ` as ${roleName(m.role).toLowerCase()}` : ''}${scope}`;
    }
    case 'organization.created':
      return `created the organization`;
    case 'organization.renamed':
      return `renamed the organization to ${str(m.name)}`;
    default:
      return a.action.replace('.', ' ');
  }
}

export function ActivityItem({ activity, showProject }: { activity: Activity; showProject?: boolean }) {
  return (
    <li className="flex gap-3 py-3">
      <Avatar user={activity.actor ?? { name: 'Deleted user' }} size="sm" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="text-slate-700">
          <span className="font-medium text-slate-900">{activity.actor?.name ?? 'Someone'}</span> {describeActivity(activity)}
        </p>
        {typeof activity.metadata?.excerpt === 'string' && <p className="mt-1 line-clamp-2 border-l-2 border-slate-200 pl-2 text-slate-500">{activity.metadata.excerpt}</p>}
        <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
          {timeAgo(activity.createdAt)}
          {showProject && activity.project && (
            <span className="inline-flex items-center gap-1">
              · <span className="size-2 rounded-full" style={{ background: activity.project.color }} /> {activity.project.name}
            </span>
          )}
        </p>
      </div>
    </li>
  );
}
