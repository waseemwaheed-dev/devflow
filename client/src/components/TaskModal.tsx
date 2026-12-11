import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Download, Eye, FileText, Paperclip, Send, Trash2, Upload, X } from 'lucide-react';
import { api, downloadFile, errorMessage } from '../api/client';
import { keys, useInvalidateProject, useMembers, useTask } from '../api/hooks';
import { canOpenProject } from './ProjectAccessPicker';
import type { Column, Priority, TaskDetail } from '../api/types';
import { useAuth } from '../lib/auth';
import { useOrg } from '../lib/org';
import { useSocketEvent } from '../lib/socket';
import { toast } from '../lib/toast';
import { confirmDialog } from '../lib/dialog';
import { ActivityItem } from './ActivityItem';
import { Avatar, Modal, PRIORITY_META, PageLoader, Spinner, formatBytes, timeAgo } from './ui';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
      {children}
    </div>
  );
}

function Comments({ task, canComment }: { task: TaskDetail; canComment: boolean }) {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const invalidate = useInvalidateProject();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Braces matter: newer Chrome returns a Promise from scrollIntoView, and an effect must return nothing or a cleanup function.
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [task.comments.length]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = String(new FormData(form).get('body')).trim();
    if (!body) return;
    setBusy(true);
    try {
      await api(`/orgs/${org.id}/tasks/${task.id}/comments`, { method: 'POST', body: { body } });
      form.reset();
      invalidate(org.id, task.projectId, task.id);
    } catch (err) {
      toast.error('Could not post comment', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <ul className="space-y-4">
        {task.comments.map((c) => (
          <li key={c.id} className="group flex gap-3">
            <Avatar user={c.author} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <span className="font-medium">{c.author.name}</span> <span className="text-xs text-slate-400">{timeAgo(c.createdAt)}</span>
              </p>
              <p className="mt-1 text-sm whitespace-pre-wrap text-slate-700">{c.body}</p>
            </div>
            {canComment && (c.author.id === user?.id || can('member:manage')) && (
              <button
                className="self-start rounded p-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-red-600 focus:opacity-100"
                aria-label="Delete comment"
                onClick={async () => {
                  if (!(await confirmDialog({ title: 'Delete this comment?', message: 'It will be removed for everyone.', confirmLabel: 'Delete comment', danger: true }))) return;
                  await api(`/orgs/${org.id}/tasks/${task.id}/comments/${c.id}`, { method: 'DELETE' }).catch((err) => toast.error(errorMessage(err)));
                  invalidate(org.id, task.projectId, task.id);
                }}
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </li>
        ))}
        {task.comments.length === 0 && <li className="text-sm text-slate-400">No comments yet.</li>}
      </ul>
      <div ref={endRef} />
      {canComment && (
        <form onSubmit={submit} className="mt-4 flex items-end gap-2">
          <Avatar user={user} size="sm" />
          <textarea
            name="body"
            rows={2}
            placeholder="Write a comment… (Ctrl+Enter to send)"
            className="input flex-1 resize-y"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
            }}
          />
          <button className="btn-primary p-2.5" disabled={busy} aria-label="Send comment">
            {busy ? <Spinner className="size-4 text-white" /> : <Send className="size-4" />}
          </button>
        </form>
      )}
    </div>
  );
}

function Attachments({ task, canUpload }: { task: TaskDetail; canUpload: boolean }) {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const invalidate = useInvalidateProject();
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const base = `/orgs/${org.id}/tasks/${task.id}/attachments`;

  async function upload(files: FileList | File[]) {
    const list = [...files];
    if (!list.length) return;
    const form = new FormData();
    list.forEach((f) => form.append('files', f));
    setUploading(true);
    try {
      await api(base, { method: 'POST', form });
      invalidate(org.id, task.projectId, task.id);
    } catch (err) {
      toast.error('Upload failed', errorMessage(err));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  const previewable = (mime: string) => /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(mime);

  return (
    <div
      onDragOver={(e) => {
        if (!canUpload) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (canUpload) upload(e.dataTransfer.files);
      }}
      className={dragOver ? 'rounded-lg ring-2 ring-brand-500 ring-offset-4' : undefined}
    >
      <ul className="space-y-2">
        {task.attachments.map((a) => (
          <li key={a.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
            <FileText className="size-5 shrink-0 text-slate-400" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{a.fileName}</p>
              <p className="text-xs text-slate-400">
                {formatBytes(a.size)} · {a.uploader.name} · {timeAgo(a.createdAt)}
              </p>
            </div>
            {previewable(a.mimeType) && (
              <button className="btn-ghost p-1.5" aria-label={`Preview ${a.fileName}`} onClick={() => downloadFile(`${base}/${a.id}/download`, a.fileName, true)}>
                <Eye className="size-4" />
              </button>
            )}
            <button className="btn-ghost p-1.5" aria-label={`Download ${a.fileName}`} onClick={() => downloadFile(`${base}/${a.id}/download`, a.fileName).catch((err) => toast.error(errorMessage(err)))}>
              <Download className="size-4" />
            </button>
            {canUpload && (a.uploader.id === user?.id || can('member:manage')) && (
              <button
                className="btn-ghost p-1.5 hover:text-red-600"
                aria-label={`Delete ${a.fileName}`}
                onClick={async () => {
                  if (!(await confirmDialog({ title: `Delete ${a.fileName}?`, message: 'The file will be removed from this task for everyone.', confirmLabel: 'Delete file', danger: true }))) return;
                  await api(`${base}/${a.id}`, { method: 'DELETE' }).catch((err) => toast.error(errorMessage(err)));
                  invalidate(org.id, task.projectId, task.id);
                }}
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {canUpload && (
        <>
          <input ref={inputRef} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
          <button onClick={() => inputRef.current?.click()} disabled={uploading} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-200 py-3 text-sm text-slate-500 hover:border-slate-300 hover:text-slate-700">
            {uploading ? <Spinner className="size-4" /> : <Upload className="size-4" />}
            {uploading ? 'Uploading…' : 'Drop files here or click to upload'}
          </button>
        </>
      )}
      {!canUpload && task.attachments.length === 0 && <p className="text-sm text-slate-400">No attachments.</p>}
    </div>
  );
}

export function TaskModal({ taskId, columns, onClose }: { taskId: string | null; columns: Column[]; onClose(): void }) {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: task, isLoading, error } = useTask(org.id, taskId);
  const { data: members } = useMembers(org.id);
  const invalidate = useInvalidateProject();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  // Description being saved (or just saved): counts as saved until the refetched task catches up.
  const [pendingDescription, setPendingDescription] = useState<string | null>(null);
  const [tab, setTab] = useState<'comments' | 'activity'>('comments');
  // Archived projects are read-only for everyone: the server rejects every write.
  const archived = !!task?.project.archivedAt;
  const canWrite = can('task:write') && !archived;
  // The title saves itself on blur; remember what was sent so closing the modal doesn't send it twice.
  const sentTitle = useRef<string | null>(null);

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setDescription(task.description);
      setPendingDescription(null);
      sentTitle.current = null;
    }
  }, [task?.id, task?.title, task?.description]);

  useSocketEvent<{ taskId: string }>('comment:created', (p) => p.taskId === taskId && qc.invalidateQueries({ queryKey: keys.task(org.id, taskId) }));
  useSocketEvent<{ taskId: string }>('comment:deleted', (p) => p.taskId === taskId && qc.invalidateQueries({ queryKey: keys.task(org.id, taskId) }));
  useSocketEvent<{ taskId: string }>('attachment:changed', (p) => p.taskId === taskId && qc.invalidateQueries({ queryKey: keys.task(org.id, taskId) }));
  // Archiving or restoring the project changes whether this task can be edited.
  useSocketEvent<{ projectId: string }>('board:changed', (p) => task && taskId && p.projectId === task.projectId && qc.invalidateQueries({ queryKey: keys.task(org.id, taskId) }));
  useSocketEvent<{ taskId: string; kind: string; actorId?: string }>('task:changed', (p) => {
    if (p.taskId !== taskId) return;
    if (p.kind === 'deleted') {
      // Our own delete already shows "Task deleted"; only tell people when someone else did it.
      if (p.actorId !== user?.id) toast.info('This task was deleted');
      onClose();
    } else qc.invalidateQueries({ queryKey: keys.task(org.id, taskId) });
  });

  async function update(body: Record<string, unknown>) {
    if (!task) return false;
    try {
      await api(`/orgs/${org.id}/tasks/${task.id}`, { method: 'PATCH', body });
      invalidate(org.id, task.projectId, task.id);
      return true;
    } catch (err) {
      toast.error('Update failed', errorMessage(err));
      return false;
    }
  }

  async function saveDescription() {
    const value = description;
    setPendingDescription(value);
    if (!(await update({ description: value }))) setPendingDescription(null);
  }

  async function move(columnId: string) {
    if (!task) return;
    try {
      await api(`/orgs/${org.id}/tasks/${task.id}/move`, { method: 'POST', body: { columnId, index: 0 } });
      invalidate(org.id, task.projectId, task.id);
    } catch (err) {
      toast.error('Move failed', errorMessage(err));
    }
  }

  // Only people who can open this project can be assigned (the server checks this too).
  const assignable = (members ?? []).filter((m) => !task || canOpenProject(m, task.projectId));

  function commitTitle() {
    const t = title.trim();
    if (!task || !canWrite || !t || t === task.title || t === sentTitle.current) return;
    sentTitle.current = t;
    update({ title: t });
  }

  // The description has explicit Save/Discard, so closing with an unsaved draft asks first.
  const descriptionDirty = !!task && canWrite && description !== (pendingDescription ?? task.description);
  const closing = useRef(false);
  async function requestClose() {
    if (closing.current) return;
    commitTitle();
    if (descriptionDirty) {
      closing.current = true;
      const discard = await confirmDialog({
        title: 'Discard unsaved changes?',
        message: 'Your edits to the description haven’t been saved. Closing now will throw them away.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
        danger: true,
      });
      closing.current = false;
      if (!discard) return;
    }
    onClose();
  }

  // Also warn before a reload or tab close throws the draft away.
  useEffect(() => {
    if (!descriptionDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [descriptionDirty]);

  return (
    <Modal open={!!taskId} onClose={requestClose} wide>
      {isLoading || !task ? (
        error ? <div className="p-10 text-center text-sm text-slate-500">This task no longer exists.</div> : <PageLoader />
      ) : (
        <div className="grid md:grid-cols-[1fr_260px]">
          <div className="min-w-0 p-6">
            <div className="mb-2 flex items-center gap-2 text-sm text-slate-500">
              <span className="size-2.5 rounded-sm" style={{ background: task.project.color }} />
              {task.project.name} · {task.project.key}-{task.number}
              {archived && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Archived · read-only</span>}
            </div>
            <input
              value={title}
              disabled={!canWrite}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="-mx-2 w-full rounded-lg border border-transparent px-2 py-1 text-xl font-semibold hover:border-slate-200 focus:border-brand-500 focus:outline-none disabled:bg-transparent disabled:hover:border-transparent"
              aria-label="Task title"
            />

            <h3 className="mt-6 mb-2 text-sm font-semibold">Description</h3>
            <textarea
              value={description}
              disabled={!canWrite}
              onChange={(e) => setDescription(e.target.value)}
              rows={Math.min(14, Math.max(4, description.split('\n').length + 1))}
              placeholder={canWrite ? 'Add more detail…' : 'No description'}
              className="input resize-y"
            />
            {descriptionDirty && (
              <div className="mt-2 flex gap-2">
                <button className="btn-primary py-1.5" onClick={saveDescription}>Save</button>
                <button className="btn-ghost py-1.5" onClick={() => setDescription(task.description)}>Discard</button>
              </div>
            )}

            <h3 className="mt-8 mb-3 flex items-center gap-2 text-sm font-semibold">
              <Paperclip className="size-4" /> Attachments <span className="font-normal text-slate-400">{task.attachments.length}</span>
            </h3>
            <Attachments task={task} canUpload={can('attachment:write') && !archived} />

            <div className="mt-8 mb-4 flex gap-4 border-b border-slate-200 text-sm">
              {(['comments', 'activity'] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 pb-2 font-medium capitalize ${tab === t ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
                  {t} {t === 'comments' && <span className="text-slate-400">{task.comments.length}</span>}
                </button>
              ))}
            </div>
            {tab === 'comments' ? (
              <Comments task={task} canComment={can('comment:write') && !archived} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {task.activities.map((a) => (
                  <ActivityItem key={a.id} activity={a} />
                ))}
              </ul>
            )}
          </div>

          <aside className="space-y-5 border-t border-slate-100 bg-slate-50/60 p-6 md:rounded-r-xl md:border-t-0 md:border-l">
            <div className="flex justify-end">
              <button onClick={requestClose} className="btn-ghost -mt-2 -mr-2 p-1.5" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            <Field label="Status">
              <select className="input" value={task.columnId} disabled={!canWrite} onChange={(e) => move(e.target.value)}>
                {columns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Assignee">
              <div className="flex items-center gap-2">
                <Avatar user={task.assignee} size="sm" />
                <select className="input" value={task.assigneeId ?? ''} disabled={!canWrite} onChange={(e) => update({ assigneeId: e.target.value || null })}>
                  <option value="">Unassigned</option>
                  {assignable.map((m) => (
                    <option key={m.userId} value={m.userId}>{m.user.name}</option>
                  ))}
                  {task.assignee && !assignable.some((m) => m.userId === task.assigneeId) && <option value={task.assignee.id}>{task.assignee.name}</option>}
                </select>
              </div>
            </Field>
            <Field label="Priority">
              <select className="input" value={task.priority} disabled={!canWrite} onChange={(e) => update({ priority: e.target.value as Priority })}>
                {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                  <option key={p} value={p}>{PRIORITY_META[p].label}</option>
                ))}
              </select>
            </Field>
            <Field label="Due date">
              <div className="flex gap-1">
                <input
                  type="date"
                  className="input"
                  disabled={!canWrite}
                  value={task.dueDate ? format(new Date(task.dueDate), 'yyyy-MM-dd') : ''}
                  onChange={(e) => update({ dueDate: e.target.value ? new Date(`${e.target.value}T17:00:00`).toISOString() : null })}
                />
                {task.dueDate && canWrite && (
                  <button className="btn-ghost px-2" onClick={() => update({ dueDate: null })} aria-label="Clear due date">
                    <X className="size-4" />
                  </button>
                )}
              </div>
            </Field>
            <Field label="Reporter">
              <div className="flex items-center gap-2 text-sm">
                <Avatar user={task.reporter} size="xs" /> {task.reporter.name}
              </div>
            </Field>
            <div className="space-y-1 text-xs text-slate-400">
              <p>Created {format(new Date(task.createdAt), 'PP p')}</p>
              <p>Updated {timeAgo(task.updatedAt)}</p>
              {task.completedAt && <p className="text-emerald-600">Completed {format(new Date(task.completedAt), 'PP')}</p>}
            </div>
            {can('task:delete') && !archived && (
              <button
                className="btn w-full border border-red-200 bg-white text-red-600 hover:bg-red-50"
                onClick={async () => {
                  if (!(await confirmDialog({ title: `Delete ${task.project.key}-${task.number}?`, message: `“${task.title}” and its comments and files will be permanently deleted. This cannot be undone.`, confirmLabel: 'Delete task', danger: true }))) return;
                  try {
                    await api(`/orgs/${org.id}/tasks/${task.id}`, { method: 'DELETE' });
                    invalidate(org.id, task.projectId);
                    onClose();
                    toast.success('Task deleted');
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                <Trash2 className="size-4" /> Delete task
              </button>
            )}
          </aside>
        </div>
      )}
    </Modal>
  );
}
