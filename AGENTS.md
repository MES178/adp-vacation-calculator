# Project Notes

This is a static client-side React/Vite app. Keep payroll PDF processing entirely in the browser.

Rules for future agents:

- Do not add a backend, telemetry, analytics, or external API uploads.
- Keep PDF parsing local with `pdfjs-dist`.
- Preserve GitHub Pages compatibility.
- Treat older 10-day vacation accrual signals as soft notes, not hard errors.
- Prefer small, testable utility functions for parsing and calculations.
- Manual correction in the table is an MVP requirement; do not remove it.
