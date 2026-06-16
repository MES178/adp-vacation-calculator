import type { AppData, PayrollStatement, Settings } from "../types";
import { calculateStatement, formatNumber } from "./calculations";

export function statementsToCsv(statements: PayrollStatement[], settings: Settings): string {
  const headers = [
    "Файл",
    "Дата выплаты",
    "Дата окончания периода",
    "Часы REGULAR",
    "Сумма REGULAR",
    "Почасовая ставка",
    "CUR VAC ACCR",
    "YTD VAC ACCR",
    "Текущий VAC PAY",
    "VAC PAY YTD",
    "Использовано дней за период",
    "Использовано дней YTD",
    "Баланс payroll в днях",
    "Статус",
    "Заметки",
  ];

  const rows = statements.map((statement) => {
    const derived = calculateStatement(statement, settings);
    return [
      statement.filename,
      statement.paymentDate,
      statement.payEndDate,
      statement.regularCurrentHours,
      statement.regularCurrentAmount,
      derived.hourlyRate,
      statement.curVacAccr,
      statement.ytdVacAccr,
      statement.vacPayCurrentAmount,
      statement.vacPayYtdAmount,
      derived.usedDaysCurrent,
      derived.usedDaysYtd,
      derived.payrollBalanceDays,
      statement.status,
      statement.notes.join(" "),
    ].map(csvCell);
  });

  return [headers.map(csvCell), ...rows].map((row) => row.join(",")).join("\n");
}

export function appDataToJson(data: AppData): string {
  return JSON.stringify(data, null, 2);
}

export function downloadText(filename: string, contents: string, type: string): void {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function describeForDisplay(value: number | null, decimals = 2): string {
  return formatNumber(value, decimals);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}
