# ADP Vacation Calculator

A static React + TypeScript MVP for parsing ADP payroll PDF statements in the browser and calculating vacation days for a confirmed 15-day annual vacation entitlement.

## Privacy

Your PDFs are processed locally in your browser. No files are uploaded or sent to a server. The app has no backend, analytics, or external API calls.

## Features

- Upload one or multiple ADP payroll PDFs.
- Parse payment date, pay end date, REGULAR pay, VAC PAY, CUR VAC ACCR, and YTD VAC ACCR.
- Calculate hourly rate, current/YTD used vacation days, payroll vacation balance, and contractual vacation accrual.
- Reconcile payroll accrual against the confirmed 15-day/year vacation setup.
- Show a soft note when payroll accrual appears closer to the older 10-day setup than the confirmed 15-day setup.
- Edit parsed statement values directly in the table.
- Save settings and parsed statements in localStorage.
- Export parsed statements to CSV.
- Export and import all app data as JSON.

## Default Settings

- Employment start date: `2026-01-26`
- Annual vacation entitlement: `15` working days
- Standard biweekly hours: `76`
- Standard workday: `7.6` hours
- Standard pay periods per year: `26`
- Reconciliation mode: `perPayPeriod`

## Reconciliation

The Reconciliation section compares payroll vacation accrual from each uploaded statement against the confirmed 15-day/year agreement.

Per statement:

```text
hourlyRate = regularCurrentAmount / regularCurrentHours
payrollAccruedDaysCurrent = curVacAccr / hourlyRate / hoursPerDay
expectedAccruedDaysCurrent = annualEntitlementDays / standardPayPeriodsPerYear
oldSetupExpectedAccruedDaysCurrent = 10 / standardPayPeriodsPerYear
accrualDifferenceDays = payrollAccruedDaysCurrent - expectedAccruedDaysCurrent
accrualDifferenceHours = accrualDifferenceDays * hoursPerDay
accrualDifferenceDollars = accrualDifferenceHours * hourlyRate
```

Setup detection compares the current payroll-accrued days against both the confirmed 15-day setup and the previous 10-day setup. A statement is considered close enough when it is within `0.05` days.

Detected setup labels:

- `Matches 15-day setup`
- `Likely old 10-day setup`
- `Needs review`

Cumulative reconciliation is based only on uploaded statements. Upload all paystubs for the vacation year for a complete picture. This app is a calculation aid, not payroll or legal advice.

## Local Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

The static build is emitted to `dist/`.

## Tests

```bash
npm test
```

The reconciliation tests cover old 10-day setup detection, correct 15-day setup detection, unknown setup detection, and summary totals.

## GitHub Pages

The Vite config uses `base: "./"` so the built app works from a GitHub Pages project path. Build the project and publish the `dist/` folder with your preferred GitHub Pages workflow.

## Parser Notes

ADP PDF text extraction can vary. The parser supports trailing minus values such as `52.70-`, comma-formatted currency, repeated REGULAR rows, and low-confidence warnings. If a field is missing or uncertain, edit the table cell and the derived calculations will update immediately.
