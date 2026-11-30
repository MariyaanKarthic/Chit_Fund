import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * Popup dialog. It opens when rendered, so the parent shows it with {open && <Modal …/>}.
 * Escape, the × button and a click on the dim backdrop all call onRequestClose,
 * so the parent can ask before throwing away unsaved changes.
 * The first field inside gets focus (or the element marked data-autofocus).
 */
export default function Modal({ title, onRequestClose, children, wide = false }: { title: string; onRequestClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const mounted = useRef(false);

  useEffect(() => {
    const d = ref.current!;
    mounted.current = true;
    if (!d.open) d.showModal();
    (d.querySelector<HTMLElement>('[data-autofocus]') ?? d.querySelector<HTMLElement>('input, select, textarea'))?.focus();
    return () => {
      mounted.current = false;
      d.close();
    };
  }, []);

  // Chromium closes a dialog on a repeated Escape even when we cancel it.
  // If the parent kept us open (the user chose to keep editing), open again.
  const reopenIfStillShown = () =>
    setTimeout(() => {
      const d = ref.current;
      if (mounted.current && d && !d.open) d.showModal();
    }, 0);

  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'modal-wide' : ''}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // Escape: let the parent decide
        onRequestClose();
      }}
      onClose={reopenIfStillShown}
      onKeyDown={(e) => {
        // Handle Escape ourselves so the browser never closes the dialog on its own.
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!e.repeat) onRequestClose();
        }
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onRequestClose(); // click on the backdrop
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="modal-close" aria-label="Close" onClick={onRequestClose}>×</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
