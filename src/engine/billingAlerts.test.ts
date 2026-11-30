import { describe, expect, it } from 'vitest';
import {
  evaluateBillingAlerts,
  formatMetricUsage,
  getDefaultBillingPlan,
  type BillingMetricType,
  type BillingQuota,
} from './billingAlerts';

describe('Usage-Based Billing Alerts Engine', () => {
  const standardQuotas: Record<BillingMetricType, BillingQuota> = {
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
  };

  describe('evaluateBillingAlerts()', () => {
    it('returns empty alert list when all consumption is below thresholds', () => {
      const usage = {
        active_groups: 2, // 40%
        total_members: 30, // 30%
        monthly_volume: 200000, // 20%
        storage_bytes: 10485760, // 10%
        reminders_sent: 50, // 10%
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      expect(alerts).toEqual([]);
    });

    it('triggers info alert when crossing 50% threshold', () => {
      const usage = {
        active_groups: 3, // 60% (above 50%)
        total_members: 20,
        monthly_volume: 100000,
        storage_bytes: 52428800, // 50%
        reminders_sent: 10,
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      const groupAlert = alerts.find((a) => a.metric === 'active_groups');

      expect(groupAlert).toBeDefined();
      expect(groupAlert?.severity).toBe('info');
      expect(groupAlert?.percentage).toBe(60);
      expect(groupAlert?.thresholdPercentage).toBe(50);
      expect(groupAlert?.title).toContain('Active Chit Groups');
    });

    it('triggers warning alert when crossing 80% threshold', () => {
      const usage = {
        active_groups: 4, // 80%
        total_members: 85, // 85%
        monthly_volume: 820000, // 82%
        storage_bytes: 1000000,
        reminders_sent: 20,
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      const volumeAlert = alerts.find((a) => a.metric === 'monthly_volume');

      expect(volumeAlert).toBeDefined();
      expect(volumeAlert?.severity).toBe('warning');
      expect(volumeAlert?.percentage).toBe(82);
      expect(volumeAlert?.thresholdPercentage).toBe(80);
      expect(volumeAlert?.message).toContain('82%');
    });

    it('triggers critical alert when crossing 90% threshold', () => {
      const usage = {
        active_groups: 2,
        total_members: 95, // 95%
        monthly_volume: 950000, // 95%
        storage_bytes: 1000000,
        reminders_sent: 20,
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      const volumeAlert = alerts.find((a) => a.metric === 'monthly_volume');

      expect(volumeAlert).toBeDefined();
      expect(volumeAlert?.severity).toBe('critical');
      expect(volumeAlert?.percentage).toBe(95);
      expect(volumeAlert?.thresholdPercentage).toBe(90);
    });

    it('triggers exceeded alert when usage meets or exceeds 100% with overage calculation', () => {
      const usage = {
        active_groups: 6, // 120% (limit 5)
        total_members: 105, // 105% (limit 100)
        monthly_volume: 1250000, // 125% (limit 1,000,000)
        storage_bytes: 104857600, // exactly 100%
        reminders_sent: 510, // 102%
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);

      const groupAlert = alerts.find((a) => a.metric === 'active_groups');
      expect(groupAlert?.severity).toBe('exceeded');
      expect(groupAlert?.percentage).toBe(120);
      expect(groupAlert?.message).toContain('exceeded');

      const storageAlert = alerts.find((a) => a.metric === 'storage_bytes');
      expect(storageAlert?.severity).toBe('exceeded');
      expect(storageAlert?.percentage).toBe(100);
    });

    it('emits only the highest breached threshold for each metric', () => {
      const usage = {
        active_groups: 5, // 100% (breaches 50%, 80%, 90%, 100%)
        total_members: 0,
        monthly_volume: 0,
        storage_bytes: 0,
        reminders_sent: 0,
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      const groupAlerts = alerts.filter((a) => a.metric === 'active_groups');

      expect(groupAlerts.length).toBe(1);
      expect(groupAlerts[0].severity).toBe('exceeded');
    });

    it('handles zero limit edge case without NaN or throw', () => {
      const zeroQuota: Record<BillingMetricType, BillingQuota> = {
        ...standardQuotas,
        active_groups: {
          ...standardQuotas.active_groups,
          limit: 0,
        },
      };

      const usage = {
        active_groups: 1,
        total_members: 0,
        monthly_volume: 0,
        storage_bytes: 0,
        reminders_sent: 0,
      };

      const alerts = evaluateBillingAlerts(zeroQuota, usage);
      const groupAlert = alerts.find((a) => a.metric === 'active_groups');
      expect(groupAlert?.severity).toBe('exceeded');
      expect(groupAlert?.percentage).toBe(100);
    });

    it('handles zero or negative usage gracefully', () => {
      const usage = {
        active_groups: 0,
        total_members: -5,
        monthly_volume: 0,
        storage_bytes: 0,
        reminders_sent: 0,
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      expect(alerts).toEqual([]);
    });

    it('triggers exceeded alert when limit is reached even if thresholds array is empty', () => {
      const quotaWithNoThresholds: Record<BillingMetricType, BillingQuota> = {
        ...standardQuotas,
        active_groups: {
          ...standardQuotas.active_groups,
          limit: 5,
          thresholds: [],
        },
      };

      const usage = { active_groups: 6 };
      const alerts = evaluateBillingAlerts(quotaWithNoThresholds, usage);
      const groupAlert = alerts.find((a) => a.metric === 'active_groups');
      expect(groupAlert).toBeDefined();
      expect(groupAlert?.severity).toBe('exceeded');
    });

    it('sanitizes NaN and infinite usage values', () => {
      const usage = {
        active_groups: NaN,
        total_members: Infinity,
        monthly_volume: undefined,
      };

      const alerts = evaluateBillingAlerts(standardQuotas, usage);
      const groupAlert = alerts.find((a) => a.metric === 'active_groups');
      expect(groupAlert).toBeUndefined();
    });
  });

  describe('formatMetricUsage()', () => {
    it('formats monetary volume with INR currency symbols', () => {
      const formatted = formatMetricUsage('monthly_volume', 850000, 1000000);
      expect(formatted).toContain('₹8,50,000');
      expect(formatted).toContain('₹10,00,000');
      expect(formatted).toContain('85%');
    });

    it('formats storage bytes into readable MB format', () => {
      const formatted = formatMetricUsage('storage_bytes', 83886080, 104857600);
      expect(formatted).toContain('80.0 MB');
      expect(formatted).toContain('100.0 MB');
      expect(formatted).toContain('80%');
    });

    it('formats discrete count metrics with plural labels', () => {
      const formatted = formatMetricUsage('active_groups', 4, 5);
      expect(formatted).toBe('4 of 5 groups (80%)');
    });
  });

  describe('getDefaultBillingPlan()', () => {
    it('provides default plan with all metrics and sorted thresholds', () => {
      const plan = getDefaultBillingPlan();
      expect(plan.planName).toBe('Standard Plan');
      expect(Object.keys(plan.quotas)).toHaveLength(5);

      for (const quota of Object.values(plan.quotas)) {
        expect(quota.limit).toBeGreaterThan(0);
        expect(quota.thresholds.length).toBeGreaterThanOrEqual(2);
      }
    });
  });
});
