import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { CheckCircle2, MessageSquare, MoreHorizontal, Paperclip, Plus } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { Board, Column, Task } from '../api/types';
import { useOrg } from '../lib/org';
import { toast } from '../lib/toast';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { Avatar, DueDate, PRIORITY_META, Spinner, plural } from './ui';

type Grouped = Record<string, Task[]>;

/** Column status dots in board order; a done column is always green. */
const COLUMN_DOTS = ['#94A3B8', '#0EA5E9', '#F59E0B', '#8B5CF6', '#EC4899'];

function group(board: Board): Grouped {
  const g: Grouped = Object.fromEntries(board.columns.map((c) => [c.id, []]));
  for (const t of [...board.tasks].sort((a, b) => a.position - b.position)) g[t.columnId]?.push(t);
  return g;
}

export interface BoardFilters {
  search: string;
  assigneeId: string; // '' = all, 'none' = unassigned
  priority: string;
}

function matches(t: Task, f: BoardFilters) {
  if (f.search && !`${t.title} ${t.number}`.toLowerCase().includes(f.search.toLowerCase())) return false;
  if (f.assigneeId === 'none' ? t.assigneeId : f.assigneeId && t.assigneeId !== f.assigneeId) return false;
  if (f.priority && t.priority !== f.priority) return false;
  return true;
}

const PRIORITY_STYLE: Record<Task['priority'], { stripe: string; pill: string }> = {
  URGENT: { stripe: '#EF4444', pill: 'bg-red-50 text-red-700' },
  HIGH: { stripe: '#F97316', pill: 'bg-orange-50 text-orange-700' },
  MEDIUM: { stripe: '#0EA5E9', pill: 'bg-sky-50 text-sky-700' },
  LOW: { stripe: '#94A3B8', pill: 'bg-slate-100 text-slate-600' },
};

/** Up to three "- item" / "* item" / "• item" lines from the description, shown as bullets on the card. */
function bullets(description: string) {
  return description
    .split('\n')
    .map((l) => l.trim().match(/^(?:[-*•]|\[[ xX]\])\s+(.+)/)?.[1])
    .filter((l): l is string => !!l)
    .slice(0, 3);
}

function TaskCard({ task, projectKey, done, onOpen, overlay }: { task: Task; projectKey: string; done: boolean; onOpen?(): void; overlay?: boolean }) {
  const style = PRIORITY_STYLE[task.priority];
  const points = bullets(task.description ?? '');
  return (
    <div
      onClick={onOpen}
      className={clsx(
        'group flex cursor-pointer flex-col gap-2 rounded-[10px] border border-l-4 border-slate-200 bg-white p-3 text-left text-slate-900 transition hover:shadow-md',
        overlay && 'rotate-2 shadow-xl ring-2 ring-indigo-500/30',
      )}
      style={{ borderLeftColor: style.stripe }}
    >
      <span className="flex items-center justify-between">
        <span className="font-mono text-[11px] text-slate-500">
          {projectKey}-{task.number}
        </span>
        <span className={clsx('rounded-md px-[7px] py-px text-[11px] font-semibold', style.pill)}>{PRIORITY_META[task.priority].label}</span>
      </span>
      <span className={clsx('text-sm leading-[1.35] font-semibold', done && 'text-slate-500 line-through decoration-slate-300')}>{task.title}</span>
      {points.map((b, i) => (
        <span key={i} className="flex gap-1.5 text-xs text-slate-600">
          <span className="text-slate-400" aria-hidden>•</span>
          <span className="line-clamp-1">{b}</span>
        </span>
      ))}
      <span className="flex items-center gap-1.5 border-t border-slate-100 pt-2 text-xs text-slate-500">
        <Avatar user={task.assignee} size="xs" />
        <span className="truncate">{task.assignee ? task.assignee.name.split(' ')[0] : 'Unassigned'}</span>
        <span className="flex-1" />
        {task._count.comments > 0 && (
          <span className="inline-flex items-center gap-0.5" title={plural(task._count.comments, 'comment')}>
            <MessageSquare className="size-3.5" aria-hidden /> {task._count.comments}
          </span>
        )}
        {task._count.attachments > 0 && (
          <span className="inline-flex items-center gap-0.5" title={plural(task._count.attachments, 'file')}>
            <Paperclip className="size-3.5" aria-hidden /> {task._count.attachments}
          </span>
        )}
        {done ? (
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 className="size-3.5" aria-hidden /> Done
          </span>
        ) : task.dueDate ? (
          <DueDate date={task.dueDate} />
        ) : (
          !task._count.comments && !task._count.attachments && <span>No due date</span>
        )}
      </span>
    </div>
  );
}

function SortableTask(props: { task: Task; projectKey: string; done: boolean; disabled: boolean; onOpen(): void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.task.id, disabled: props.disabled });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={clsx(isDragging && 'opacity-40')} {...attributes} {...listeners}>
      <TaskCard {...props} />
    </div>
  );
}

function QuickAdd({ column, projectId, onCreated }: { column: Column; projectId: string; onCreated(): void }) {
  const { org } = useOrg();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [pending, setPending] = useState(0);
  // Creates run one after another so tasks land in the order they were typed.
  const queue = useRef<Promise<void>>(Promise.resolve());

  function submit(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const value = title.trim();
    if (!value) return;
    // Clear right away: the next title can be typed while this one is saved,
    // and pressing Enter again submits nothing instead of a duplicate.
    setTitle('');
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        await api(`/orgs/${org.id}/tasks`, { method: 'POST', body: { projectId, columnId: column.id, title: value } });
        onCreated();
      } catch (err) {
        toast.error('Could not create task', errorMessage(err));
        // Give the title back so it isn't lost, unless something new was typed meanwhile.
        setTitle((current) => current || value);
      } finally {
        setPending((n) => n - 1);
      }
    });
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="flex h-[34px] w-full items-center gap-1.5 rounded-lg px-2 text-[13px] text-slate-500 hover:bg-slate-200/60 hover:text-slate-700">
        <Plus className="size-4" /> Add task
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <textarea
        name="title"
        autoFocus
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="What needs to be done?"
        className="input resize-none"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!e.repeat) submit();
          }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <div className="flex items-center gap-2">
        <button className="btn-primary py-1.5" disabled={!title.trim()}>Add</button>
        <button type="button" className="btn-ghost py-1.5" onClick={() => setOpen(false)}>Cancel</button>
        {pending > 0 && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-slate-400" aria-live="polite">
            <Spinner className="size-3.5" /> Adding…
          </span>
        )}
      </div>
    </form>
  );
}

function ColumnMenu({ column, columns, onChanged }: { column: Column; columns: Column[]; onChanged(): void }) {
  const { org } = useOrg();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const base = `/orgs/${org.id}/projects/${column.projectId}/columns`;

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Only the menu closes, not whatever else listens for Esc on this page.
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && menuRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        const list = items();
        const i = list.indexOf(document.activeElement as HTMLElement);
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };
    // A press outside closes the menu and goes no further: it must not also open or drag the card
    // underneath. Listening on the document in the capture phase runs before React and dnd-kit see it.
    const swallowClick = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      e.stopPropagation();
      setOpen(false);
      document.addEventListener('click', swallowClick, true);
      // The click (if any) follows this press's pointerup; stop swallowing right after it.
      document.addEventListener('pointerup', () => setTimeout(() => document.removeEventListener('click', swallowClick, true)), { capture: true, once: true });
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  const run = async (fn: () => Promise<unknown>) => {
    setOpen(false);
    try {
      await fn();
      onChanged();
    } catch (err) {
      toast.error('Column update failed', errorMessage(err));
    }
  };
  const idx = columns.findIndex((c) => c.id === column.id);
  const reorder = (delta: number) => {
    const ids = columns.map((c) => c.id);
    return api(`${base}/order`, { method: 'PUT', body: { columnIds: arrayMove(ids, idx, idx + delta) } });
  };
  return (
    <div className="relative" ref={wrapRef}>
      <button
        ref={triggerRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
        aria-label={`${column.name} options`}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <div ref={menuRef} role="menu" aria-label={`${column.name} options`} className="card absolute right-0 z-20 mt-1 w-48 p-1 text-sm shadow-lg">
          <button role="menuitem" className="w-full rounded px-3 py-1.5 text-left focus:bg-slate-100 focus:outline-none hover:bg-slate-100" onClick={async () => {
            setOpen(false);
            const name = await promptDialog({ title: 'Rename column', label: 'Column name', defaultValue: column.name, confirmLabel: 'Rename' });
            if (name && name !== column.name) run(() => api(`${base}/${column.id}`, { method: 'PATCH', body: { name } }));
          }}>Rename</button>
          <button role="menuitem" className="w-full rounded px-3 py-1.5 text-left focus:bg-slate-100 focus:outline-none hover:bg-slate-100" onClick={async () => {
            setOpen(false);
            const raw = await promptDialog({
              title: `WIP limit for “${column.name}”`,
              message: 'The most tasks this column should hold at once. Leave it blank for no limit.',
              label: 'Limit',
              inputType: 'number',
              placeholder: 'No limit',
              defaultValue: column.wipLimit?.toString() ?? '',
              allowEmpty: true,
            });
            if (raw === null) return;
            const wipLimit = raw.trim() ? Number(raw) : null;
            if (wipLimit !== null && (!Number.isInteger(wipLimit) || wipLimit < 1)) return toast.error('WIP limit must be a positive whole number');
            run(() => api(`${base}/${column.id}`, { method: 'PATCH', body: { wipLimit } }));
          }}>Set WIP limit</button>
          <button role="menuitem" className="w-full rounded px-3 py-1.5 text-left focus:bg-slate-100 focus:outline-none hover:bg-slate-100" onClick={() => run(() => api(`${base}/${column.id}`, { method: 'PATCH', body: { isDone: !column.isDone } }))}>
            {column.isDone ? 'Unmark as done column' : 'Mark as done column'}
          </button>
          {idx > 0 && <button role="menuitem" className="w-full rounded px-3 py-1.5 text-left focus:bg-slate-100 focus:outline-none hover:bg-slate-100" onClick={() => run(() => reorder(-1))}>Move left</button>}
          {idx < columns.length - 1 && <button role="menuitem" className="w-full rounded px-3 py-1.5 text-left focus:bg-slate-100 focus:outline-none hover:bg-slate-100" onClick={() => run(() => reorder(1))}>Move right</button>}
          {columns.length > 1 && (
            <button role="menuitem" className="w-full rounded px-3 py-1.5 text-left focus:bg-slate-100 focus:outline-none text-red-600 hover:bg-red-50" onClick={async () => {
              setOpen(false);
              const target = columns.find((c) => c.id !== column.id)!;
              if (await confirmDialog({ title: `Delete “${column.name}”?`, message: `Its tasks will move to “${target.name}”.`, confirmLabel: 'Delete column', danger: true })) {
                run(() => api(`${base}/${column.id}`, { method: 'DELETE', query: { moveTo: target.id } }));
              }
            }}>Delete column</button>
          )}
        </div>
      )}
    </div>
  );
}

function BoardColumnView(props: {
  column: Column;
  columns: Column[];
  tasks: Task[];
  visible: Task[];
  board: Board;
  dot: string;
  canWrite: boolean;
  canManage: boolean;
  onOpenTask(id: string): void;
  onChanged(): void;
}) {
  const { column, tasks, visible, board } = props;
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const overLimit = column.wipLimit != null && tasks.length > column.wipLimit;
  return (
    <section className="flex w-[272px] shrink-0 flex-col rounded-xl bg-slate-100 p-2.5" aria-label={column.name}>
      <header className="flex items-center gap-2 px-1.5 pt-1 pb-2.5">
        <span className="size-2 shrink-0 rounded-full" style={{ background: props.dot }} aria-hidden />
        <h3 className="truncate text-[13px] font-semibold">{column.name}</h3>
        <span className={clsx('rounded-full px-[7px] text-xs', overLimit ? 'bg-red-100 font-medium text-red-700' : 'bg-slate-200 text-slate-600')} title={column.wipLimit ? `WIP limit ${column.wipLimit}` : undefined}>
          {tasks.length}
          {column.wipLimit != null && `/${column.wipLimit}`}
        </span>
        <span className="flex-1" />
        {props.canManage && <ColumnMenu column={column} columns={props.columns} onChanged={props.onChanged} />}
      </header>
      <div ref={setNodeRef} className={clsx('flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto transition-colors', isOver && 'rounded-lg bg-indigo-50/70')}>
        <SortableContext items={visible.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {visible.map((t) => (
            <SortableTask key={t.id} task={t} projectKey={board.key} done={column.isDone} disabled={!props.canWrite} onOpen={() => props.onOpenTask(t.id)} />
          ))}
        </SortableContext>
        {props.canWrite && !board.archivedAt && <QuickAdd column={column} projectId={board.id} onCreated={props.onChanged} />}
      </div>
    </section>
  );
}

export function KanbanBoard({ board, filters, onOpenTask, onChanged }: { board: Board; filters: BoardFilters; onOpenTask(id: string): void; onChanged(): void }) {
  const { org, can } = useOrg();
  const canWrite = can('task:write') && !board.archivedAt;
  const [items, setItems] = useState<Grouped>(() => group(board));
  const [active, setActive] = useState<Task | null>(null);
  const origin = useRef<{ columnId: string; index: number } | null>(null);

  // Server data wins unless a drag is in progress.
  useEffect(() => {
    if (!active) setItems(group(board));
  }, [board]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const findColumn = (id: string) => (id in items ? id : Object.keys(items).find((k) => items[k].some((t) => t.id === id)));
  const filtering = !!(filters.search || filters.assigneeId || filters.priority);
  const visible = useMemo(() => Object.fromEntries(Object.entries(items).map(([k, list]) => [k, list.filter((t) => matches(t, filters))])), [items, filters]);

  function onDragStart(e: DragStartEvent) {
    const col = findColumn(String(e.active.id))!;
    const index = items[col].findIndex((t) => t.id === e.active.id);
    origin.current = { columnId: col, index };
    setActive(items[col][index]);
  }

  // Moving across columns while hovering keeps the drop preview accurate.
  function onDragOver({ active: a, over }: DragOverEvent) {
    if (!over) return;
    const from = findColumn(String(a.id));
    const to = findColumn(String(over.id));
    if (!from || !to || from === to) return;
    setItems((prev) => {
      const moving = prev[from].find((t) => t.id === a.id)!;
      const target = prev[to];
      const overIndex = target.findIndex((t) => t.id === over.id);
      const insertAt = overIndex >= 0 ? overIndex : target.length;
      return {
        ...prev,
        [from]: prev[from].filter((t) => t.id !== a.id),
        [to]: [...target.slice(0, insertAt), { ...moving, columnId: to }, ...target.slice(insertAt)],
      };
    });
  }

  async function onDragEnd({ active: a, over }: DragEndEvent) {
    const start = origin.current;
    setActive(null);
    origin.current = null;
    const col = findColumn(String(a.id));
    if (!over || !col || !start) return setItems(group(board));

    let list = items[col];
    const oldIndex = list.findIndex((t) => t.id === a.id);
    const overIndex = list.findIndex((t) => t.id === over.id);
    if (overIndex >= 0 && overIndex !== oldIndex) list = arrayMove(list, oldIndex, overIndex);
    const index = list.findIndex((t) => t.id === a.id);
    setItems((prev) => ({ ...prev, [col]: list }));

    if (col === start.columnId && index === start.index) return;
    try {
      await api(`/orgs/${org.id}/tasks/${a.id}/move`, { method: 'POST', body: { columnId: col, index } });
      onChanged();
    } catch (err) {
      toast.error('Could not move task', errorMessage(err));
      setItems(group(board));
    }
  }

  const activeColumn = active ? board.columns.find((c) => c.id === findColumn(active.id)) : undefined;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => {
      setActive(null);
      setItems(group(board));
    }}>
      <div className="flex h-full items-start gap-3.5 overflow-x-auto px-4 py-5 sm:px-7">
        {board.columns.map((c, i) => (
          <BoardColumnView
            key={c.id}
            column={c}
            dot={c.isDone ? '#10B981' : COLUMN_DOTS[i % COLUMN_DOTS.length]}
            columns={board.columns}
            tasks={items[c.id] ?? []}
            visible={filtering ? (visible[c.id] ?? []) : (items[c.id] ?? [])}
            board={board}
            canWrite={canWrite}
            canManage={can('board:manage') && !board.archivedAt}
            onOpenTask={onOpenTask}
            onChanged={onChanged}
          />
        ))}
        {can('board:manage') && !board.archivedAt && <AddColumn projectId={board.id} onCreated={onChanged} />}
      </div>
      <DragOverlay>{active ? <TaskCard task={active} projectKey={board.key} done={!!activeColumn?.isDone} overlay /> : null}</DragOverlay>
    </DndContext>
  );
}

function AddColumn({ projectId, onCreated }: { projectId: string; onCreated(): void }) {
  const { org } = useOrg();
  return (
    <button
      className="flex w-[272px] shrink-0 items-center gap-2 rounded-xl border-2 border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500 hover:border-slate-300 hover:text-slate-700"
      onClick={async () => {
        const name = await promptDialog({ title: 'Add column', label: 'Column name', placeholder: 'e.g. QA', confirmLabel: 'Add column' });
        if (!name) return;
        try {
          await api(`/orgs/${org.id}/projects/${projectId}/columns`, { method: 'POST', body: { name } });
          onCreated();
        } catch (err) {
          toast.error('Could not add column', errorMessage(err));
        }
      }}
    >
      <Plus className="size-4" /> Add column
    </button>
  );
}
