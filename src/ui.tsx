import React from 'react';
import { STATUS_LABEL, type MonthStatus } from './engine/collections';

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="value">{value}</div>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}

const STATUS_CLASS: Record<MonthStatus, string> = { paid: 'pill-full', part: 'pill-dup', due: 'pill-neutral', late: 'pill-err' };

export const StatusPill = ({ status }: { status: MonthStatus }) => <span className={`pill ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>;

/** 2026-03-08 → 08-03-2026 */
export const fmtDate = (iso: string) => (iso ? iso.split('-').reverse().join('-') : '');

/**
 * Icon-only action button for table rows. The label shows as a tooltip on hover / keyboard focus
 * and is read out by screen readers. tone: primary (main action), whatsapp, danger.
 */
export function IconAction({ icon: Icon, label, onClick, tone, badge, disabled }: { icon: React.ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' | 'false'; [k: string]: unknown }>; label: string; onClick: () => void; tone?: 'primary' | 'whatsapp' | 'danger'; badge?: number; disabled?: boolean }) {
  return (
    <button type="button" className={`icon-action${tone ? ` tone-${tone}` : ''}`} aria-label={label} data-tip={label} onClick={onClick} disabled={disabled}>
      <Icon size={16} strokeWidth={1.9} aria-hidden />
      {badge !== undefined && badge > 1 && <span className="icon-badge" aria-hidden>{badge}</span>}
    </button>
  );
}

/** A row of IconActions, right-aligned. */
export const IconActions = ({ children }: { children: import('react').ReactNode }) => <div className="icon-actions">{children}</div>;

/** On/off switch (Airbnb style). */
export function Switch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string }) {
  return (
    <button type="button" id={id} role="switch" aria-checked={checked} className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="switch-track" aria-hidden><span className="switch-thumb" /></span>
      <span className="switch-label">{label}</span>
    </button>
  );
}
