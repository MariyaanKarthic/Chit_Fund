import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Trash2 } from 'lucide-react';

/**
 * The app's own alert and confirm popups (Airbnb style), used instead of the browser's
 * alert() / confirm() boxes. Call from anywhere:
 *   await showAlert({ title: 'Cannot remove member', message: '…' });
 *   if (!(await askConfirm({ title: 'Remove member?', message: '…', confirmLabel: 'Remove', tone: 'danger' }))) return;
 * <AlertHost /> (rendered once in main.tsx) shows them, one at a time, above any open popup.
 */
export type AlertTone = 'info' | 'warning' | 'danger' | 'success';

export interface AlertOptions {
  title: string;
  message?: ReactNode;
  /** Names or lines shown as a short list under the message. */
  list?: string[];
  /** Smaller note under the list, e.g. what will be kept. */
  note?: ReactNode;
  tone?: AlertTone;
}

export interface ConfirmOptions extends AlertOptions {
  confirmLabel?: string;
  cancelLabel?: string;
}

type Request = ConfirmOptions & { id: number; mode: 'alert' | 'confirm'; resolve: (ok: boolean) => void };

let queue: Request[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function push(mode: Request['mode'], opts: ConfirmOptions) {
  return new Promise<boolean>((resolve) => {
    queue = [...queue, { ...opts, id: nextId++, mode, resolve }];
    emit();
  });
}

function settle(id: number, ok: boolean) {
  const r = queue.find((x) => x.id === id);
  if (!r) return;
  queue = queue.filter((x) => x.id !== id);
  emit();
  r.resolve(ok);
}

/** A message with one "OK" button. Resolves when it is closed. */
export const showAlert = (opts: AlertOptions) => push('alert', { tone: 'warning', ...opts }).then(() => undefined);

/** A question with Cancel and a confirm button. Resolves true only when the confirm button is pressed. */
export const askConfirm = (opts: ConfirmOptions) => push('confirm', { tone: 'warning', ...opts });

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function AlertHost() {
  const current = useSyncExternalStore(subscribe, () => queue[0]);
  return current ? <AlertDialog key={current.id} req={current} /> : null;
}

const ICONS = { info: Info, warning: AlertTriangle, danger: Trash2, success: CheckCircle2 };

function AlertDialog({ req }: { req: Request }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const tone = req.tone ?? 'warning';
  const Icon = ICONS[tone];
  const cancel = () => settle(req.id, false);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal(); // top layer: above any popup that is already open
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => d.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="alert-dialog"
      role={req.mode === 'confirm' ? 'alertdialog' : 'dialog'}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation(); // never also close the popup underneath
          if (!e.repeat) cancel();
        }
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) cancel();
      }}
    >
      <div className={`alert-panel alert-${tone}`}>
        <span className="alert-icon" aria-hidden>
          <Icon size={22} strokeWidth={2} />
        </span>
        <h2 id={titleId} className="alert-title">{req.title}</h2>
        <div id={bodyId} className="alert-body">
          {req.message && <p>{req.message}</p>}
          {req.list && req.list.length > 0 && (
            <ul className="alert-list">
              {req.list.slice(0, 8).map((x, i) => (
                <li key={i}>{x}</li>
              ))}
              {req.list.length > 8 && <li className="alert-more">and {req.list.length - 8} more</li>}
            </ul>
          )}
          {req.note && <p className="alert-note">{req.note}</p>}
        </div>
        <div className="alert-actions">
          {req.mode === 'confirm' ? (
            <>
              <button type="button" className="btn btn-secondary" onClick={cancel}>
                {req.cancelLabel ?? 'Cancel'}
              </button>
              <button type="button" className={`btn ${tone === 'danger' ? 'btn-danger-solid' : 'btn-primary'}`} data-autofocus onClick={() => settle(req.id, true)}>
                {req.confirmLabel ?? 'OK'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-dark" data-autofocus onClick={() => settle(req.id, true)}>
              {req.confirmLabel ?? 'Got it'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
