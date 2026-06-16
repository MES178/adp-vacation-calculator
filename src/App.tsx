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

function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [statements, setStatements] = useState<PayrollStatement[]>(() => loadStatements());
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<AppTab>("overview");
  const [expandedReconciliationId, setExpandedReconciliationId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
  }, [settings]);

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
      setError(err instanceof Error ? err.message : "Не удалось прочитать один или несколько PDF.");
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
          (note) => !note.toLowerCase().includes(displayLabel(field).toLowerCase()),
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
        throw new Error("JSON должен содержать настройки (settings) и расчетные листки (statements).");
      }
      setSettings({ ...defaultSettings, ...parsed.settings });
      setStatements(parsed.statements);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось импортировать JSON.");
    } finally {
      event.target.value = "";
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Помощник для расчетных листков ADP FroggaBio</p>
          <h1>Калькулятор отпускных дней</h1>
        </div>
        <div className="actions">
          <label className="button primary">
            Загрузить PDF
            <input accept="application/pdf" multiple type="file" onChange={handleFiles} />
          </label>
          <button type="button" onClick={exportCsv} disabled={statements.length === 0}>
            Экспорт CSV
          </button>
          <button type="button" onClick={exportJson} disabled={statements.length === 0}>
            Экспорт JSON
          </button>
          <button type="button" onClick={() => importInputRef.current?.click()}>
            Импорт JSON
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
        Ваши PDF обрабатываются локально в браузере. Файлы никуда не загружаются и не отправляются на сервер.
      </section>

      {error ? <div className="alert error">{error}</div> : null}
      {isParsing ? <div className="alert">Локально читаю текст из PDF...</div> : null}

      <nav className="tabs" aria-label="Основные разделы">
        <TabButton activeTab={activeTab} tab="overview" onSelect={setActiveTab}>
          Обзор
        </TabButton>
        <TabButton activeTab={activeTab} tab="reconciliation" onSelect={setActiveTab}>
          Сверка
        </TabButton>
        <TabButton activeTab={activeTab} tab="statements" onSelect={setActiveTab}>
          Листки
        </TabButton>
        <TabButton activeTab={activeTab} tab="settings" onSelect={setActiveTab}>
          Настройки
        </TabButton>
      </nav>

      {activeTab === "overview" ? (
        <section className="tab-panel">
          <section className="dashboard-grid overview-grid" aria-label="Сводка по отпуску">
            <MetricCard
              label="Доступно сегодня"
              value={formatNumber(contractual.availableDays)}
              helper="15 дней/год минус использовано YTD"
            />
            <MetricCard
              label="Использовано YTD"
              value={formatNumber(latestDerived?.usedDaysYtd ?? null)}
              helper="По последнему VAC PAY YTD"
            />
            <MetricCard
              label="Payroll balance"
              value={formatNumber(latestDerived?.payrollBalanceDays ?? null)}
              helper="YTD VAC ACCR в днях"
            />
            <MetricCard
              label="Разница начисления"
              value={formatSignedNumber(reconciliation.summary.totalDifferenceDays)}
              helper="По загруженным листкам"
            />
          </section>

          <section className="overview-summary">
            <div>
              <p className="summary-label">Последний листок</p>
              <strong>{latest?.paymentDate || "—"}</strong>
              <span>{latest?.filename ?? "Загрузите PDF, чтобы начать"}</span>
            </div>
            <div>
              <p className="summary-label">Период отпуска</p>
              <strong>
                {contractual.vacationYearStart} — {contractual.vacationYearEnd}
              </strong>
              <span>Начислено по договоренности: {formatNumber(contractual.accruedDays)} дней</span>
            </div>
            <div>
              <p className="summary-label">Сверка</p>
              <strong>{latestReconciliationRow ? displayDetectedSetup(latestReconciliationRow.detectedSetup) : "—"}</strong>
              <span>Полная таблица во вкладке “Сверка”</span>
            </div>
          </section>

          {latestDerived?.softAccrualNote ? (
            <section className="alert note">{latestDerived.softAccrualNote}</section>
          ) : null}
        </section>
      ) : null}

      {activeTab === "reconciliation" ? (
        <section className="tab-panel reconciliation-section">
        <div className="section-heading">
          <div>
            <h2>Сверка начислений</h2>
            <p>
              Сравнение фактического начисления ADP с подтвержденными 15 днями отпуска в год.
            </p>
          </div>
        </div>

        <div className="alert note">
          Итоги основаны только на загруженных листках. Для полной картины загрузите все paystub
          за отпускной год. Это вспомогательный расчет, не payroll/legal advice.
        </div>

        <section className="dashboard-grid reconciliation-grid" aria-label="Сводка сверки">
          <MetricCard
            label="Листков проанализировано"
            value={String(reconciliation.summary.statementCount)}
            helper="Только загруженные PDF"
          />
          <MetricCard
            label="Старая схема 10 дней"
            value={String(reconciliation.summary.matchesOld10DaySetupCount)}
            helper={`${reconciliation.summary.matches15DaySetupCount} совпали со схемой 15 дней`}
          />
          <MetricCard
            label="Payroll / ожидалось"
            value={formatNumber(reconciliation.summary.totalPayrollAccruedDays)}
            helper={`Ожидалось ${formatNumber(reconciliation.summary.totalExpectedAccruedDays)} дней`}
          />
          <MetricCard
            label="Разница"
            value={formatSignedNumber(reconciliation.summary.totalDifferenceDays)}
            helper={`${formatSignedNumber(reconciliation.summary.totalDifferenceHours)} ч / ${formatCurrency(reconciliation.summary.totalDifferenceDollars)}`}
          />
        </section>

        {reconciliation.rows.length === 0 ? (
          <div className="empty-state">
            Загрузите расчетные листки, чтобы сравнить начисление payroll с подтвержденной схемой 15 дней.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="reconciliation-table">
              <thead>
                <tr>
                  <th>Файл</th>
                  <th>Дата выплаты</th>
                  <th>Конец периода</th>
                  <th>Ставка</th>
                  <th>Начислено payroll</th>
                  <th>Ожидалось при 15 д/год</th>
                  <th>Разница дней</th>
                  <th>Разница часов</th>
                  <th>Разница $</th>
                  <th>Режим</th>
                  <th>Заметка</th>
                </tr>
              </thead>
              <tbody>
                {reconciliation.rows.map((row) => (
                  <ReconciliationRow
                    key={row.statementId}
                    row={row}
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
            <h2>Расчетные листки</h2>
            <p>Распознанные значения можно редактировать. Изменения сразу пересчитывают сводку.</p>
          </div>
          <div className="section-actions">
            <button
              type="button"
              onClick={reparseAllStatements}
              disabled={!statements.some((statement) => statement.rawText)}
            >
              Перераспознать все
            </button>
            <button type="button" onClick={clearAll} disabled={statements.length === 0}>
              Очистить
            </button>
          </div>
        </div>

        {sortedStatements.length === 0 ? (
          <div className="empty-state">
            Загрузите один или несколько расчетных PDF из ADP, чтобы распознать даты, оплату REGULAR,
            VAC PAY, CUR VAC ACCR и YTD VAC ACCR.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Файл</th>
                  {editableFields.map((field) => (
                    <th key={field}>{displayLabel(field)}</th>
                  ))}
                  <th>Почасовая ставка</th>
                  <th>Использовано сейчас</th>
                  <th>Использовано YTD</th>
                  <th>Баланс payroll</th>
                  <th>Статус / заметки</th>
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
                          {displayStatus(statement.status)}
                        </span>
                        {statement.notes.length ? (
                          <ul>
                            {statement.notes.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        ) : (
                          <span>Распознано</span>
                        )}
                        {derived.softAccrualNote ? <p>{derived.softAccrualNote}</p> : null}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            onClick={() => reparseStatement(statement.id)}
                            disabled={!statement.rawText}
                          >
                            Перераспознать
                          </button>
                          <button type="button" onClick={() => removeStatement(statement.id)}>
                            Удалить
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
            <h2>Настройки</h2>
            <p>Сохраняются в этом браузере через localStorage.</p>
          </div>
          <label>
            Дата начала работы
            <input
              type="date"
              value={settings.employmentStartDate}
              onChange={(event) => updateSetting("employmentStartDate", event.target.value)}
            />
          </label>
          <label>
            Годовое право на отпуск, дней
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
            Часов в рабочем дне
            <input
              min="0"
              step="0.1"
              type="number"
              value={settings.hoursPerDay}
              onChange={(event) => updateSetting("hoursPerDay", Number(event.target.value))}
            />
          </label>
          <label>
            Часов за две недели
            <input
              min="0"
              step="0.1"
              type="number"
              value={settings.biweeklyHours}
              onChange={(event) => updateSetting("biweeklyHours", Number(event.target.value))}
            />
          </label>
          <label>
            Pay periods в году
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
            Режим сверки
            <select
              value={settings.reconciliationMode}
              onChange={(event) =>
                updateSetting(
                  "reconciliationMode",
                  event.target.value as Settings["reconciliationMode"],
                )
              }
            >
              <option value="perPayPeriod">За pay period</option>
              <option value="calendarProrated">По календарю</option>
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
  isExpanded,
  onToggle,
}: {
  row: StatementReconciliation;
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
            {displayDetectedSetup(row.detectedSetup)}
          </span>
        </td>
        <td>{row.note}</td>
      </tr>
      {isExpanded ? (
        <tr>
          <td colSpan={11} className="reconciliation-detail">
            {buildReconciliationExplanation(row)}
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

function displayLabel(field: keyof PayrollFields): string {
  const labels: Record<keyof PayrollFields, string> = {
    paymentDate: "Дата выплаты",
    payEndDate: "Дата окончания периода",
    regularCurrentHours: "Часы REGULAR",
    regularCurrentAmount: "Сумма REGULAR",
    vacPayCurrentAmount: "Текущий VAC PAY",
    vacPayYtdAmount: "VAC PAY YTD",
    curVacAccr: "CUR VAC ACCR",
    ytdVacAccr: "YTD VAC ACCR",
  };
  return labels[field];
}

function displayStatus(status: PayrollStatement["status"]): string {
  const labels: Record<PayrollStatement["status"], string> = {
    ok: "Готово",
    warning: "Проверьте",
    error: "Ошибка",
  };
  return labels[status];
}

function displayDetectedSetup(setup: DetectedVacationSetup): string {
  const labels: Record<DetectedVacationSetup, string> = {
    matches_15_day_setup: "Совпадает с 15 днями",
    matches_old_10_day_setup: "Похоже на старые 10 дней",
    unknown_or_needs_review: "Нужно проверить",
  };
  return labels[setup];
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

function buildReconciliationExplanation(row: StatementReconciliation): string {
  const payroll = formatNumber(row.payrollAccruedDaysCurrent);
  const expected = formatNumber(row.expectedAccruedDaysCurrent);
  const days = formatSignedNumber(row.accrualDifferenceDays);
  const hours = formatSignedNumber(row.accrualDifferenceHours);
  const setup =
    row.detectedSetup === "matches_old_10_day_setup"
      ? "Этот листок ближе к прежней схеме с 10 днями."
      : row.detectedSetup === "matches_15_day_setup"
        ? "Этот листок совпадает с подтвержденной схемой на 15 дней."
        : "Этот листок стоит проверить: он не близок ни к 15-дневной, ни к старой 10-дневной схеме.";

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

export default App;
