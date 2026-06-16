import { describe, expect, it } from "vitest";
import type { PayrollStatement, Settings } from "../types";
import {
  calculateExpectedAccruedDaysCurrent,
  calculatePayrollAccruedDaysCurrent,
  reconcileStatement,
  reconcileStatements,
} from "./reconciliation";

const settings: Settings = {
  employmentStartDate: "2026-01-26",
  annualEntitlementDays: 15,
  hoursPerDay: 7.6,
  biweeklyHours: 76,
  standardPayPeriodsPerYear: 26,
  reconciliationMode: "perPayPeriod",
};

function statement(overrides: Partial<PayrollStatement>): PayrollStatement {
  return {
    id: "statement-1",
    filename: "statement.pdf",
    paymentDate: "2026-06-12",
    payEndDate: "2026-06-12",
    regularCurrentHours: 76,
    regularCurrentAmount: 3200,
    vacPayCurrentAmount: 0,
    vacPayYtdAmount: 0,
    curVacAccr: 0,
    ytdVacAccr: 0,
    status: "ok",
    notes: [],
    ...overrides,
  };
}

describe("reconciliation", () => {
  it("detects the June 12 statement as likely old 10-day setup", () => {
    const row = reconcileStatement(statement({ curVacAccr: 121.6 }), settings);

    expect(row.hourlyRate).toBeCloseTo(42.1053, 4);
    expect(row.payrollAccruedDaysCurrent).toBeCloseTo(0.38, 2);
    expect(row.expectedAccruedDaysCurrent).toBeCloseTo(0.5769, 4);
    expect(row.detectedSetup).toBe("matches_old_10_day_setup");
    expect(row.accrualDifferenceDays).toBeCloseTo(-0.1969, 4);
  });

  it("detects a correct 15-day setup", () => {
    const row = reconcileStatement(statement({ curVacAccr: 184.62 }), settings);

    expect(calculatePayrollAccruedDaysCurrent(statement({ curVacAccr: 184.62 }), settings))
      .toBeCloseTo(0.5769, 4);
    expect(row.detectedSetup).toBe("matches_15_day_setup");
    expect(row.accrualDifferenceDays).toBeCloseTo(0, 3);
  });

  it("detects an unknown setup when accrual is far from both expected values", () => {
    const row = reconcileStatement(statement({ curVacAccr: 80 }), settings);

    expect(row.detectedSetup).toBe("unknown_or_needs_review");
  });

  it("summarizes totals and cumulative differences", () => {
    const oldSetup = statement({
      id: "old",
      paymentDate: "2026-06-12",
      curVacAccr: 121.6,
    });
    const correctSetup = statement({
      id: "new",
      paymentDate: "2026-06-26",
      curVacAccr: 184.62,
    });
    const result = reconcileStatements([correctSetup, oldSetup], settings);

    expect(result.summary.statementCount).toBe(2);
    expect(result.summary.matchesOld10DaySetupCount).toBe(1);
    expect(result.summary.matches15DaySetupCount).toBe(1);
    expect(result.summary.needsReviewCount).toBe(0);
    expect(result.summary.totalExpectedAccruedDays)
      .toBeCloseTo(calculateExpectedAccruedDaysCurrent(settings) * 2, 4);
    expect(result.rows[0].cumulativeDifferenceDays).toBeLessThan(0);
    expect(result.rows[1].cumulativeDifferenceDays).toBeLessThan(0);
    expect(result.summary.totalDifferenceDays).toBeCloseTo(
      result.rows[1].cumulativeDifferenceDays,
      4,
    );
  });
});
