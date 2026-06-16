import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import type {
  AppData,
  DetectedVacationSetup,
  PayrollFields,
  PayrollStatement,
  Settings,
  StatementReconciliation,
} from "./types";
import {
  calculateContractualVacation,
  calculateStatement,
  formatNumber,
  latestStatement,
} from "./utils/calculations";
import { appDataToJson, downloadText, statementsToCsv } from "./utils/export";
import { parsePayrollText } from "./utils/parser";
import { reconcileStatements } from "./utils/reconciliation";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const defaultSettings: Settings = {
  employmentStartDate: "2026-01-26",
  annualEntitlementDays: 15,
  hoursPerDay: 7.6,
  biweeklyHours: 76,
  standardPayPeriodsPerYear: 26,
  reconciliationMode: "perPayPeriod",
};

const settingsKey = "adp-vacation-calculator-settings";
const dataKey = "adp-vacation-calculator-statements";
const languageKey = "adp-vacation-calculator-language";

const editableFields: Array<keyof PayrollFields> = [
  "paymentDate",
  "payEndDate",
  "regularCurrentHours",
  "regularCurrentAmount",
  "curVacAccr",
  "ytdVacAccr",
  "vacPayCurrentAmount",
  "vacPayYtdAmount",
];

type AppTab = "overview" | "reconciliation" | "statements" | "settings";
type Language = "ru" | "en";

const translations = {
  ru: {
    eyebrow: "Помощник для расчетных листков ADP FroggaBio",
    title: "Калькулятор отпускных дней",
    uploadPdf: "Загрузить PDF",
    exportCsv: "Экспорт CSV",
    exportJson: "Экспорт JSON",
    importJson: "Импорт JSON",
    privacy: "Ваши PDF обрабатываются локально в браузере. Файлы никуда не загружаются и не отправляются на сервер.",
    parsing: "Локально читаю текст из PDF...",
    readPdfError: "Не удалось прочитать один или несколько PDF.",
    importJsonError: "Не удалось импортировать JSON.",
    invalidJson: "JSON должен содержать настройки (settings) и расчетные листки (statements).",
    tabs: {
      overview: "Обзор",
      reconciliation: "Сверка",
      statements: "Листки",
      settings: "Настройки",
    },
    overview: {
      available: "Доступно сегодня",
      availableHelp: "15 дней/год минус использовано YTD",
      usedYtd: "Использовано YTD",
      usedYtdHelp: "По последнему VAC PAY YTD",
      payrollBalance: "Payroll balance",
      payrollBalanceHelp: "YTD VAC ACCR в днях",
      accrualDifference: "Разница начисления",
      uploadedHelp: "По загруженным листкам",
      latestStatement: "Последний листок",
      uploadToBegin: "Загрузите PDF, чтобы начать",
      vacationYear: "Период отпуска",
      contractualAccrued: "Начислено по договоренности",
      reconciliation: "Сверка",
      fullTable: "Полная таблица во вкладке “Сверка”",
    },
    reconciliation: {
      title: "Сверка начислений",
      intro: "Сравнение фактического начисления ADP с подтвержденными 15 днями отпуска в год.",
      disclaimer: "Итоги основаны только на загруженных листках. Для полной картины загрузите все paystub за отпускной год. Это вспомогательный расчет, не payroll/legal advice.",
      analyzed: "Листков проанализировано",
      uploadedOnly: "Только загруженные PDF",
      oldSetup: "Старая схема 10 дней",
      matches15: "совпали со схемой 15 дней",
      payrollExpected: "Payroll / ожидалось",
      expected: "Ожидалось",
      difference: "Разница",
      empty: "Загрузите расчетные листки, чтобы сравнить начисление payroll с подтвержденной схемой 15 дней.",
      filename: "Файл",
      paymentDate: "Дата выплаты",
      payEndDate: "Конец периода",
      hourlyRate: "Ставка",
      payrollAccrued: "Начислено payroll",
      expected15: "Ожидалось при 15 д/год",
      differenceDays: "Разница дней",
      differenceHours: "Разница часов",
      differenceDollars: "Разница $",
      detectedSetup: "Режим",
      note: "Заметка",
    },
    statements: {
      title: "Расчетные листки",
      intro: "Распознанные значения можно редактировать. Изменения сразу пересчитывают сводку.",
      reparseAll: "Перераспознать все",
      clear: "Очистить",
      empty: "Загрузите один или несколько расчетных PDF из ADP, чтобы распознать даты, оплату REGULAR, VAC PAY, CUR VAC ACCR и YTD VAC ACCR.",
      hourlyRate: "Почасовая ставка",
      usedCurrent: "Использовано сейчас",
      usedYtd: "Использовано YTD",
      payrollBalance: "Баланс payroll",
      statusNotes: "Статус / заметки",
      parsed: "Распознано",
      reparse: "Перераспознать",
      remove: "Удалить",
    },
    settings: {
      title: "Настройки",
      intro: "Сохраняются в этом браузере через localStorage.",
      employmentStartDate: "Дата начала работы",
      annualEntitlementDays: "Годовое право на отпуск, дней",
      hoursPerDay: "Часов в рабочем дне",
      biweeklyHours: "Часов за две недели",
      payPeriodsPerYear: "Pay periods в году",
      reconciliationMode: "Режим сверки",
      perPayPeriod: "За pay period",
      calendarProrated: "По календарю",
    },
    fields: {
      paymentDate: "Дата выплаты",
      payEndDate: "Дата окончания периода",
      regularCurrentHours: "Часы REGULAR",
      regularCurrentAmount: "Сумма REGULAR",
      vacPayCurrentAmount: "Текущий VAC PAY",
      vacPayYtdAmount: "VAC PAY YTD",
      curVacAccr: "CUR VAC ACCR",
      ytdVacAccr: "YTD VAC ACCR",
    },
    statuses: {
      ok: "Готово",
      warning: "Проверьте",
      error: "Ошибка",
    },
    setup: {
      matches_15_day_setup: "Совпадает с 15 днями",
      matches_old_10_day_setup: "Похоже на старые 10 дней",
      unknown_or_needs_review: "Нужно проверить",
    },
    setupNotes: {
      matches_15_day_setup: "Листок совпадает с подтвержденной схемой на 15 дней.",
      matches_old_10_day_setup: "Похоже, листок использует прежнюю настройку на 10 дней.",
      unknown_or_needs_review: "Листок не совпадает явно ни с 15-дневной, ни со старой 10-дневной схемой.",
    },
    softAccrualNote: "Начисление отпуска в этом расчетном листке похоже на прежнюю схему с 10 днями. Ваше подтвержденное право на отпуск — 15 дней в год, поэтому будущие листки могут отличаться.",
    language: "Язык",
  },
  en: {
    eyebrow: "FroggaBio ADP paystub helper",
    title: "Vacation Days Calculator",
    uploadPdf: "Upload PDF",
    exportCsv: "Export CSV",
    exportJson: "Export JSON",
    importJson: "Import JSON",
    privacy: "Your PDFs are processed locally in your browser. No files are uploaded or sent to a server.",
    parsing: "Reading PDF text locally...",
    readPdfError: "Could not read one or more PDFs.",
    importJsonError: "Could not import JSON.",
    invalidJson: "JSON must include settings and statements.",
    tabs: {
      overview: "Overview",
      reconciliation: "Reconciliation",
      statements: "Paystubs",
      settings: "Settings",
    },
    overview: {
      available: "Available today",
      availableHelp: "15 days/year minus used YTD",
      usedYtd: "Used YTD",
      usedYtdHelp: "From latest VAC PAY YTD",
      payrollBalance: "Payroll balance",
      payrollBalanceHelp: "YTD VAC ACCR in days",
      accrualDifference: "Accrual difference",
      uploadedHelp: "Based on uploaded paystubs",
      latestStatement: "Latest paystub",
      uploadToBegin: "Upload a PDF to begin",
      vacationYear: "Vacation year",
      contractualAccrued: "Contractual accrued",
      reconciliation: "Reconciliation",
      fullTable: "Full table in the Reconciliation tab",
    },
    reconciliation: {
      title: "Accrual Reconciliation",
      intro: "Compare ADP payroll accrual with the confirmed 15 vacation days per year.",
      disclaimer: "Totals are based only on uploaded paystubs. Upload all paystubs for the vacation year for a complete picture. This is a calculation aid, not payroll or legal advice.",
      analyzed: "Paystubs analyzed",
      uploadedOnly: "Uploaded PDFs only",
      oldSetup: "Old 10-day setup",
      matches15: "matched the 15-day setup",
      payrollExpected: "Payroll / expected",
      expected: "Expected",
      difference: "Difference",
      empty: "Upload paystubs to compare payroll accrual against the confirmed 15-day setup.",
      filename: "File",
      paymentDate: "Payment date",
      payEndDate: "Pay end date",
      hourlyRate: "Rate",
      payrollAccrued: "Payroll accrued",
      expected15: "Expected at 15 days/year",
      differenceDays: "Difference days",
      differenceHours: "Difference hours",
      differenceDollars: "Difference $",
      detectedSetup: "Setup",
      note: "Note",
    },
    statements: {
      title: "Paystubs",
      intro: "Parsed values are editable. Changes recalculate the summary immediately.",
      reparseAll: "Reparse all",
      clear: "Clear",
      empty: "Upload one or more ADP payroll PDFs to parse dates, REGULAR pay, VAC PAY, CUR VAC ACCR, and YTD VAC ACCR.",
      hourlyRate: "Hourly rate",
      usedCurrent: "Used current",
      usedYtd: "Used YTD",
      payrollBalance: "Payroll balance",
      statusNotes: "Status / notes",
      parsed: "Parsed",
      reparse: "Reparse",
      remove: "Remove",
    },
    settings: {
      title: "Settings",
      intro: "Saved in this browser with localStorage.",
      employmentStartDate: "Employment start date",
      annualEntitlementDays: "Annual vacation entitlement, days",
      hoursPerDay: "Hours per workday",
      biweeklyHours: "Biweekly hours",
      payPeriodsPerYear: "Pay periods per year",
      reconciliationMode: "Reconciliation mode",
      perPayPeriod: "Per pay period",
      calendarProrated: "Calendar prorated",
    },
    fields: {
      paymentDate: "Payment date",
      payEndDate: "Pay end date",
      regularCurrentHours: "REGULAR hours",
      regularCurrentAmount: "REGULAR amount",
      vacPayCurrentAmount: "Current VAC PAY",
      vacPayYtdAmount: "VAC PAY YTD",
      curVacAccr: "CUR VAC ACCR",
      ytdVacAccr: "YTD VAC ACCR",
    },
    statuses: {
      ok: "OK",
      warning: "Review",
      error: "Error",
    },
    setup: {
      matches_15_day_setup: "Matches 15 days",
      matches_old_10_day_setup: "Likely old 10 days",
      unknown_or_needs_review: "Needs review",
    },
    setupNotes: {
      matches_15_day_setup: "This paystub matches the confirmed 15-day setup.",
      matches_old_10_day_setup: "This paystub appears to use the previous 10-day setup.",
      unknown_or_needs_review: "This paystub does not clearly match either the 15-day or old 10-day setup.",
    },
    softAccrualNote: "This paystub's vacation accrual appears closer to the previous 10-day setup. Your confirmed vacation entitlement is 15 days/year, so future paystubs may differ.",
    language: "Language",
  },
} as const;

function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [statements, setStatements] = useState<PayrollStatement[]>(() => loadStatements());
  const [language, setLanguage] = useState<Language>(() => loadLanguage());
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<AppTab>("overview");
  const [expandedReconciliationId, setExpandedReconciliationId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const copy = translations[language];

  useEffect(() => {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(languageKey, language);
    document.documentElement.lang = language;
    document.title = copy.title;
  }, [language]);

  useEffect(() => {
    localStorage.setItem(dataKey, JSON.stringify(statements));
  }, [statements]);

  useEffect(() => {
    setStatements((current) => {
      let changed = false;
      const reparsed = current.map((statement) => {
        if (!statement.rawText || (statement.paymentDate && statement.payEndDate)) {
          return statement;
        }
        changed = true;
        return {
          ...parsePayrollText(statement.filename, statement.rawText),
          id: statement.id,
        };
      });
      return changed ? reparsed : current;
    });
  }, []);

  const latest = useMemo(() => latestStatement(statements), [statements]);
  const latestDerived = latest ? calculateStatement(latest, settings) : null;
  const contractual = calculateContractualVacation(settings, latestDerived?.usedDaysYtd ?? null);
  const sortedStatements = useMemo(
    () => [...statements].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)),
    [statements],
  );
  const reconciliation = useMemo(
    () => reconcileStatements(statements, settings),
    [settings, statements],
  );
  const latestReconciliationRow = reconciliation.rows[reconciliation.rows.length - 1] ?? null;

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    setIsParsing(true);
    setError("");

    try {
      const parsed = await Promise.all(files.map(parsePdfFile));
      setStatements((current) => [...parsed, ...current]);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.readPdfError);
    } finally {
      setIsParsing(false);
      event.target.value = "";
    }
  }

  function updateSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function updateStatement(
    id: string,
    field: keyof PayrollFields,
    value: string,
  ) {
    setStatements((current) =>
      current.map((statement) => {
        if (statement.id !== id) return statement;
        const nextValue =
          field === "paymentDate" || field === "payEndDate"
            ? value
            : value === ""
              ? null
              : Number(value);

        const notes = statement.notes.filter(
          (note) => !note.toLowerCase().includes(displayLabel(field, language).toLowerCase()),
        );

        return {
          ...statement,
          [field]: nextValue,
          notes,
          status: notes.length ? "warning" : "ok",
        };
      }),
    );
  }

  function removeStatement(id: string) {
    setStatements((current) => current.filter((statement) => statement.id !== id));
  }

  function reparseStatement(id: string) {
    setStatements((current) =>
      current.map((statement) => {
        if (statement.id !== id || !statement.rawText) return statement;
        return {
          ...parsePayrollText(statement.filename, statement.rawText),
          id: statement.id,
        };
      }),
    );
  }

  function reparseAllStatements() {
    setStatements((current) =>
      current.map((statement) => {
        if (!statement.rawText) return statement;
        return {
          ...parsePayrollText(statement.filename, statement.rawText),
          id: statement.id,
        };
      }),
    );
  }

  function clearAll() {
    setStatements([]);
  }

  function exportCsv() {
    downloadText(
      "adp-vacation-statements.csv",
      statementsToCsv(sortedStatements, settings),
      "text/csv;charset=utf-8",
    );
  }

  function exportJson() {
    downloadText(
      "adp-vacation-data.json",
      appDataToJson({ settings, statements: sortedStatements }),
      "application/json;charset=utf-8",
    );
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const parsed = JSON.parse(await file.text()) as AppData;
      if (!parsed.settings || !Array.isArray(parsed.statements)) {
        throw new Error(copy.invalidJson);
      }
      setSettings({ ...defaultSettings, ...parsed.settings });
      setStatements(parsed.statements);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.importJsonError);
    } finally {
      event.target.value = "";
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
        </div>
        <div className="actions">
          <div className="language-switch" aria-label={copy.language}>
            <button
              type="button"
              className={language === "ru" ? "active" : ""}
              onClick={() => setLanguage("ru")}
            >
              RU
            </button>
            <button
              type="button"
              className={language === "en" ? "active" : ""}
              onClick={() => setLanguage("en")}
            >
              EN
            </button>
          </div>
          <label className="button primary">
            {copy.uploadPdf}
            <input accept="application/pdf" multiple type="file" onChange={handleFiles} />
          </label>
          <button type="button" onClick={exportCsv} disabled={statements.length === 0}>
            {copy.exportCsv}
          </button>
          <button type="button" onClick={exportJson} disabled={statements.length === 0}>
            {copy.exportJson}
          </button>
          <button type="button" onClick={() => importInputRef.current?.click()}>
            {copy.importJson}
          </button>
          <input
            ref={importInputRef}
            className="hidden-input"
            accept="application/json"
            type="file"
            onChange={importJson}
          />
        </div>
      </header>

      <section className="privacy-note">
        {copy.privacy}
      </section>

      {error ? <div className="alert error">{error}</div> : null}
      {isParsing ? <div className="alert">{copy.parsing}</div> : null}

      <nav className="tabs" aria-label={language === "ru" ? "Основные разделы" : "Main sections"}>
        <TabButton activeTab={activeTab} tab="overview" onSelect={setActiveTab}>
          {copy.tabs.overview}
        </TabButton>
        <TabButton activeTab={activeTab} tab="reconciliation" onSelect={setActiveTab}>
          {copy.tabs.reconciliation}
        </TabButton>
        <TabButton activeTab={activeTab} tab="statements" onSelect={setActiveTab}>
          {copy.tabs.statements}
        </TabButton>
        <TabButton activeTab={activeTab} tab="settings" onSelect={setActiveTab}>
          {copy.tabs.settings}
        </TabButton>
      </nav>

      {activeTab === "overview" ? (
        <section className="tab-panel">
          <section className="dashboard-grid overview-grid" aria-label="Сводка по отпуску">
            <MetricCard
              label={copy.overview.available}
              value={formatNumber(contractual.availableDays)}
              helper={copy.overview.availableHelp}
            />
            <MetricCard
              label={copy.overview.usedYtd}
              value={formatNumber(latestDerived?.usedDaysYtd ?? null)}
              helper={copy.overview.usedYtdHelp}
            />
            <MetricCard
              label={copy.overview.payrollBalance}
              value={formatNumber(latestDerived?.payrollBalanceDays ?? null)}
              helper={copy.overview.payrollBalanceHelp}
            />
            <MetricCard
              label={copy.overview.accrualDifference}
              value={formatSignedNumber(reconciliation.summary.totalDifferenceDays)}
              helper={copy.overview.uploadedHelp}
            />
          </section>

          <section className="overview-summary">
            <div>
              <p className="summary-label">{copy.overview.latestStatement}</p>
              <strong>{latest?.paymentDate || "—"}</strong>
              <span>{latest?.filename ?? copy.overview.uploadToBegin}</span>
            </div>
            <div>
              <p className="summary-label">{copy.overview.vacationYear}</p>
              <strong>
                {contractual.vacationYearStart} — {contractual.vacationYearEnd}
              </strong>
              <span>{copy.overview.contractualAccrued}: {formatNumber(contractual.accruedDays)} {language === "ru" ? "дней" : "days"}</span>
            </div>
            <div>
              <p className="summary-label">{copy.overview.reconciliation}</p>
              <strong>{latestReconciliationRow ? displayDetectedSetup(latestReconciliationRow.detectedSetup, language) : "—"}</strong>
              <span>{copy.overview.fullTable}</span>
            </div>
          </section>

          {latestDerived?.softAccrualNote ? (
            <section className="alert note">{copy.softAccrualNote}</section>
          ) : null}
        </section>
      ) : null}

      {activeTab === "reconciliation" ? (
        <section className="tab-panel reconciliation-section">
        <div className="section-heading">
          <div>
            <h2>{copy.reconciliation.title}</h2>
            <p>
              {copy.reconciliation.intro}
            </p>
          </div>
        </div>

        <div className="alert note">
          {copy.reconciliation.disclaimer}
        </div>

        <section className="dashboard-grid reconciliation-grid" aria-label={copy.reconciliation.title}>
          <MetricCard
            label={copy.reconciliation.analyzed}
            value={String(reconciliation.summary.statementCount)}
            helper={copy.reconciliation.uploadedOnly}
          />
          <MetricCard
            label={copy.reconciliation.oldSetup}
            value={String(reconciliation.summary.matchesOld10DaySetupCount)}
            helper={`${reconciliation.summary.matches15DaySetupCount} ${copy.reconciliation.matches15}`}
          />
          <MetricCard
            label={copy.reconciliation.payrollExpected}
            value={formatNumber(reconciliation.summary.totalPayrollAccruedDays)}
            helper={`${copy.reconciliation.expected} ${formatNumber(reconciliation.summary.totalExpectedAccruedDays)} ${language === "ru" ? "дней" : "days"}`}
          />
          <MetricCard
            label={copy.reconciliation.difference}
            value={formatSignedNumber(reconciliation.summary.totalDifferenceDays)}
            helper={`${formatSignedNumber(reconciliation.summary.totalDifferenceHours)} ч / ${formatCurrency(reconciliation.summary.totalDifferenceDollars)}`}
          />
        </section>

        {reconciliation.rows.length === 0 ? (
          <div className="empty-state">
            {copy.reconciliation.empty}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="reconciliation-table">
              <thead>
                <tr>
                  <th>{copy.reconciliation.filename}</th>
                  <th>{copy.reconciliation.paymentDate}</th>
                  <th>{copy.reconciliation.payEndDate}</th>
                  <th>{copy.reconciliation.hourlyRate}</th>
                  <th>{copy.reconciliation.payrollAccrued}</th>
                  <th>{copy.reconciliation.expected15}</th>
                  <th>{copy.reconciliation.differenceDays}</th>
                  <th>{copy.reconciliation.differenceHours}</th>
                  <th>{copy.reconciliation.differenceDollars}</th>
                  <th>{copy.reconciliation.detectedSetup}</th>
                  <th>{copy.reconciliation.note}</th>
                </tr>
              </thead>
              <tbody>
                {reconciliation.rows.map((row) => (
                  <ReconciliationRow
                    key={row.statementId}
                    row={row}
                    language={language}
                    isExpanded={expandedReconciliationId === row.statementId}
                    onToggle={() =>
                      setExpandedReconciliationId((current) =>
                        current === row.statementId ? null : row.statementId,
                      )
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      ) : null}

      {activeTab === "statements" ? (
      <section className="tab-panel table-section">
        <div className="section-heading">
          <div>
            <h2>{copy.statements.title}</h2>
            <p>{copy.statements.intro}</p>
          </div>
          <div className="section-actions">
            <button
              type="button"
              onClick={reparseAllStatements}
              disabled={!statements.some((statement) => statement.rawText)}
            >
              {copy.statements.reparseAll}
            </button>
            <button type="button" onClick={clearAll} disabled={statements.length === 0}>
              {copy.statements.clear}
            </button>
          </div>
        </div>

        {sortedStatements.length === 0 ? (
          <div className="empty-state">
            {copy.statements.empty}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{copy.reconciliation.filename}</th>
                  {editableFields.map((field) => (
                    <th key={field}>{displayLabel(field, language)}</th>
                  ))}
                  <th>{copy.statements.hourlyRate}</th>
                  <th>{copy.statements.usedCurrent}</th>
                  <th>{copy.statements.usedYtd}</th>
                  <th>{copy.statements.payrollBalance}</th>
                  <th>{copy.statements.statusNotes}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sortedStatements.map((statement) => {
                  const derived = calculateStatement(statement, settings);
                  return (
                    <tr key={statement.id}>
                      <td className="filename">{statement.filename}</td>
                      {editableFields.map((field) => (
                        <td key={field}>
                          <input
                            type={field.includes("Date") ? "date" : "number"}
                            step={field.includes("Date") ? undefined : "0.01"}
                            value={statement[field] ?? ""}
                            onChange={(event) =>
                              updateStatement(statement.id, field, event.target.value)
                            }
                          />
                        </td>
                      ))}
                      <td>{formatNumber(derived.hourlyRate, 4)}</td>
                      <td>{formatNumber(derived.usedDaysCurrent)}</td>
                      <td>{formatNumber(derived.usedDaysYtd)}</td>
                      <td>{formatNumber(derived.payrollBalanceDays)}</td>
                      <td className="notes">
                        <span className={`status ${statement.status}`}>
                          {displayStatus(statement.status, language)}
                        </span>
                        {statement.notes.length ? (
                          <ul>
                            {statement.notes.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        ) : (
                          <span>{copy.statements.parsed}</span>
                        )}
                        {derived.softAccrualNote ? <p>{copy.softAccrualNote}</p> : null}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            onClick={() => reparseStatement(statement.id)}
                            disabled={!statement.rawText}
                          >
                            {copy.statements.reparse}
                          </button>
                          <button type="button" onClick={() => removeStatement(statement.id)}>
                            {copy.statements.remove}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      ) : null}

      {activeTab === "settings" ? (
        <section className="tab-panel settings-panel">
          <div>
            <h2>{copy.settings.title}</h2>
            <p>{copy.settings.intro}</p>
          </div>
          <label>
            {copy.settings.employmentStartDate}
            <input
              type="date"
              value={settings.employmentStartDate}
              onChange={(event) => updateSetting("employmentStartDate", event.target.value)}
            />
          </label>
          <label>
            {copy.settings.annualEntitlementDays}
            <input
              min="0"
              step="0.1"
              type="number"
              value={settings.annualEntitlementDays}
              onChange={(event) =>
                updateSetting("annualEntitlementDays", Number(event.target.value))
              }
            />
          </label>
          <label>
            {copy.settings.hoursPerDay}
            <input
              min="0"
              step="0.1"
              type="number"
              value={settings.hoursPerDay}
              onChange={(event) => updateSetting("hoursPerDay", Number(event.target.value))}
            />
          </label>
          <label>
            {copy.settings.biweeklyHours}
            <input
              min="0"
              step="0.1"
              type="number"
              value={settings.biweeklyHours}
              onChange={(event) => updateSetting("biweeklyHours", Number(event.target.value))}
            />
          </label>
          <label>
            {copy.settings.payPeriodsPerYear}
            <input
              min="1"
              step="1"
              type="number"
              value={settings.standardPayPeriodsPerYear}
              onChange={(event) =>
                updateSetting("standardPayPeriodsPerYear", Number(event.target.value))
              }
            />
          </label>
          <label>
            {copy.settings.reconciliationMode}
            <select
              value={settings.reconciliationMode}
              onChange={(event) =>
                updateSetting(
                  "reconciliationMode",
                  event.target.value as Settings["reconciliationMode"],
                )
              }
            >
              <option value="perPayPeriod">{copy.settings.perPayPeriod}</option>
              <option value="calendarProrated">{copy.settings.calendarProrated}</option>
            </select>
          </label>
        </section>
      ) : null}
    </main>
  );
}

function TabButton({
  activeTab,
  tab,
  onSelect,
  children,
}: {
  activeTab: AppTab;
  tab: AppTab;
  onSelect: (tab: AppTab) => void;
  children: string;
}) {
  return (
    <button
      type="button"
      className={activeTab === tab ? "tab-button active" : "tab-button"}
      onClick={() => onSelect(tab)}
    >
      {children}
    </button>
  );
}

function ReconciliationRow({
  row,
  language,
  isExpanded,
  onToggle,
}: {
  row: StatementReconciliation;
  language: Language;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const maxBarValue = Math.max(
    row.payrollAccruedDaysCurrent ?? 0,
    row.expectedAccruedDaysCurrent,
    0.01,
  );
  const payrollWidth = `${Math.max(((row.payrollAccruedDaysCurrent ?? 0) / maxBarValue) * 100, 2)}%`;
  const expectedWidth = `${Math.max((row.expectedAccruedDaysCurrent / maxBarValue) * 100, 2)}%`;

  return (
    <>
      <tr className="clickable-row" onClick={onToggle}>
        <td className="filename">{row.filename}</td>
        <td>{row.paymentDate || "—"}</td>
        <td>{row.payEndDate || "—"}</td>
        <td>{formatNumber(row.hourlyRate, 4)}</td>
        <td>
          <strong>{formatNumber(row.payrollAccruedDaysCurrent)}</strong>
          <div className="bar-track">
            <span className="bar-fill payroll-bar" style={{ width: payrollWidth }} />
          </div>
        </td>
        <td>
          <strong>{formatNumber(row.expectedAccruedDaysCurrent)}</strong>
          <div className="bar-track">
            <span className="bar-fill expected-bar" style={{ width: expectedWidth }} />
          </div>
        </td>
        <td>{formatSignedNumber(row.accrualDifferenceDays)}</td>
        <td>{formatSignedNumber(row.accrualDifferenceHours)}</td>
        <td>{formatCurrency(row.accrualDifferenceDollars)}</td>
        <td>
          <span className={`status ${setupStatusClass(row.detectedSetup)}`}>
            {displayDetectedSetup(row.detectedSetup, language)}
          </span>
        </td>
        <td>{displaySetupNote(row.detectedSetup, language)}</td>
      </tr>
      {isExpanded ? (
        <tr>
          <td colSpan={11} className="reconciliation-detail">
            {buildReconciliationExplanation(row, language)}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function MetricCard({
  label,
  value,
  helper,
}: {
  label: string;
  value: string;
  helper: string;
}) {
  return (
    <article className="metric-card">
      <p>{label}</p>
      <strong>{value}</strong>
      <span>{helper}</span>
    </article>
  );
}

async function parsePdfFile(file: File): Promise<PayrollStatement> {
  const bytes = await file.arrayBuffer();
  const document = await pdfjsLib.getDocument({ data: bytes }).promise;
  const pageTexts: string[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const textContent = await page.getTextContent();
    pageTexts.push(textContent.items.map((item) => ("str" in item ? item.str : "")).join("\n"));
  }

  return parsePayrollText(file.name, pageTexts.join("\n"));
}

function displayLabel(field: keyof PayrollFields, language: Language): string {
  return translations[language].fields[field];
}

function displayStatus(status: PayrollStatement["status"], language: Language): string {
  return translations[language].statuses[status];
}

function displayDetectedSetup(setup: DetectedVacationSetup, language: Language): string {
  return translations[language].setup[setup];
}

function displaySetupNote(setup: DetectedVacationSetup, language: Language): string {
  return translations[language].setupNotes[setup];
}

function setupStatusClass(setup: DetectedVacationSetup): PayrollStatement["status"] {
  if (setup === "matches_15_day_setup") return "ok";
  if (setup === "matches_old_10_day_setup") return "warning";
  return "error";
}

function formatSignedNumber(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const formatted = formatNumber(Math.abs(value), decimals);
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
}

function formatCurrency(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const formatted = Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value > 0) return `+$${formatted}`;
  if (value < 0) return `-$${formatted}`;
  return `$${formatted}`;
}

function buildReconciliationExplanation(row: StatementReconciliation, language: Language): string {
  const payroll = formatNumber(row.payrollAccruedDaysCurrent);
  const expected = formatNumber(row.expectedAccruedDaysCurrent);
  const days = formatSignedNumber(row.accrualDifferenceDays);
  const hours = formatSignedNumber(row.accrualDifferenceHours);
  const setup = displaySetupNote(row.detectedSetup, language);

  if (language === "en") {
    return `For this pay period, payroll accrued ${payroll} vacation days. Under your confirmed 15-day/year agreement, expected accrual is about ${expected} days per biweekly period. The difference is ${days} days, or about ${hours} hours. ${setup}`;
  }

  return `За этот pay period payroll начислил ${payroll} отпускных дней. По подтвержденной договоренности 15 дней/год ожидалось примерно ${expected} дней за biweekly period. Разница: ${days} дней, или около ${hours} часов. ${setup}`;
}

function loadSettings(): Settings {
  try {
    const stored = localStorage.getItem(settingsKey);
    return stored ? { ...defaultSettings, ...JSON.parse(stored) } : defaultSettings;
  } catch {
    return defaultSettings;
  }
}

function loadStatements(): PayrollStatement[] {
  try {
    const stored = localStorage.getItem(dataKey);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

function loadLanguage(): Language {
  const stored = localStorage.getItem(languageKey);
  return stored === "en" || stored === "ru" ? stored : "ru";
}

export default App;
