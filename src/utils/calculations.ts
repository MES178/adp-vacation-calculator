import type {
  ContractualVacation,
  PayrollStatement,
  Settings,
  StatementDerived,
} from "../types";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function toNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function round(value: number | null, decimals = 2): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function formatNumber(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function calculateStatement(
  statement: PayrollStatement,
  settings: Settings,
): StatementDerived {
  const hours = toNumber(statement.regularCurrentHours);
  const amount = toNumber(statement.regularCurrentAmount);
  const hoursPerDay = settings.hoursPerDay || 7.6;
  const hourlyRate = hours && amount && hours > 0 ? amount / hours : null;

  const moneyToDays = (money: number | null): number | null => {
    if (money === null || hourlyRate === null || hoursPerDay <= 0) return null;
    return money / hourlyRate / hoursPerDay;
  };

  const payrollCurrentAccruedDays = moneyToDays(statement.curVacAccr);
  const softAccrualNote = getSoftAccrualNote(payrollCurrentAccruedDays);

  return {
    hourlyRate,
    usedDaysCurrent: moneyToDays(statement.vacPayCurrentAmount),
    usedDaysYtd: moneyToDays(statement.vacPayYtdAmount),
    payrollBalanceDays: moneyToDays(statement.ytdVacAccr),
    payrollCurrentAccruedDays,
    softAccrualNote,
  };
}

export function getSoftAccrualNote(
  currentAccruedDaysFromPayroll: number | null,
): string | null {
  if (currentAccruedDaysFromPayroll === null) return null;
  const expected10DayBiweekly = 10 / 26;
  const expected15DayBiweekly = 15 / 26;
  const distanceFrom10 = Math.abs(currentAccruedDaysFromPayroll - expected10DayBiweekly);
  const distanceFrom15 = Math.abs(currentAccruedDaysFromPayroll - expected15DayBiweekly);

  if (distanceFrom10 < distanceFrom15) {
    return "Начисление отпуска в этом расчетном листке похоже на прежнюю схему с 10 днями. Ваше подтвержденное право на отпуск — 15 дней в год, поэтому будущие листки могут отличаться.";
  }

  return null;
}

export function calculateContractualVacation(
  settings: Settings,
  usedDaysYtd: number | null,
  asOfDate = new Date(),
): ContractualVacation {
  const employmentStart = parseDate(settings.employmentStartDate) ?? asOfDate;
  const asOf = dateOnly(asOfDate);
  const vacationYearStart = getVacationYearStart(employmentStart, asOf);
  const nextAnniversary = addYears(vacationYearStart, 1);
  const vacationYearEnd = new Date(nextAnniversary.getTime() - MS_PER_DAY);
  const elapsedCalendarDays = clamp(
    Math.floor((asOf.getTime() - vacationYearStart.getTime()) / MS_PER_DAY),
    0,
    Infinity,
  );
  const totalCalendarDays = Math.floor(
    (nextAnniversary.getTime() - vacationYearStart.getTime()) / MS_PER_DAY,
  );
  const accruedDays =
    settings.annualEntitlementDays * elapsedCalendarDays / Math.max(totalCalendarDays, 1);

  return {
    vacationYearStart: toIsoDate(vacationYearStart),
    vacationYearEnd: toIsoDate(vacationYearEnd),
    elapsedCalendarDays,
    totalCalendarDays,
    accruedDays,
    availableDays: accruedDays - (usedDaysYtd ?? 0),
  };
}

export function latestStatement(statements: PayrollStatement[]): PayrollStatement | null {
  return [...statements]
    .filter((statement) => statement.paymentDate)
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate))[0] ?? null;
}

export function parseDate(value: string): Date | null {
  if (!value) return null;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : dateOnly(date);
}

function getVacationYearStart(employmentStart: Date, asOf: Date): Date {
  let start = new Date(
    asOf.getFullYear(),
    employmentStart.getMonth(),
    employmentStart.getDate(),
    12,
  );
  if (start > asOf) {
    start = addYears(start, -1);
  }
  return dateOnly(start);
}

function addYears(date: Date, years: number): Date {
  return new Date(date.getFullYear() + years, date.getMonth(), date.getDate(), 12);
}

function dateOnly(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
