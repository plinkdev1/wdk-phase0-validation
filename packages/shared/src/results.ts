import type { TestId, TestStatus } from './types';

/**
 * Canonical shape for a single Phase 0 test result.
 * Used by both `apps/web` (test runner UI) and `apps/extension`
 * (popup status display) when filling VALIDATION_REPORT.md.
 */
export interface TestResult {
  id: TestId;
  name: string;
  status: TestStatus;
  evidence?: string;
  notes?: string;
  durationMs?: number;
}
