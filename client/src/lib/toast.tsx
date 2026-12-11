import { useSyncExternalStore } from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';

type Kind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  kind: Kind;
  title: string;
  body?: string;
}

let toasts: Toast[] = [];
let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

function push(kind: Kind, title: string, body?: string) {
  const id = nextId++;
  toasts = [...toasts, { id, kind, title, body }].slice(-4);
  emit();
  setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 4000);
}
function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  success: (title: string, body?: string) => push('success', title, body),
  error: (title: string, body?: string) => push('error', title, body),
  info: (title: string, body?: string) => push('info', title, body),
};

const ICONS = { success: CheckCircle2, error: XCircle, info: Info };
const COLORS = { success: 'text-emerald-600', error: 'text-red-600', info: 'text-brand-600' };

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => toasts,
  );
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-80 flex-col gap-2" aria-live="polite">
      {list.map((t) => {
        const Icon = ICONS[t.kind];
        return (
          <div key={t.id} className="card pointer-events-auto flex items-start gap-3 p-3 shadow-lg">
            <Icon className={`mt-0.5 size-5 shrink-0 ${COLORS[t.kind]}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.title}</p>
              {t.body && <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{t.body}</p>}
            </div>
            <button onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
