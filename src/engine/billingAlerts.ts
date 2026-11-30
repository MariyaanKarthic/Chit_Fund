import { inr } from './schedule';

export type BillingMetricType =
  | 'active_groups'
  | 'total_members'
  | 'monthly_volume'
  | 'storage_bytes'
  | 'reminders_sent';

export type AlertSeverity = 'info' | 'warning' | 'critical' | 'exceeded';

export interface BillingThreshold {
  percentage: number;
  severity: AlertSeverity;
}

export interface BillingQuota {
  metric: BillingMetricType;
  label: string;
  limit: number;
  unit: string;
  period?: 'monthly' | 'total';
  thresholds: BillingThreshold[];
}

export interface BillingAlert {
  id: string;
  metric: BillingMetricType;
  label: string;
  severity: AlertSeverity;
  current: number;
  limit: number;
  unit: string;
  percentage: number;
  thresholdPercentage: number;
  title: string;
  message: string;
  timestamp: number;
}

export interface BillingPlanConfig {
  planName: string;
  quotas: Record<BillingMetricType, BillingQuota>;
}

export function getDefaultBillingPlan(): BillingPlanConfig {
  return {
    planName: 'Standard Plan',
    quotas: {
      active_groups: {
        metric: 'active_groups',
        label: 'Active Chit Groups',
        limit: 5,
        unit: 'groups',
        thresholds: [
          { percentage: 50, severity: 'info' },
          { percentage: 80, severity: 'warning' },
          { percentage: 90, severity: 'critical' },
          { percentage: 100, severity: 'exceeded' },
        ],
      },
      total_members: {
        metric: 'total_members',
        label: 'Enrolled Members',
        limit: 100,
        unit: 'members',
        thresholds: [
          { percentage: 80, severity: 'warning' },
          { percentage: 100, severity: 'exceeded' },
        ],
      },
      monthly_volume: {
        metric: 'monthly_volume',
        label: 'Monthly Processed Volume',
        limit: 1000000,
        unit: '₹',
        period: 'monthly',
        thresholds: [
          { percentage: 80, severity: 'warning' },
          { percentage: 90, severity: 'critical' },
          { percentage: 100, severity: 'exceeded' },
        ],
      },
      storage_bytes: {
        metric: 'storage_bytes',
        label: 'Attachment & Receipt Storage',
        limit: 104857600, // 100 MB
        unit: 'bytes',
        thresholds: [
          { percentage: 50, severity: 'info' },
          { percentage: 80, severity: 'warning' },
          { percentage: 90, severity: 'critical' },
          { percentage: 100, severity: 'exceeded' },
        ],
      },
      reminders_sent: {
        metric: 'reminders_sent',
        label: 'Notification Reminders',
        limit: 500,
        unit: 'reminders',
        period: 'monthly',
        thresholds: [
          { percentage: 80, severity: 'warning' },
          { percentage: 100, severity: 'exceeded' },
        ],
      },
    },
  };
}

/**
 * Formats a metric's consumption into a clean human-readable string.
 */
export function formatMetricUsage(
  metric: BillingMetricType,
  current: number,
  limit: number,
): string {
  const safeCurrent = Math.max(0, current);
  const percentage = limit > 0 ? Math.round((safeCurrent / limit) * 100) : 100;

  if (metric === 'monthly_volume') {
    return `${inr(safeCurrent)} / ${inr(limit)} (${percentage}%)`;
  }

  if (metric === 'storage_bytes') {
    const curMb = (safeCurrent / (1024 * 1024)).toFixed(1);
    const limMb = (limit / (1024 * 1024)).toFixed(1);
    return `${curMb} MB / ${limMb} MB (${percentage}%)`;
  }

  const unit = metric === 'active_groups' ? 'groups' : metric === 'total_members' ? 'members' : 'reminders';
  return `${safeCurrent} of ${limit} ${unit} (${percentage}%)`;
}

/**
 * Evaluates current consumption against quota thresholds and returns triggered alerts.
 */
export function evaluateBillingAlerts(
  quotas: Record<BillingMetricType, BillingQuota>,
  currentUsage: Partial<Record<BillingMetricType, number>>,
): BillingAlert[] {
  const alerts: BillingAlert[] = [];
  const now = Date.now();

  for (const [key, quota] of Object.entries(quotas) as [BillingMetricType, BillingQuota][]) {
    const rawVal = currentUsage[key];
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal <= 0) {
      continue;
    }
    const current = Math.max(0, rawVal);

    let percentage = 0;
    if (quota.limit <= 0) {
      percentage = 100;
    } else {
      percentage = Math.round((current / quota.limit) * 100);
    }

    // Sort thresholds descending to find the highest triggered threshold
    const sortedThresholds = [...quota.thresholds].sort((a, b) => b.percentage - a.percentage);
    let breached = sortedThresholds.find((t) => percentage >= t.percentage);

    // If usage reached or exceeded 100%, always trigger 'exceeded' alert even if thresholds omitted 100%
    if (!breached && percentage >= 100) {
      breached = { percentage: 100, severity: 'exceeded' };
    }

    if (!breached) continue;

    const severity: AlertSeverity = percentage >= 100 ? 'exceeded' : breached.severity;
    const usageStr = formatMetricUsage(key, current, quota.limit);

    let title = '';
    let message = '';

    if (severity === 'exceeded') {
      const overage = quota.limit > 0 ? current - quota.limit : current;
      title = `Quota Exceeded: ${quota.label}`;
      message = `You have exceeded your ${quota.label} limit (${usageStr}). Over limit by ${overage} ${quota.unit}. Please upgrade your plan or archive completed records.`;
    } else if (severity === 'critical') {
      title = `Critical Usage: ${quota.label}`;
      message = `High usage alert: ${quota.label} has reached ${percentage}% of quota (${usageStr}). Approaching maximum capacity.`;
    } else if (severity === 'warning') {
      title = `Usage Warning: ${quota.label}`;
      message = `${quota.label} has reached ${percentage}% of plan limit (${usageStr}).`;
    } else {
      title = `Usage Notice: ${quota.label}`;
      message = `${quota.label} is at ${percentage}% (${usageStr}).`;
    }

    alerts.push({
      id: `alert-${key}-${breached.percentage}`,
      metric: key,
      label: quota.label,
      severity,
      current,
      limit: quota.limit,
      unit: quota.unit,
      percentage,
      thresholdPercentage: breached.percentage,
      title,
      message,
      timestamp: now,
    });
  }

  return alerts;
}
