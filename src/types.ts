export type ParseStatus = "ok" | "warning" | "error";

export type Settings = {
  employmentStartDate: string;
  annualEntitlementDays: number;
  hoursPerDay: number;
  biweeklyHours: number;
  standardPayPeriodsPerYear: number;
  reconciliationMode: "perPayPeriod" | "calendarProrated";
};

export type PayrollFields = {
  paymentDate: string;
  payEndDate: string;
  regularCurrentHours: number | null;
  regularCurrentAmount: number | null;
  vacPayCurrentAmount: number | null;
  vacPayYtdAmount: number | null;
  curVacAccr: number | null;
  ytdVacAccr: number | null;
};

export type PayrollStatement = PayrollFields & {
  id: string;
  filename: string;
  rawText?: string;
  status: ParseStatus;
  notes: string[];
};

export type StatementDerived = {
  hourlyRate: number | null;
  usedDaysCurrent: number | null;
  usedDaysYtd: number | null;
  payrollBalanceDays: number | null;
  payrollCurrentAccruedDays: number | null;
  softAccrualNote: string | null;
};

export type ContractualVacation = {
  vacationYearStart: string;
  vacationYearEnd: string;
  elapsedCalendarDays: number;
  totalCalendarDays: number;
  accruedDays: number;
  availableDays: number;
};

export type DetectedVacationSetup =
  | "matches_15_day_setup"
  | "matches_old_10_day_setup"
  | "unknown_or_needs_review";

export type StatementReconciliation = {
  statementId: string;
  filename: string;
  paymentDate: string;
  payEndDate: string;
  hourlyRate: number | null;
  payrollAccruedDaysCurrent: number | null;
  expectedAccruedDaysCurrent: number;
  oldSetupExpectedAccruedDaysCurrent: number;
  accrualDifferenceDays: number | null;
  accrualDifferenceHours: number | null;
  accrualDifferenceDollars: number | null;
  cumulativePayrollAccruedDays: number;
  cumulativeExpectedAccruedDays: number;
  cumulativeDifferenceDays: number;
  cumulativeDifferenceHours: number;
  cumulativeDifferenceDollars: number;
  distanceTo15DaySetup: number | null;
  distanceTo10DaySetup: number | null;
  detectedSetup: DetectedVacationSetup;
  note: string;
};

export type ReconciliationSummary = {
  statementCount: number;
  matches15DaySetupCount: number;
  matchesOld10DaySetupCount: number;
  needsReviewCount: number;
  totalPayrollAccruedDays: number;
  totalExpectedAccruedDays: number;
  totalDifferenceDays: number;
  totalDifferenceHours: number;
  totalDifferenceDollars: number;
};

export type ReconciliationResult = {
  rows: StatementReconciliation[];
  summary: ReconciliationSummary;
};

export type AppData = {
  settings: Settings;
  statements: PayrollStatement[];
};
