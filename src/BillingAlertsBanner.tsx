import { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertCircle, AlertTriangle, CheckCircle, ChevronDown, ChevronUp, Info, ShieldAlert, Sliders, X } from 'lucide-react';
import { db } from './db';
import { useGroupsData } from './data';
import { chitMonthOn, sumBy, todayIso } from './engine/collections';
import {
  evaluateBillingAlerts,
  formatMetricUsage,
  getDefaultBillingPlan,
  type AlertSeverity,
  type BillingMetricType,
  type BillingQuota,
} from './engine/billingAlerts';
import Modal from './Modal';

export function useBillingUsage(): Partial<Record<BillingMetricType, number>> {
  const allGroups = useGroupsData();
  const today = todayIso();
  const thisMonth = today.slice(0, 7);

  const attachmentsTotalBytes = useLiveQuery(async () => {
    const list = await db.attachments.toArray();
    return list.reduce((acc, a) => acc + (a.size || 0), 0);
  }, []) ?? 0;

  return useMemo(() => {
    if (!allGroups) return {};

    // 1. Active running groups
    const runningGroups = allGroups.filter((d) => {
      const month = chitMonthOn(d.group.startDate, d.group.months, today);
      return month >= 1 && month <= d.group.months;
    }).length;

    // 2. Total members enrolled across all groups
    const totalMembers = sumBy(allGroups, (d) => d.members.length);

    // 3. Monthly payment volume collected in current YYYY-MM
    const realPayments = allGroups.flatMap((d) => d.payments.filter((p) => p.mode !== 'adjustment'));
    const monthlyVolume = sumBy(
      realPayments.filter((p) => (p.paidOn || '').slice(0, 7) === thisMonth),
      (p) => p.amount + (p.lateFee || 0),
    );

    return {
      active_groups: runningGroups,
      total_members: totalMembers,
      monthly_volume: monthlyVolume,
      storage_bytes: attachmentsTotalBytes,
      reminders_sent: 0, // In offline desktop app, tracked locally
    };
  }, [allGroups, today, thisMonth, attachmentsTotalBytes]);
}

export function useBillingQuotas(): Record<BillingMetricType, BillingQuota> {
  const [quotas] = useState<Record<BillingMetricType, BillingQuota>>(() => {
    try {
      const saved = localStorage.getItem('nila-billing-quotas');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return getDefaultBillingPlan().quotas;
  });

  return quotas;
}

export default function BillingAlertsBanner() {
  const usage = useBillingUsage();
  const quotas = useBillingQuotas();
  const [dismissed, setDismissed] = useState(false);
  const [showManager, setShowManager] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const alerts = useMemo(() => {
    return evaluateBillingAlerts(quotas, usage);
  }, [quotas, usage]);

  if (dismissed || alerts.length === 0) return null;

  // Pick the most severe alert for the headline banner
  const severityOrder: Record<AlertSeverity, number> = {
    exceeded: 4,
    critical: 3,
    warning: 2,
    info: 1,
  };

  const sortedAlerts = [...alerts].sort((a, b) => severityOrder[b.severity] - severityOrder[a.severity]);
  const primaryAlert = sortedAlerts[0];

  const getSeverityStyles = (sev: AlertSeverity) => {
    switch (sev) {
      case 'exceeded':
        return {
          bg: '#fef2f2',
          border: '#f87171',
          text: '#991b1b',
          badgeBg: '#fee2e2',
          icon: <ShieldAlert size={18} color="#b91c1c" aria-hidden />,
        };
      case 'critical':
        return {
          bg: '#fff7ed',
          border: '#fb923c',
          text: '#9a3412',
          badgeBg: '#ffedd5',
          icon: <AlertCircle size={18} color="#c2410c" aria-hidden />,
        };
      case 'warning':
        return {
          bg: '#fffbeb',
          border: '#fcd34d',
          text: '#92400e',
          badgeBg: '#fef3c7',
          icon: <AlertTriangle size={18} color="#d97706" aria-hidden />,
        };
      case 'info':
      default:
        return {
          bg: '#eff6ff',
          border: '#93c5fd',
          text: '#1e40af',
          badgeBg: '#dbeafe',
          icon: <Info size={18} color="#2563eb" aria-hidden />,
        };
    }
  };

  const style = getSeverityStyles(primaryAlert.severity);

  return (
    <>
      <aside
        aria-label="Billing and usage alerts"
        style={{
          background: style.bg,
          border: `1px solid ${style.border}`,
          borderRadius: 'var(--r-md, 10px)',
          padding: '10px 16px',
          marginBottom: 16,
          boxShadow: 'var(--shadow-sm, 0 1px 2px rgba(0,0,0,0.05))',
          color: style.text,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 260 }}>
            {style.icon}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14 }}>{primaryAlert.title}</strong>
                <span
                  style={{
                    background: style.badgeBg,
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    padding: '1px 6px',
                    borderRadius: 4,
                  }}
                >
                  {primaryAlert.severity} ({primaryAlert.percentage}%)
                </span>
              </div>
              <div style={{ fontSize: 13, marginTop: 2, opacity: 0.95 }}>
                {primaryAlert.message}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-utility btn-sm"
              onClick={() => setShowManager(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: '#fff',
                border: '1px solid currentColor',
                color: style.text,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              <Sliders size={13} aria-hidden />
              <span>Usage Details ({alerts.length})</span>
            </button>

            {sortedAlerts.length > 1 && (
              <button
                type="button"
                className="btn btn-utility btn-sm"
                onClick={() => setExpanded(!expanded)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  background: 'transparent',
                  border: 'none',
                  color: style.text,
                  fontSize: 12,
                }}
              >
                {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                <span>{expanded ? 'Collapse' : `+${sortedAlerts.length - 1} more`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDismissed(true)}
              title="Dismiss alert for this session"
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: style.text,
                padding: 4,
                display: 'inline-flex',
                alignItems: 'center',
                opacity: 0.7,
              }}
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>

        {/* Expanded alert list if multiple metrics triggered */}
        {expanded && sortedAlerts.length > 1 && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${style.border}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sortedAlerts.slice(1).map((a) => {
              const itemStyle = getSeverityStyles(a.severity);
              return (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {itemStyle.icon}
                    <span><strong>{a.label}:</strong> {a.message}</span>
                  </div>
                  <span style={{ fontWeight: 600 }}>{a.percentage}%</span>
                </div>
              );
            })}
          </div>
        )}
      </aside>

      {/* Usage & Quota Details Modal */}
      {showManager && (
        <Modal title="Resource Usage & Billing Quotas" onRequestClose={() => setShowManager(false)} wide>
          <p className="muted" style={{ marginTop: 0 }}>
            Usage thresholds and billing limits for your chit fund operations. Proactive alerts fire when consumption reaches 50%, 80%, 90%, and 100% capacity.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, margin: '16px 0' }}>
            {(Object.entries(quotas) as [BillingMetricType, BillingQuota][]).map(([key, q]) => {
              const current = usage[key] ?? 0;
              const pct = q.limit > 0 ? Math.min(100, Math.round((current / q.limit) * 100)) : 100;
              const formatted = formatMetricUsage(key, current, q.limit);
              const isOver = current >= q.limit;
              const isWarn = pct >= 80;

              return (
                <div
                  key={key}
                  style={{
                    border: '1px solid var(--hairline-soft, #e5e7eb)',
                    borderRadius: 8,
                    padding: '12px 14px',
                    background: 'var(--canvas, #fff)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <div>
                      <strong style={{ fontSize: 14 }}>{q.label}</strong>
                      <span className="muted small" style={{ marginLeft: 8 }}>
                        (Limit: {q.limit > 0 ? (key === 'monthly_volume' ? `₹${q.limit.toLocaleString('en-IN')}` : key === 'storage_bytes' ? `${Math.round(q.limit / 1048576)} MB` : `${q.limit} ${q.unit}`) : 'No limit'})
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13, color: isOver ? 'var(--error, #e11d48)' : isWarn ? '#d97706' : 'var(--ink)' }}>
                      {formatted}
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div
                    style={{
                      height: 8,
                      width: '100%',
                      background: 'var(--surface-soft, #f3f4f6)',
                      borderRadius: 4,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${pct}%`,
                        background: isOver ? '#ef4444' : isWarn ? '#f59e0b' : '#3b82f6',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 11, color: 'var(--muted)' }}>
                    <span>0%</span>
                    <span>50% Info</span>
                    <span>80% Warning</span>
                    <span>90% Critical</span>
                    <span>100% Limit</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setShowManager(false)}>
              <CheckCircle size={15} aria-hidden /> Close
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
