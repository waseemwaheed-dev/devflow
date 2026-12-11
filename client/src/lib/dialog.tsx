import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { AlertTriangle, X } from 'lucide-react';

/**
 * In-app replacements for the browser's confirm() and prompt():
 *   if (!(await confirmDialog({ title: 'Delete?', danger: true }))) return;
 *   const name = await promptDialog({ title: 'Rename column', defaultValue: 'To do' });
 * Render <DialogHost /> once, next to <Toaster />.
 */

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red button and warning icon for destructive actions. */
  danger?: boolean;
}
interface PromptOptions {
  title: string;
  message?: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  inputType?: 'text' | 'number';
  /** Allow an empty answer (e.g. "blank for none"). */
  allowEmpty?: boolean;
}
type Request =
  | { kind: 'confirm'; opts: ConfirmOptions; resolve(v: boolean): void }
  | { kind: 'prompt'; opts: PromptOptions; resolve(v: string | null): void };

let current: Request | null = null;
const queue: Request[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

function open(r: Request) {
  if (current) queue.push(r);
  else current = r;
  emit();
}
function close() {
  current = queue.shift() ?? null;
  emit();
}

export const confirmDialog = (opts: ConfirmOptions) => new Promise<boolean>((resolve) => open({ kind: 'confirm', opts, resolve }));
export const promptDialog = (opts: PromptOptions) => new Promise<string | null>((resolve) => open({ kind: 'prompt', opts, resolve }));

const BTN = 'h-9 rounded-lg px-4 text-[13px] font-semibold transition disabled:opacity-50';

export function DialogHost() {
  const req = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => current,
  );
  const [value, setValue] = useState('');
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!req) return;
    setValue(req.kind === 'prompt' ? (req.opts.defaultValue ?? '') : '');
    if (req.kind === 'confirm') setTimeout(() => confirmRef.current?.focus(), 0);
  }, [req]);

  const cancel = () => {
    if (!req) return;
    if (req.kind === 'confirm') req.resolve(false);
    else req.resolve(null);
    close();
  };

  // Escape closes only this dialog, not a modal underneath it (e.g. the task modal).
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      cancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [req]);

  if (!req) return null;
  const { opts } = req;
  const danger = req.kind === 'confirm' && req.opts.danger;
  const canSubmit = req.kind === 'confirm' || req.opts.allowEmpty || value.trim() !== '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (req.kind === 'confirm') req.resolve(true);
    else req.resolve(value.trim());
    close();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-slate-900/40 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <form role="alertdialog" aria-modal aria-labelledby="dlg-title" onSubmit={submit} className="card w-full max-w-md shadow-xl">
        <div className="flex items-start gap-3 px-5 pt-5">
          {danger && (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600" aria-hidden>
              <AlertTriangle className="size-[18px]" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 id="dlg-title" className="text-base font-semibold">{opts.title}</h2>
            {opts.message && <p className="mt-1.5 text-sm text-slate-600">{opts.message}</p>}
          </div>
          <button type="button" onClick={cancel} className="btn-ghost -mt-1 -mr-2 p-1.5" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>

        {req.kind === 'prompt' && (
          <div className="px-5 pt-4">
            {req.opts.label && <label htmlFor="dlg-input" className="mb-1.5 block text-[13px] font-medium">{req.opts.label}</label>}
            <input
              id="dlg-input"
              autoFocus
              type={req.opts.inputType ?? 'text'}
              min={req.opts.inputType === 'number' ? 1 : undefined}
              value={value}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setValue(e.target.value)}
              placeholder={req.opts.placeholder}
              aria-label={req.opts.label ?? opts.title}
              className="box-border h-10 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none"
            />
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
          <button type="button" onClick={cancel} className={`${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}>
            {(req.kind === 'confirm' && req.opts.cancelLabel) || 'Cancel'}
          </button>
          <button ref={confirmRef} disabled={!canSubmit} className={`${BTN} text-white ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
            {opts.confirmLabel ?? (req.kind === 'confirm' ? 'Confirm' : 'Save')}
          </button>
        </div>
      </form>
    </div>
  );
}
