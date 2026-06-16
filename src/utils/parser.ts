import type { PayrollFields, PayrollStatement } from "../types";

const emptyFields: PayrollFields = {
  paymentDate: "",
  payEndDate: "",
  regularCurrentHours: null,
  regularCurrentAmount: null,
  vacPayCurrentAmount: null,
  vacPayYtdAmount: null,
  curVacAccr: null,
  ytdVacAccr: null,
};

type NumberMatch = {
  value: number;
  index: number;
  token: string;
};

const spacedNumberPattern = "-?\\$?\\s*\\d(?:[\\d,\\s]*?\\d)?\\s*\\.\\s*\\d\\s*\\d-?";

export function parsePayrollText(filename: string, text: string): PayrollStatement {
  const normalizedText = normalizeText(text);
  const lines = normalizedText
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const flatText = normalizedText.replace(/\s+/g, " ");
  const notes: string[] = [];

  const fields: PayrollFields = {
    ...emptyFields,
    paymentDate: findDate(normalizedText, "PAYMENT DATE"),
    payEndDate: findDate(normalizedText, "PAY END DATE"),
  };
  const fallbackDates = findAllAdpDates(normalizedText);
  fields.paymentDate ||= fallbackDates[0] ?? "";
  fields.payEndDate ||= fallbackDates[1] ?? fallbackDates[0] ?? "";

  const regular = findRegularRow(lines, flatText);
  if (regular) {
    fields.regularCurrentHours = regular.hours;
    fields.regularCurrentAmount = regular.amount;
  }

  const vacPay = findVacPayRow(lines, flatText);
  if (vacPay) {
    fields.vacPayCurrentAmount = vacPay.current;
    fields.vacPayYtdAmount = vacPay.ytd;
  }

  fields.curVacAccr = findLabeledMoney(normalizedText, "CUR VAC ACCR");
  fields.ytdVacAccr = findLabeledMoney(normalizedText, "YTD VAC ACCR");

  const requiredFields: Array<keyof PayrollFields> = [
    "paymentDate",
    "payEndDate",
    "regularCurrentHours",
    "regularCurrentAmount",
    "vacPayCurrentAmount",
    "vacPayYtdAmount",
    "curVacAccr",
    "ytdVacAccr",
  ];

  for (const key of requiredFields) {
    const value = fields[key];
    if (value === "" || value === null) {
      notes.push(`Не удалось уверенно распознать ${labelForField(key)}.`);
    }
  }

  if (regular?.ambiguous) {
    notes.push("В строке REGULAR несколько числовых колонок; проверьте часы и сумму.");
  }

  if (vacPay?.ambiguous) {
    notes.push("В строке VAC PAY несколько числовых колонок; проверьте текущую сумму и YTD.");
  }

  const status = notes.length === 0 ? "ok" : hasCoreFields(fields) ? "warning" : "error";

  return {
    id: crypto.randomUUID(),
    filename,
    rawText: text,
    status,
    notes,
    ...fields,
  };
}

export function parseNumberToken(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  const isTrailingMinus = /-$/.test(trimmed);
  const isLeadingMinus = /^-/.test(trimmed);
  const cleaned = trimmed.replace(/[$,%\s,]/g, "").replace(/^-/, "").replace(/-$/, "");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return isTrailingMinus || isLeadingMinus ? -value : value;
}

function normalizeText(text: string): string {
  return text
    .replace(/\r/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ");
}

function findDate(text: string, label: string): string {
  const pattern = new RegExp(`${looseLabelPattern(label)}\\s*[:\\-]?\\s*(\\d{8})`, "i");
  const match = text.match(pattern);
  if (!match) return "";
  return adpDateToIso(match[1]);
}

function adpDateToIso(value: string): string {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function findRegularRow(
  lines: string[],
  flatText: string,
): { hours: number; amount: number; ambiguous: boolean } | null {
  const snippets = findLabelSnippets(flatText, "REGULAR", 180);
  const candidates = [...lines, ...snippets]
    .filter((line) => hasLooseLabel(line, "REGULAR"))
    .map((line) => {
      const numbers = getNumberMatches(line);
      const hoursMatch = numbers.find((item) => item.value > 0 && item.value <= 200);
      if (!hoursMatch) return null;

      const afterHours = numbers.filter((item) => item.index > hoursMatch.index);
      const amount = inferCurrentAmount(afterHours);
      if (amount === null || amount <= 0) return null;

      return {
        hours: hoursMatch.value,
        amount,
        ambiguous: numbers.length > 3,
      };
    })
    .filter(Boolean) as Array<{ hours: number; amount: number; ambiguous: boolean }>;

  return candidates.sort((a, b) => b.amount - a.amount)[0] ?? null;
}

function findVacPayRow(
  lines: string[],
  flatText: string,
): { current: number; ytd: number; ambiguous: boolean } | null {
  const row =
    lines.find((line) => hasLooseLabel(line, "VAC PAY")) ??
    findLabelSnippets(flatText, "VAC PAY", 180)[0];
  if (!row) return null;
  const numbers = getNumberMatches(row).map((item) => item.value);
  if (numbers.length === 0) return null;

  if (numbers.length === 1) {
    return { current: numbers[0], ytd: numbers[0], ambiguous: true };
  }

  return {
    current: numbers.length >= 5 ? numbers[2] : numbers[0],
    ytd: numbers.length >= 5 ? numbers[4] : numbers[numbers.length - 1],
    ambiguous: numbers.length > 2,
  };
}

function findLabeledMoney(text: string, label: string): number | null {
  const pattern = new RegExp(`${looseLabelPattern(label)}\\s*[:\\-]?\\s*(${spacedNumberPattern})`, "i");
  const match = text.match(pattern);
  if (!match) return null;
  return parseNumberToken(match[1]);
}

function findAllAdpDates(text: string): string[] {
  const seen = new Set<string>();
  const dates: string[] = [];
  const pattern = /2\s*0\s*\d\s*\d\s*[01]\s*\d\s*[0-3]\s*\d/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length !== 8 || seen.has(digits)) continue;
    const isoDate = adpDateToIso(digits);
    if (isValidIsoDate(isoDate)) {
      seen.add(digits);
      dates.push(isoDate);
    }
  }

  return dates;
}

function getNumberMatches(line: string): NumberMatch[] {
  const matches: NumberMatch[] = [];
  const pattern = new RegExp(spacedNumberPattern, "g");
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    const value = parseNumberToken(match[0]);
    if (value !== null) {
      matches.push({ value, index: match.index, token: match[0] });
    }
  }

  return matches;
}

function inferCurrentAmount(numbersAfterHours: NumberMatch[]): number | null {
  const positive = numbersAfterHours.filter((item) => item.value > 0);
  if (positive.length === 0) return null;
  if (positive.length === 1) return positive[0].value;

  const [, maybeAmount] = positive;
  if (positive[0].value < 300 && maybeAmount.value > 200) {
    return maybeAmount.value;
  }

  return positive.find((item) => item.value > 200)?.value ?? positive[0].value;
}

function hasCoreFields(fields: PayrollFields): boolean {
  return Boolean(
    fields.paymentDate &&
      fields.regularCurrentHours &&
      fields.regularCurrentAmount &&
      fields.vacPayYtdAmount !== null,
  );
}

function labelForField(key: keyof PayrollFields): string {
  const labels: Record<keyof PayrollFields, string> = {
    paymentDate: "дату выплаты (PAYMENT DATE)",
    payEndDate: "дату окончания периода (PAY END DATE)",
    regularCurrentHours: "текущие часы REGULAR",
    regularCurrentAmount: "текущую сумму REGULAR",
    vacPayCurrentAmount: "текущую сумму VAC PAY",
    vacPayYtdAmount: "сумму VAC PAY YTD",
    curVacAccr: "CUR VAC ACCR",
    ytdVacAccr: "YTD VAC ACCR",
  };
  return labels[key];
}

function isValidIsoDate(value: string): boolean {
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function hasLooseLabel(text: string, label: string): boolean {
  return new RegExp(looseLabelPattern(label), "i").test(text);
}

function findLabelSnippets(text: string, label: string, charsAfterLabel: number): string[] {
  const pattern = new RegExp(`${looseLabelPattern(label)}.{0,${charsAfterLabel}}`, "gi");
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function looseLabelPattern(label: string): string {
  return label.replace(/\s+/g, "").split("").map(escapeRegExp).join("\\s*");
}
