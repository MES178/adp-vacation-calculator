import type {
  DetectedVacationSetup,
  PayrollStatement,
  ReconciliationResult,
  ReconciliationSummary,
  Settings,
  StatementReconciliation,
} from "../types";
import { calculateStatement, toNumber } from "./calculations";

export const RECONCILIATION_TOLERANCE_DAYS = 0.05;
const OLD_SETUP_ENTITLEMENT_DAYS = 10;

export function calculatePayrollAccruedDaysCurrent(
  statement: PayrollStatement,
  settings: Settings,
): number | null {
  return calculateStatement(statement, settings).payrollCurrentAccruedDays;
}

export function calculateExpectedAccruedDaysCurrent(settings: Settings): number {
  return settings.annualEntitlementDays / getPayPeriodsPerYear(settings);
}

export function calculateOldSetupExpectedAccruedDaysCurrent(settings: Settings): number {
  return OLD_SETUP_ENTITLEMENT_DAYS / getPayPeriodsPerYear(settings);
}

export function detectVacationSetup(
  payrollAccruedDaysCurrent: number | null,
  settings: Settings,
): DetectedVacationSetup {
  if (payrollAccruedDaysCurrent === null) return "unknown_or_needs_review";

  const expected15 = calculateExpectedAccruedDaysCurrent(settings);
  const expected10 = calculateOldSetupExpectedAccruedDaysCurrent(settings);
  const distanceTo15 = Math.abs(payrollAccruedDaysCurrent - expected15);
  const distanceTo10 = Math.abs(payrollAccruedDaysCurrent - expected10);

  if (distanceTo15 <= RECONCILIATION_TOLERANCE_DAYS) {
    return "matches_15_day_setup";
  }

  if (
    distanceTo10 < distanceTo15 &&
    distanceTo10 <= RECONCILIATION_TOLERANCE_DAYS
  ) {
    return "matches_old_10_day_setup";
  }

  return "unknown_or_needs_review";
}

export function reconcileStatement(
  statement: PayrollStatement,
  settings: Settings,
): StatementReconciliation {
  const derived = calculateStatement(statement, settings);
  const hourlyRate = toNumber(derived.hourlyRate);
  const payrollAccruedDaysCurrent = calculatePayrollAccruedDaysCurrent(statement, settings);
  const expectedAccruedDaysCurrent = calculateExpectedAccruedDaysCurrent(settings);
  const oldSetupExpectedAccruedDaysCurrent =
    calculateOldSetupExpectedAccruedDaysCurrent(settings);
  const detectedSetup = detectVacationSetup(payrollAccruedDaysCurrent, settings);
  const accrualDifferenceDays =
    payrollAccruedDaysCurrent === null
      ? null
      : payrollAccruedDaysCurrent - expectedAccruedDaysCurrent;
  const accrualDifferenceHours =
    accrualDifferenceDays === null ? null : accrualDifferenceDays * settings.hoursPerDay;
  const accrualDifferenceDollars =
    accrualDifferenceHours === null || hourlyRate === null
      ? null
      : accrualDifferenceHours * hourlyRate;

  return {
    statementId: statement.id,
    filename: statement.filename,
    paymentDate: statement.paymentDate,
    payEndDate: statement.payEndDate,
    hourlyRate,
    payrollAccruedDaysCurrent,
    expectedAccruedDaysCurrent,
    oldSetupExpectedAccruedDaysCurrent,
    accrualDifferenceDays,
    accrualDifferenceHours,
    accrualDifferenceDollars,
    cumulativePayrollAccruedDays: 0,
    cumulativeExpectedAccruedDays: 0,
    cumulativeDifferenceDays: 0,
    cumulativeDifferenceHours: 0,
    cumulativeDifferenceDollars: 0,
    distanceTo15DaySetup:
      payrollAccruedDaysCurrent === null
        ? null
        : Math.abs(payrollAccruedDaysCurrent - expectedAccruedDaysCurrent),
    distanceTo10DaySetup:
      payrollAccruedDaysCurrent === null
        ? null
        : Math.abs(payrollAccruedDaysCurrent - oldSetupExpectedAccruedDaysCurrent),
    detectedSetup,
    note: getSetupNote(detectedSetup),
  };
}

export function reconcileStatements(
  statements: PayrollStatement[],
  settings: Settings,
): ReconciliationResult {
  let cumulativePayrollAccruedDays = 0;
  let cumulativeExpectedAccruedDays = 0;
  let cumulativeDifferenceDays = 0;
  let cumulativeDifferenceHours = 0;
  let cumulativeDifferenceDollars = 0;

  const rows = [...statements]
    .sort((a, b) => dateSortKey(a).localeCompare(dateSortKey(b)))
    .map((statement) => {
      const row = reconcileStatement(statement, settings);
      cumulativePayrollAccruedDays += row.payrollAccruedDaysCurrent ?? 0;
      cumulativeExpectedAccruedDays += row.expectedAccruedDaysCurrent;
      cumulativeDifferenceDays += row.accrualDifferenceDays ?? 0;
      cumulativeDifferenceHours += row.accrualDifferenceHours ?? 0;
      cumulativeDifferenceDollars += row.accrualDifferenceDollars ?? 0;

      return {
        ...row,
        cumulativePayrollAccruedDays,
        cumulativeExpectedAccruedDays,
        cumulativeDifferenceDays,
        cumulativeDifferenceHours,
        cumulativeDifferenceDollars,
      };
    });

  return {
    rows,
    summary: summarize(rows),
  };
}

function summarize(rows: StatementReconciliation[]): ReconciliationSummary {
  return rows.reduce<ReconciliationSummary>(
    (summary, row) => ({
      statementCount: summary.statementCount + 1,
      matches15DaySetupCount:
        summary.matches15DaySetupCount +
        (row.detectedSetup === "matches_15_day_setup" ? 1 : 0),
      matchesOld10DaySetupCount:
        summary.matchesOld10DaySetupCount +
        (row.detectedSetup === "matches_old_10_day_setup" ? 1 : 0),
      needsReviewCount:
        summary.needsReviewCount +
        (row.detectedSetup === "unknown_or_needs_review" ? 1 : 0),
      totalPayrollAccruedDays:
        summary.totalPayrollAccruedDays + (row.payrollAccruedDaysCurrent ?? 0),
      totalExpectedAccruedDays:
        summary.totalExpectedAccruedDays + row.expectedAccruedDaysCurrent,
      totalDifferenceDays: summary.totalDifferenceDays + (row.accrualDifferenceDays ?? 0),
      totalDifferenceHours: summary.totalDifferenceHours + (row.accrualDifferenceHours ?? 0),
      totalDifferenceDollars:
        summary.totalDifferenceDollars + (row.accrualDifferenceDollars ?? 0),
    }),
    {
      statementCount: 0,
      matches15DaySetupCount: 0,
      matchesOld10DaySetupCount: 0,
      needsReviewCount: 0,
      totalPayrollAccruedDays: 0,
      totalExpectedAccruedDays: 0,
      totalDifferenceDays: 0,
      totalDifferenceHours: 0,
      totalDifferenceDollars: 0,
    },
  );
}

function getPayPeriodsPerYear(settings: Settings): number {
  return settings.standardPayPeriodsPerYear > 0 ? settings.standardPayPeriodsPerYear : 26;
}

function getSetupNote(setup: DetectedVacationSetup): string {
  if (setup === "matches_15_day_setup") {
    return "Листок совпадает с подтвержденной схемой на 15 дней.";
  }
  if (setup === "matches_old_10_day_setup") {
    return "Похоже, листок использует прежнюю настройку на 10 дней.";
  }
  return "Листок не совпадает явно ни с 15-дневной, ни со старой 10-дневной схемой.";
}

function dateSortKey(statement: PayrollStatement): string {
  return statement.paymentDate || statement.payEndDate || statement.filename;
}
