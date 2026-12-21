# Compensation: requirements

`compensation` in `ModuleKey`. Service `services/compensation` (port 4009),
remote `apps/web/compensation`. Tickets and progress:
`docs/compensation-build-plan.md`.

## 1. What it is

What each person is paid, why, since when, and what it should be next. Payroll
answers "what do we owe this month"; Compensation answers "what is the
agreement, is it fair against the band and the person's performance, and who
decided to change it". It keeps every person's package with its whole history,
the company's pay bands, and the review cycles in which managers propose
changes inside a budget and somebody above them approves.

Performance sends each person's final score (`performance.rating.finalized`).
Compensation shows it beside the pay it informs and turns it into a suggested
increase through the cycle's guidelines. A person decides; nothing is applied
by a rule.

## 2. Who uses it

- **Compensation administrator**: named when the module is switched on
  (`identity.tenant.administrator_named`). Does everything.
- **Partner**: people the settings name (HR, finance). Everything but the
  settings.
- **Manager**: sees the pay of the people under them, directly or through
  other managers, only inside a cycle that is open to them or when the company
  lets managers see their team's pay. Proposes for direct reports, approves
  what the managers under them proposed, and may ask for a change outside a
  cycle.
- **Employee**: their own package and its history, when the company shows it.
- Nobody else sees an amount.

## 3. Boots alone

`dependsOn: []`, `requiresPeopleSource: 'either'`, enriched by People and
Performance.

| Fact                                              | With the module present                                                  | Without it                           |
| ------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------ |
| Who works here, department, location, manager     | People's events                                                          | Added in Compensation, or imported   |
| The pay somebody was hired on                     | `people.person.compensation_changed`, when the company shares the amount | Entered, or imported from CSV        |
| Pay bands                                         | `people.pay_band.set` and `.corrected`, replayed                         | Entered, or imported from CSV        |
| Performance score                                 | `performance.rating.finalized`                                           | Entered per person, or imported      |
| The month's pay                                   | Payroll takes `compensation.salary.changed` and `.award.granted`         | Exported                             |

## 4. The model

- **Employee**: the projection above, plus a **grade** (the level a band is
  matched by) and whether they are left out of compensation.
- **Base pay**: dated. An amount, a currency, per year, month or hour, weekly
  hours, effective from a day, and a **reason**: hire, merit, promotion,
  market adjustment, correction, other. It names the cycle or request it came
  from and who approved it. A correction names the row it supersedes; nothing
  is edited in place.
- **Component** (a catalogue the company keeps): recurring or one-time, a
  category (bonus, commission, allowance, equity, benefit, other), and
  whether it is an amount or a percentage of base pay. A **recurring
  component** runs between two dates on one person (a target bonus of 10%, a
  car allowance); stopping it sets its end. An **award** is one payment on
  one day (a spot bonus, a signing bonus).
- **Pay band**: a grade and a currency, optionally a location; minimum,
  midpoint and maximum a year; effective from a day. Append-only.
- **Rating**: a person's final score on the company scale, effective at the
  end of a review period, from Performance or entered.
- **Review cycle**: a name, the day its changes take effect, who is eligible,
  a budget, guidelines, a day proposals are due. `draft` → `open` (managers
  propose) → `review` (approvals finish) → `approved` → `applied`; or
  `cancelled` before it is applied.
- **Proposal**: one person in one cycle: a new base pay, optionally a new
  grade (a promotion) and a one-time award, with a note. `draft` →
  `submitted` → `approved`, or sent back with a reason.
- **Request**: a proposal outside a cycle, with its own effective day.

## 5. The arithmetic

Pure, in `src/domain`, `decimal.js`, minor units out.

- **Annual base**: a yearly amount as it stands, a monthly one times twelve,
  an hourly one times weekly hours times 52. Everything below compares annual
  figures in the person's own currency. Totals are kept per currency and two
  currencies are never added.
- **Compa-ratio**: annual base over the band's midpoint, to two places.
  **Range position**: (base − minimum) ÷ (maximum − minimum), as a
  percentage; below 0% is under the band and above 100% over it.
- **Target cash**: annual base plus the recurring components in force, a
  percentage taken of the base.
- **Guideline**: a matrix of rating tier by position in the band (below,
  low, middle, high, above) giving the lowest and highest increase suggested,
  in percent. A proposal outside it is flagged and needs a note.
- **Budget**: a percentage of the eligible people's annual base, or an amount
  per currency. Spent is the sum of the proposed increases, annualised;
  awards are counted on their own line. Each manager's share is in proportion
  to their people's pay. Over budget is flagged, and stops a submission when
  the cycle says the budget is a limit.
- **Eligibility**: employed on the cycle's cut-off day, not leaving, not left
  out, and whatever departments or locations the cycle is narrowed to. A
  person can be added or removed by hand while the cycle is a draft.

## 6. A cycle's life

- **Draft**: an administrator or partner sets it up and sees who is in it,
  the budget it comes to and what the guidelines would suggest.
- **Open**: every manager with eligible reports proposes for them and
  submits. A submitted proposal waits for the proposer's own manager, then
  theirs, to the top of the chain, and then for an administrator or partner,
  who may change or approve anything at any point.
- **Review**: proposing is closed; approvals finish.
- **Approved**: nothing changes any more. The effective day can still be
  moved.
- **Applied**: each approved proposal becomes a base pay row from the
  effective day with its reason and the cycle's name, a grade change and an
  award where it carries them. `compensation.salary.changed` goes out for
  each, so Payroll pays the new amount and, when the day is in a month it
  already approved, the difference as a retrospective change.

A request outside a cycle goes through the same chain and is applied when
its last approver approves.

Every step is audited (`compensation.activity.recorded`).
`compensation.cycle.state_changed` is published without amounts.

## 7. Screens

All built from Reach, each list in the toolbar every list has.

- **Overview** `/compensation/overview`: annual base per currency, people
  with no pay, no grade or no band, how pay sits against the bands, the
  cycle in flight and its budget, changes taking effect soon and the latest
  changes, and pay by department.
- **People** `/compensation/people`: one row per person with base pay,
  annual base, grade, band position, compa-ratio, rating, target cash, last
  change. Views: everybody, no pay, out of band, changed this year.
- **A person** `/compensation/people/:personId`: the package now, where it
  sits in the band, ratings, and the history of every change with its
  reason, who decided and what it was before. Change pay, set a grade, add
  or stop a component, give an award, correct a row, enter a rating.
- **Cycles** `/compensation/cycles`, **a cycle**
  `/compensation/cycles/:id`: the worksheet. One row per eligible person
  with current pay, band, compa-ratio, rating, time since the last increase
  and how much it was, what the guideline suggests, and the proposal. The
  budget stands above it. Views: mine to propose, waiting for me, everybody,
  outside the guideline, not proposed.
- **Requests** `/compensation/requests`: changes asked for outside a cycle.
- **Bands** `/compensation/bands`: every band, the people in each and how
  they spread across it.
- **My pay** `/compensation/me`: an employee's own package and history.
- **Settings** `/settings/compensation/general` and
  `/settings/compensation/components`.

Desk work: the phone app lists these screens as desktop only.

## 8. Files

- **Import** (CSV): people and their pay, bands, ratings.
- **Export** (CSV or XLSX): the people list, a person's history, a cycle's
  worksheet, the bands.

## 9. Not in this module

Market benchmarking data, equity grants with vesting, benefits enrolment,
pay equity reporting by gender or any protected characteristic (People holds
those and does not send them), compensation letters as documents, tax, net
pay. No model reads anybody's pay.

## 10. Decisions taken for the owner to review

1. Compensation is where pay is changed once a company has it; Payroll goes
   on accepting an amount entered there and takes Compensation's events as
   it takes People's.
2. Amounts are not sealed: row level security only, as Payroll's salaries.
3. Totals are per currency. A budget is a percentage or an amount per
   currency; there are no exchange rates.
4. The approval chain is the management chain, then an administrator or
   partner. An administrator can approve at any step.
5. Managers see their team's pay only inside a cycle unless the company
   switches on "managers see their team's pay". Employees see their own
   unless the company switches it off.
6. A band is matched by grade and currency, and by location when one is set
   for it; a band with no location is the fallback.
7. Rating tiers are thirds of the company scale by default and can be moved.
8. A cycle's suggestions are advice. Nothing is proposed for a manager.
9. Applying a cycle with a day in the past is allowed and is how Payroll's
   retrospective changes arise.
10. Desktop only on the phone.
11. The assistant answers where a cycle stands and who has not proposed,
    never an amount.
12. Grade lives in Compensation. People's events carry none.
