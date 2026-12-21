# Compensation: build plan

Requirements: `docs/compensation-prd.md`. This file is the record of
progress: a box is ticked when its ticket lands. Branch `compensation`, one
pull request.

## Contracts

- [x] **CMP-001** `module.compensation` offered and administered; events in
      `packages/contracts/src/events/compensation.ts`, every field
      classified: `compensation.activity.recorded`,
      `compensation.salary.changed`, `compensation.award.granted`,
      `compensation.cycle.state_changed`.

## Domain (`services/compensation/src/domain`, test first)

- [x] **CMP-010** Money and pay: annual base from a year, a month or an
      hour; the row in force on a day; the change between two rows.
- [x] **CMP-011** Bands: the band in force for a grade, currency and
      location; compa-ratio and range position.
- [x] **CMP-012** Components: target cash; a recurring component's dates.
- [x] **CMP-013** Ratings: the one in force on a day, its tier.
- [x] **CMP-014** Guidelines: the matrix and what it suggests.
- [x] **CMP-015** Cycles: states and who may move them; eligibility; budget,
      spent and each manager's share.
- [x] **CMP-016** Proposals: states, the approval chain, what may be changed
      by whom, the checks (outside the guideline, over the band, over
      budget).
- [x] **CMP-017** The people table: row, filter, group, sort, totals per
      currency.
- [x] **CMP-018** Export tables.

## Application and storage

- [x] **CMP-020** Ports, context and roles (administrator, partner, manager,
      employee); the management chain.
- [x] **CMP-021** People: add, edit, base pay with corrections, grade,
      components, awards, ratings, leave out.
- [x] **CMP-022** CSV import of people and pay, bands and ratings.
- [x] **CMP-023** Bands, components catalogue and settings.
- [x] **CMP-024** Cycles: set up, eligibility, open, propose, submit,
      approve, send back, close proposing, approve, apply, cancel.
- [x] **CMP-025** Requests outside a cycle.
- [x] **CMP-026** Screens: overview, people, a person, cycles, a cycle,
      requests, bands, my pay, settings.
- [x] **CMP-027** Exports: CSV and XLSX.
- [x] **CMP-028** Kept answers between reads.
- [x] **CMP-030** Postgres: schema `compensation`, role `svc_compensation`,
      row level security, outbox, Drizzle unit of work; the audit consumer's
      table.
- [x] **CMP-031** Consumers: People, Performance, identity.
- [x] **CMP-032** REST `/v1/compensation`, OpenAPI, the subgraph, the
      manifest's contract test.
- [x] **CMP-033** Standalone suite: a cycle from set-up to applied, alone.

## Payroll

- [x] **CMP-040** Payroll takes `compensation.salary.changed` as dated
      compensation and `compensation.award.granted` as an adjustment in an
      open month.

## Web

- [x] **CMP-050** Remote `apps/web/compensation`: screens, types, routes.
- [x] **CMP-051** Shell: area, sidebar entry, actions, operations, settings
      pages, who sees the module.
- [x] **CMP-052** Inbox: proposals due and approvals waiting.
- [ ] **CMP-053** Words in the thirteen languages.
- [x] **CMP-054** The activity log names Compensation's acts.

## Platform

- [x] **CMP-060** Assistant: where a cycle stands, who has not proposed.
- [x] **CMP-061** Router subgraph, persisted operations.
- [x] **CMP-062** Local compose, the VM's compose and deploy script, the
      relay, CI's standalone matrix, the production workflow, the remote's
      Vercel project.
- [x] **CMP-063** `docs/environments.md`: what the owner sets before the
      first deploy.

## Not built

- **Market benchmarks.** Bands are the company's own; no survey data is
  bought or shown.
- **Equity with vesting.** Equity is a component with an amount and a date,
  not a grant with a schedule.
- **Pay-equity reports** by gender or another protected characteristic:
  Compensation holds none of those fields.
- **Letters.** No compensation statement or increase letter; Documents'
  templates when wanted.
- **Benefits enrolment.** A benefit is a component with a value, not a plan
  somebody enrols in.
- **Reminders by date.** A cycle's due date shows in the Inbox; nothing is
  sent as it nears.
- **The phone.** No Compensation screens; its Inbox rows show on a phone and
  open nothing there.
- **Typing a proposal in the worksheet's row.** A proposal is made in a
  dialog, since it also carries a grade, an award and a note.
- **The remote's Vercel project** and the secrets in
  `docs/environments.md`, "Compensation's settings": the owner's to create.
