import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import { useMembers } from '../../api/hooks';
import { canOpenProject } from '../ProjectAccessPicker';
import type { Board, Priority } from '../../api/types';
import { useOrg } from '../../lib/org';
import { toast } from '../../lib/toast';
import { FieldError, Modal, PRIORITY_META, Spinner } from '../ui';

const INPUT = 'box-border h-10 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none';
const LABEL = 'mb-1.5 block text-[13px] font-medium';
const PRIORITIES: Priority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

/** "New task" pop-up: everything needed to create a task in one step. */
export function NewTaskDialog({ open, board, onClose, onCreated }: { open: boolean; board: Board; onClose(): void; onCreated(taskId: string, openIt: boolean): void }) {
  const { org } = useOrg();
  const { data: members } = useMembers(org.id);
  const columns = [...board.columns].sort((a, b) => a.position - b.position);
  const defaultColumn = (columns.find((c) => !c.isDone) ?? columns[0])?.id ?? '';
  const blank = { title: '', description: '', columnId: defaultColumn, priority: 'MEDIUM' as Priority, assigneeId: '', dueDate: '' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start fresh every time the dialog opens.
  useEffect(() => {
    if (open) {
      setForm({ ...blank, columnId: defaultColumn });
      setError(null);
    }
  }, [open]);

  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function create(openIt: boolean) {
    if (!form.title.trim()) {
      setError('Give the task a title.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { task } = await api<{ task: { id: string } }>(`/orgs/${org.id}/tasks`, {
        method: 'POST',
        body: {
          projectId: board.id,
          title: form.title.trim(),
          description: form.description.trim() || undefined,
          columnId: form.columnId || undefined,
          priority: form.priority,
          assigneeId: form.assigneeId || null,
          dueDate: form.dueDate || null,
        },
      });
      toast.success('Task created', form.title.trim());
      onCreated(task.id, openIt);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void create(false);
  };

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={`New task in ${board.name}`}>
      <form
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void create(false);
          }
        }}
        className="flex flex-col gap-4 p-5"
      >
        <div>
          <label htmlFor="nt-title" className={LABEL}>Title</label>
          <input id="nt-title" autoFocus value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={200} placeholder="What needs to be done?" className={INPUT} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="nt-col" className={LABEL}>Status</label>
            <select id="nt-col" value={form.columnId} onChange={(e) => set('columnId', e.target.value)} className={INPUT}>
              {columns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="nt-assignee" className={LABEL}>Assignee</label>
            <select id="nt-assignee" value={form.assigneeId} onChange={(e) => set('assigneeId', e.target.value)} className={INPUT}>
              <option value="">Unassigned</option>
              {members?.filter((m) => canOpenProject(m, board.id)).map((m) => (
                <option key={m.userId} value={m.userId}>{m.user.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="nt-due" className={LABEL}>Due date <span className="font-normal text-slate-500">(optional)</span></label>
            <input id="nt-due" type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} className={INPUT} />
          </div>
          <fieldset>
            <legend className={LABEL}>Priority</legend>
            <div className="grid grid-cols-4 gap-1 rounded-[10px] bg-slate-100 p-1">
              {PRIORITIES.map((p) => (
                <label key={p} className={`flex h-8 cursor-pointer items-center justify-center rounded-lg text-xs font-semibold transition has-focus-visible:ring-2 has-focus-visible:ring-indigo-500 ${form.priority === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                  <input type="radio" name="nt-priority" value={p} checked={form.priority === p} onChange={() => set('priority', p)} className="sr-only" />
                  {PRIORITY_META[p].label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div>
          <label htmlFor="nt-desc" className={LABEL}>Description <span className="font-normal text-slate-500">(optional)</span></label>
          <textarea id="nt-desc" value={form.description} onChange={(e) => set('description', e.target.value)} rows={4} placeholder="Add details, steps or links" className={`${INPUT} h-auto py-2.5`} />
        </div>

        <FieldError message={error} />

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <span className="mr-auto hidden text-xs text-slate-500 sm:inline">Ctrl + Enter to create</span>
          <button type="button" onClick={onClose} disabled={busy} className="h-9 rounded-lg px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100">
            Cancel
          </button>
          <button type="button" onClick={() => void create(true)} disabled={busy} className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            Create &amp; open
          </button>
          <button className="flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy}>
            {busy && <Spinner className="size-4 text-white" />} Create task
          </button>
        </div>
      </form>
    </Modal>
  );
}
