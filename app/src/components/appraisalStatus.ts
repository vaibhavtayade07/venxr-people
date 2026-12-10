import type { AppraisalStatus } from '../lib/types';

export const APPRAISAL_STATUS: Record<AppraisalStatus, { label: string; tint: 'warning' | 'info' | 'success' | 'neutral' }> = {
  self_review: { label: 'Self-review due', tint: 'warning' },
  manager_review: { label: 'With manager', tint: 'info' },
  reviewed: { label: 'Reviewed', tint: 'success' },
  closed: { label: 'Closed', tint: 'neutral' },
};
