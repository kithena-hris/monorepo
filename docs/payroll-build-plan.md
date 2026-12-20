# Payroll (preliminary): build plan

Requirements: `docs/payroll-prd.md`. This file is the record of progress: a
box is ticked when its ticket lands. Branch `payroll`, one pull request.

## Contracts

- [ ] **PAY-001** `payroll` in `ModuleKey`; `module.payroll` offered and
      administered; the tests that said it could not exist say it does.
- [ ] **PAY-002** Events in `packages/contracts/src/events/payroll.ts`, every
      field classified: `payroll.activity.recorded`,
      `payroll.period.state_changed`, `payroll.period.approved`.

## Domain (`services/payroll/src/domain`, test first)

- [ ] **PAY-010** Calendar: the month, its days, working days, cutting it at
      employment and compensation dates.
- [ ] **PAY-011** Proration by calendar days, working days and thirtieths;
      pieces of a whole month add up to one month.
- [ ] **PAY-012** Base pay, hourly pay, unpaid leave, overtime.
- [ ] **PAY-013** Recurring items and adjustments; gross, deductions, total.
- [ ] **PAY-014** Retroactive pay against frozen months, net of what later
      months settled.
- [ ] **PAY-015** Checks, and the change against last month with its reasons.
- [ ] **PAY-016** A period's states and who may move it; the checksum.
- [ ] **PAY-017** Filter, group with subtotals, sort, totals per currency.
- [ ] **PAY-018** Export tables: Summary, Lines, Payments, About.

## Application and storage

- [ ] **PAY-020** Ports, context and roles (administrator, preparer,
      approver).
- [ ] **PAY-021** Employees: add, edit, dated compensation with corrections,
      recurring items, bank account, leave out of payroll.
- [ ] **PAY-022** CSV import of employees and pay.
- [ ] **PAY-023** Pay items catalogue and settings.
- [ ] **PAY-024** Periods: open, read live, time inputs, adjustments, send,
      approve (freeze), send back, mark paid, reopen.
- [ ] **PAY-025** Screens: overview, runs, a run, an employee's month,
      employees, an employee, settings.
- [ ] **PAY-026** Export: CSV and XLSX, all rows or the filtered ones,
      audited.
- [ ] **PAY-027** Migrations: `payroll` schema, RLS, outbox, role
      `svc_payroll`.
- [ ] **PAY-028** Drizzle unit of work; bank accounts encrypted.
- [ ] **PAY-029** Consumers: People, Time Off, identity.
- [ ] **PAY-030** REST v1, OpenAPI, the subgraph, idempotent writes, activity.
- [ ] **PAY-031** In-memory stores, the scenario, `just standalone payroll`.

## Web (`apps/web/payroll`)

- [ ] **PAY-040** The remote: build, federation, SSR, routes manifest, tests.
- [ ] **PAY-041** Overview.
- [ ] **PAY-042** Pay runs.
- [ ] **PAY-043** A pay run: views, filters, group by, sort, columns, totals,
      the actions of each state.
- [ ] **PAY-044** An employee's month: lines, time inputs, adjustments.
- [ ] **PAY-045** Employees and an employee: pay setup, import.
- [ ] **PAY-046** Settings: general, pay items.
- [ ] **PAY-047** Export dialog.

## Wiring

- [ ] **PAY-050** Shell: area, sidebar, screens, operations, actions,
      settings, persisted operations.
- [ ] **PAY-051** Gateway graphs, compose, VM deploy, CI matrix, production
      workflow, back-office module list, audit.
- [ ] **PAY-052** Words in every language.
- [ ] **PAY-053** Phone: desktop only.
- [ ] **PAY-054** `CLAUDE.md`, `DESIGN.md`, `PRODUCT.md`.

## Not built, and why

(filled as the build goes)

## Progress notes

(filled as the build goes)
