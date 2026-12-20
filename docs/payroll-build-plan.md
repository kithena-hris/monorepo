# Payroll (preliminary): build plan

Requirements: `docs/payroll-prd.md`. This file is the record of progress: a
box is ticked when its ticket lands. Branch `payroll`, one pull request.

## Contracts

- [x] **PAY-001** `payroll` in `ModuleKey`; `module.payroll` offered and
      administered; the tests that said it could not exist say it does.
- [x] **PAY-002** Events in `packages/contracts/src/events/payroll.ts`, every
      field classified: `payroll.activity.recorded`,
      `payroll.period.state_changed`, `payroll.period.approved`.

## Domain (`services/payroll/src/domain`, test first)

- [x] **PAY-010** Calendar: the month, its days, working days, cutting it at
      employment and compensation dates.
- [x] **PAY-011** Proration by calendar days, working days and thirtieths;
      pieces of a whole month add up to one month.
- [x] **PAY-012** Base pay, hourly pay, unpaid leave, overtime.
- [x] **PAY-013** Recurring items and adjustments; gross, deductions, total.
- [x] **PAY-014** Retroactive pay against frozen months, net of what later
      months settled.
- [x] **PAY-015** Checks, and the change against last month with its reasons.
- [x] **PAY-016** A period's states and who may move it; the checksum.
- [x] **PAY-017** Filter, group with subtotals, sort, totals per currency.
- [x] **PAY-018** Export tables: Summary, Lines, Payments, About.

## Application and storage

- [x] **PAY-020** Ports, context and roles (administrator, preparer,
      approver).
- [x] **PAY-021** Employees: add, edit, dated compensation with corrections,
      recurring items, bank account, leave out of payroll.
- [x] **PAY-022** CSV import of employees and pay.
- [x] **PAY-023** Pay items catalogue and settings.
- [x] **PAY-024** Periods: open, read live, time inputs, adjustments, send,
      approve (freeze), send back, mark paid, reopen.
- [x] **PAY-025** Screens: overview, runs, a run, an employee's month,
      employees, an employee, settings.
- [x] **PAY-026** Export: CSV and XLSX, all rows or the filtered ones,
      audited.
- [x] **PAY-027** Migrations: `payroll` schema, RLS, outbox, role
      `svc_payroll`.
- [x] **PAY-028** Drizzle unit of work; bank accounts encrypted.
- [x] **PAY-029** Consumers: People, Time Off, identity.
- [x] **PAY-030** REST v1, OpenAPI, the subgraph, idempotent writes, activity.
- [x] **PAY-031** In-memory stores, the scenario, `just standalone payroll`.

## Web (`apps/web/payroll`)

- [x] **PAY-040** The remote: build, federation, SSR, routes manifest, tests.
- [x] **PAY-041** Overview.
- [x] **PAY-042** Pay runs.
- [x] **PAY-043** A pay run: views, filters, group by, sort, columns, totals,
      the actions of each state.
- [x] **PAY-044** An employee's month: lines, time inputs, adjustments.
- [x] **PAY-045** Employees and an employee: pay setup, import.
- [x] **PAY-046** Settings: general, pay items.
- [x] **PAY-047** Export dialog.

## Wiring

- [x] **PAY-050** Shell: area, sidebar, screens, operations, actions,
      settings, persisted operations.
- [x] **PAY-051** Gateway graphs, compose, VM deploy, CI matrix, production
      workflow, back-office module list, audit.
- [x] **PAY-052** Words in every language.
- [x] **PAY-053** Phone: desktop only.
- [x] **PAY-054** `CLAUDE.md`, `DESIGN.md`, `PRODUCT.md`.

## Explaining a month, paging and the assistant

- [x] **PAY-055** Time Off's `PeriodClosed` carries each person's leave by
      type, and everybody who took leave; Payroll keeps it with the month's
      time (PRD §5, §11.26, §11.27).
- [x] **PAY-056** `lossOfPay`, from a statement's lines; on every row and in
      every group's totals (PRD §5).
- [x] **PAY-057** One employee's month: Loss of pay and Leave in this month;
      a Loss of pay column in the run.
- [x] **PAY-058** The run and the employees list a page at a time, with
      Reach's `groupCount` for a heading that counts its whole group, kept
      for the tab by the shell (`payrollPage`, `useCachedRead`).
- [x] **PAY-059** The assistant's three capabilities, over
      `ASSISTANT_PAYROLL_TOKEN` (PRD §11.30).
- [x] **PAY-060** What to do next at the window's foot, on the overview, a
      run and one employee's month (PRD §11.31).
- [x] **PAY-061** The new words in every language.

## Not built, and why

- **Tax, social security and net pay.** Preliminary payroll is gross: the
  provider computes the rest (PRD §1, §10).
- **A provider connection.** DATEV and others come later (PRD §9). What they
  need is already in the export: a personnel number on every row, a provider
  code on every pay item, and the Lines table.
- **Payslips.** The provider issues them.
- **Phone screens** (PRD §11.12). The phone's coverage gate
  (`apps/tenant-mobile/scripts/coverage.mjs`) reads four modules' operations
  and Payroll is not among them, so nothing lists it.
- **Amounts through the assistant, and a model's words about pay** (PRD
  §11.30, §11.31).
- **Loss of pay as a column of the export.** The file's lines already carry
  the unpaid days and the part month a provider needs.
- **The proration rule kept on an approved month** (PRD §11.28).
- **Public holidays in working days** (PRD §11.11).
- **Translated refusals.** A service's messages are English everywhere but
  People and Documents; Payroll's follow when the rest do.

## Progress notes

- 2026-12-20: contracts, domain, service, migrations, the remote and the
  wiring landed on `payroll`. Before the first deploy the owner sets, in the
  `production` environment: `PAYROLL_API_TOKEN`, `PAYROLL_ENCRYPTION_KEY`,
  `PAYROLL_REMOTE_SSR_SIGNING_KEY`, and the variables
  `VERCEL_PROJECT_ID_PAYROLL_REMOTE_PRODUCTION`,
  `PAYROLL_REMOTE_URL_PRODUCTION` and
  `PAYROLL_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`
  (`docs/environments.md`, "Payroll's settings"). Until then a merge deploys
  everything else and skips Payroll with a warning.
- 2026-12-20, second pull request (`payroll-explain`): PAY-055 to PAY-061.
  One more secret for the owner, optional: `ASSISTANT_PAYROLL_TOKEN`
  (`openssl rand -hex 32`). Without it the assistant treats Payroll as absent
  and the deploy warns.
- 2026-12-20, set for production: the remote's Vercel project
  (`kithena-payroll-remote`, at `payroll.kithena.com`), its three variables,
  `PAYROLL_REMOTE_SSR_SIGNING_KEY`, `PAYROLL_API_TOKEN`,
  `PAYROLL_ENCRYPTION_KEY` and `ASSISTANT_PAYROLL_TOKEN`. Still the owner's:
  the encryption key's spare in 1Password, read off the VM after the first
  deploy and before anybody keeps a bank account.
