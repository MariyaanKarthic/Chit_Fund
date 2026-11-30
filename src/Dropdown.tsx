import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// Airbnb-style dropdowns (see DESIGN.md): a pill trigger with a chevron that flips when open,
// and a rounded white panel with the soft shadow. Options are pill "chips" (or a list for long
// lists, with a search box). Filters can confirm with "Clear" and "Show N results".

type Placement = { top: number; left: number; width: number; maxHeight: number; above: boolean };

/** Panel position under (or above) the trigger, kept inside the window. */
function place(trigger: HTMLElement, minWidth: number, maxWidth: number): Placement {
  const r = trigger.getBoundingClientRect();
  const gap = 8;
  const width = Math.min(Math.max(r.width, minWidth), maxWidth, window.innerWidth - 16);
  const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
  const below = window.innerHeight - r.bottom - gap - 8;
  const aboveSpace = r.top - gap - 8;
  const above = below < 260 && aboveSpace > below;
  const maxHeight = Math.max(160, Math.min(520, above ? aboveSpace : below));
  return { top: above ? r.top - gap : r.bottom + gap, left, width, maxHeight, above };
}

/** Focusable options inside a panel, in order. */
const focusables = (panel: HTMLElement | null) =>
  panel ? [...panel.querySelectorAll<HTMLElement>('[data-option]:not([aria-disabled="true"]), [data-focusable]')] : [];

function moveFocus(panel: HTMLElement | null, e: KeyboardEvent) {
  const items = focusables(panel);
  if (!items.length) return;
  const i = items.indexOf(document.activeElement as HTMLElement);
  const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
  if (e.key === 'Home') items[0].focus();
  else if (e.key === 'End') items[items.length - 1].focus();
  else if (step) items[(i + step + items.length) % items.length].focus();
  else return;
  e.preventDefault();
}

export interface PopoverProps {
  /** Text (and icon) on the trigger. */
  label: ReactNode;
  icon?: LucideIcon;
  /** Small dark count on the trigger, e.g. number of active filters. */
  badge?: number;
  /** 'pill' for toolbars and filters, 'field' for form fields (full width, input-like). */
  variant?: 'pill' | 'field';
  ariaLabel?: string;
  /** listbox for choices, menu for actions, dialog for anything else. */
  role?: 'listbox' | 'menu' | 'dialog';
  disabled?: boolean;
  minWidth?: number;
  maxWidth?: number;
  className?: string;
  /** Panel contents. `close(focusTrigger)` closes it. */
  children: (close: (focusTrigger?: boolean) => void) => ReactNode;
  onOpenChange?: (open: boolean) => void;
}

export function Popover({ label, icon: Icon, badge, variant = 'pill', ariaLabel, role = 'dialog', disabled, minWidth = 220, maxWidth = 460, className = '', children, onOpenChange }: PopoverProps) {
  const [open, setOpenState] = useState(false);
  const [pos, setPos] = useState<Placement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const setOpen = (v: boolean) => {
    setOpenState(v);
    onOpenChange?.(v);
  };
  const close = (focusTrigger = true) => {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  };

  // Position, and keep it right while scrolling or resizing.
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const update = () => trigger.current && setPos(place(trigger.current, minWidth, maxWidth));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, minWidth, maxWidth]);

  // Close on a click outside; focus the selected (or first) option when opening.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || trigger.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    const id = requestAnimationFrame(() => {
      const p = panel.current;
      if (!p || p.contains(document.activeElement)) return;
      const target = p.querySelector<HTMLElement>('[data-autofocus]') ?? p.querySelector<HTMLElement>('[aria-selected="true"]:not([aria-disabled="true"])') ?? focusables(p)[0];
      target?.focus();
    });
    return () => {
      document.removeEventListener('mousedown', onDown);
      cancelAnimationFrame(id);
    };
  }, [open]);

  // Inside a popup <dialog> the panel must live in that dialog to appear above it.
  const host = trigger.current?.closest('dialog') ?? document.body;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`dd-trigger dd-${variant} ${open ? 'open' : ''} ${badge ? 'active' : ''} ${className}`}
        aria-haspopup={role}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {Icon && <Icon size={16} aria-hidden className="dd-lead" />}
        <span className="dd-label">{label}</span>
        {badge ? <span className="dd-badge" aria-label={`${badge} selected`}>{badge}</span> : null}
        <ChevronDown size={16} aria-hidden className="dd-chevron" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panel}
            id={panelId}
            className={`dd-panel ${pos.above ? 'above' : ''}`}
            role={role === 'dialog' ? 'dialog' : undefined}
            style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight, transform: pos.above ? 'translateY(-100%)' : undefined }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation(); // do not close a surrounding popup dialog
                close(true);
              } else if (e.key === 'Tab') {
                setOpen(false);
              } else if (!(e.target as HTMLElement).matches('input[type="search"], input[type="text"]') || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                moveFocus(panel.current, e);
              }
            }}
          >
            {children(close)}
          </div>,
          host,
        )}
    </>
  );
}

// ---------------------------------------------------------------- Select

export interface Option<V extends string | number> {
  value: V;
  label: string;
  icon?: LucideIcon;
  hint?: string; // small text after the label
  disabled?: boolean;
  title?: string; // why it is disabled, etc.
}

interface BaseSelectProps<V extends string | number> {
  options: Option<V>[];
  /** Trigger text when nothing is chosen. */
  placeholder?: string;
  /** Name of the field, for screen readers and the trigger when nothing is chosen ("Mode"). */
  label: string;
  variant?: 'pill' | 'field';
  /** Chips (default for short lists) or a vertical list (default for long lists). */
  layout?: 'chips' | 'list';
  /** Search box in the panel (default on for more than 12 options). */
  searchable?: boolean;
  icon?: LucideIcon;
  disabled?: boolean;
  className?: string;
  /** Filter footer: "Clear" and "Show N results", applied only when that button is pressed. */
  results?: { count: (value: V[]) => number; noun?: [string, string] };
}

type SingleProps<V extends string | number> = BaseSelectProps<V> & { multiple?: false; value: V | null; onChange: (v: V) => void; clearValue?: V };
type MultiProps<V extends string | number> = BaseSelectProps<V> & { multiple: true; value: V[]; onChange: (v: V[]) => void };

/** Airbnb-style select: pill or field trigger, chips or list, single or multiple, optional results footer. */
export function Select<V extends string | number>(props: SingleProps<V> | MultiProps<V>) {
  const { options, placeholder, label, variant = 'pill', icon, disabled, className, results } = props;
  const layout = props.layout ?? (options.length > 24 ? 'list' : 'chips');
  const searchable = props.searchable ?? options.length > 12;
  const current: V[] = props.multiple ? props.value : props.value === null || props.value === undefined ? [] : [props.value];
  const [pending, setPending] = useState<V[]>(current);
  const [query, setQuery] = useState('');

  const chosen = options.filter((o) => current.includes(o.value));
  const isClearValue = !props.multiple && props.clearValue !== undefined && current[0] === props.clearValue;
  const triggerText = chosen.length === 0 || isClearValue ? placeholder ?? label : props.multiple ? chosen.map((c) => c.label).join(', ') : chosen[0].label;
  const TriggerIcon = !props.multiple && chosen[0]?.icon && !isClearValue ? chosen[0].icon : icon;
  const badge = results ? (props.multiple ? current.length : isClearValue || current.length === 0 ? 0 : 1) : undefined;

  const shown = query.trim() ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())) : options;
  const selection = results ? pending : current;

  function pick(v: V, close: (f?: boolean) => void) {
    if (props.multiple) {
      const next = selection.includes(v) ? selection.filter((x) => x !== v) : [...selection, v];
      if (results) setPending(next);
      else props.onChange(next);
      return;
    }
    if (results) {
      setPending([v]);
      return;
    }
    props.onChange(v);
    close(true);
  }

  function apply(close: (f?: boolean) => void) {
    if (props.multiple) props.onChange(pending);
    else if (pending.length) props.onChange(pending[0]);
    else if (props.clearValue !== undefined) props.onChange(props.clearValue);
    close(true);
  }

  function clear() {
    setPending(props.multiple ? [] : props.clearValue !== undefined ? [props.clearValue] : []);
  }

  return (
    <Popover
      label={triggerText}
      icon={TriggerIcon}
      badge={badge}
      variant={variant}
      role="listbox"
      ariaLabel={`${label}: ${chosen.length && !isClearValue ? chosen.map((c) => c.label).join(', ') : placeholder ?? 'none'}`}
      disabled={disabled}
      className={`${chosen.length === 0 && variant === 'field' ? 'placeholder' : ''} ${className ?? ''}`}
      minWidth={layout === 'chips' ? 300 : 240}
      maxWidth={layout === 'chips' ? 460 : 420}
      onOpenChange={(open) => {
        if (open) {
          setPending(current);
          setQuery('');
        }
      }}
    >
      {(close) => (
        <>
          {searchable && (
            <div className="dd-search">
              <Search size={16} aria-hidden />
              <input type="search" value={query} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} data-autofocus onChange={(e) => setQuery(e.target.value)} />
            </div>
          )}
          <div className={`dd-options dd-${layout}`} role="listbox" aria-label={label} aria-multiselectable={props.multiple || undefined}>
            {shown.map((o) => {
              const selected = selection.includes(o.value);
              const OptIcon = o.icon;
              return (
                <div
                  key={String(o.value)}
                  role="option"
                  data-option
                  tabIndex={-1}
                  aria-selected={selected}
                  aria-disabled={o.disabled || undefined}
                  title={o.title}
                  className={`dd-option ${selected ? 'selected' : ''} ${o.disabled ? 'disabled' : ''}`}
                  onClick={() => !o.disabled && pick(o.value, close)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !o.disabled) {
                      e.preventDefault();
                      pick(o.value, close);
                    }
                  }}
                >
                  {OptIcon && <OptIcon size={18} strokeWidth={1.75} aria-hidden />}
                  <span className="dd-option-label">{o.label}</span>
                  {o.hint && <span className="dd-hint">{o.hint}</span>}
                  {layout === 'list' && selected && <Check size={16} aria-hidden className="dd-check" />}
                </div>
              );
            })}
            {shown.length === 0 && <div className="dd-empty muted">No match for "{query}".</div>}
          </div>
          {results && (
            <div className="dd-footer">
              <button type="button" className="dd-clear" data-focusable onClick={clear}>Clear</button>
              <button type="button" className="dd-apply" data-focusable onClick={() => apply(close)}>
                Show {results.count(pending)} {results.count(pending) === 1 ? results.noun?.[0] ?? 'result' : results.noun?.[1] ?? 'results'}
              </button>
            </div>
          )}
        </>
      )}
    </Popover>
  );
}

/** On/off chip, e.g. "Organiser month" in a filter row. */
export function ToggleChip({ on, onChange, label, icon: Icon }: { on: boolean; onChange: (v: boolean) => void; label: string; icon?: LucideIcon }) {
  return (
    <button type="button" className={`dd-trigger dd-pill dd-toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(!on)}>
      {Icon && <Icon size={16} aria-hidden className="dd-lead" />}
      <span className="dd-label">{label}</span>
      {on && <Check size={15} aria-hidden />}
    </button>
  );
}
