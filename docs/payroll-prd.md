# Payroll (preliminary): requirements

`payroll` in `ModuleKey`. Service `services/payroll` (port 4008), remote
`apps/web/payroll`. Tickets and progress: `docs/payroll-build-plan.md`.

## 1. What it is

Every month a company has to tell whoever runs its payroll what each employee
is owed before tax: the salary, what changed, who joined or left part-way, the
unpaid days, the overtime, the bonus. Today that is a spreadsheet assembled
from HR, attendance and email. This module is that spreadsheet, computed.

**Preliminary payroll** is the term of art (vorbereitende Lohnbuchhaltung):
everything up to the gross figure and the facts behind it. Tax, social
insurance and net pay are computed by the payroll provider (DATEV, a bureau,
an in-house engine) from what this module hands over. The module never shows
a net figure and never calls a gross figure a payment.

## 2. Who uses it

- **Payroll administrator**: named when the module is switched on
  (`identity.tenant.administrator_named`). Does everything.
- **Preparer** and **approver**: people the settings name. A preparer edits
  an open month and sends it for approval; an approver approves or sends it
  back. With "a second person approves" on, the approver is never the person
  who sent it.
- Nobody else. A manager sees no pay here, and an employee has no screen: a
  payslip is the provider's document, with the net on it.

## 3. Boots alone

`dependsOn: []`, `requiresPeopleSource: 'either'`, enriched by People and
Time Off.

| Fact                                                                                         | With the module present                                                            | Without it                             |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------- |
| Who is employed, from when to when, department, location, legal entity, cost centre, manager | People's events                                                                    | Added in Payroll, or imported from CSV |
| Salary                                                                                       | `people.person.compensation_changed`, when the company shares the amount in events | Entered in Payroll, or imported        |
| Unpaid days, overtime, hours worked                                                          | `timeoff.period.closed`                                                            | Entered per employee on the month      |

A salary People withholds from its events is entered in Payroll; the month
says whose is missing. An amount entered in Payroll is never overwritten by a
later event that carries none.

## 4. The model

- **Employee**: the projection above, plus what only Payroll holds: personnel
  number (the provider's), bank account (IBAN, BIC, holder), and whether they
  are left out of payroll.
- **Compensation**: dated. An amount, a currency, per month, per year or per
  hour, weekly hours, effective from a day. A correction names the row it
  supersedes; nothing is edited in place.
- **Pay item** (wage type): a catalogue the company keeps. Earning or
  deduction, a category (salary, bonus, commission, overtime, allowance,
  reimbursement, unpaid leave, other), and a **code**, the provider's number
  for it (a DATEV Lohnart). Base salary, hourly wages, overtime, unpaid leave
  and retroactive pay are built in.
- **Recurring item**: a pay item an employee gets every month between two
  dates (a travel allowance, a loan repayment).
- **Pay period**: one calendar month. `open` → `in_review` → `approved` →
  `paid`. Sent back or reopened to `open` with a reason; a paid month is never
  reopened.
- **Adjustment**: a one-off line on one employee in one month, with a note.
- **Time input**: unpaid days, overtime hours and hours worked for one
  employee in one month, from Time Off's close or typed.

## 5. The computation

Pure, in `src/domain`, `decimal.js`, minor units out. For one employee and one
month:

1. **Base pay.** The month is cut where employment starts or ends and where
   compensation changes; each piece pays its share of the monthly amount (a
   yearly amount is a twelfth). The share follows the company's proration
   rule: calendar days (default), working days Monday to Friday, or
   thirtieths. Pieces covering a whole month always add up to exactly one
   month.
2. **Hourly pay.** Hours worked times the rate. No hours is zero and a flag.
3. **Unpaid leave.** Days times the daily rate under the same rule, as a
   negative earning.
4. **Overtime.** The amount Time Off priced, when it sent one; otherwise hours
   times the hourly rate (monthly × 12 ÷ 52 ÷ weekly hours) times the
   company's multiplier.
5. **Recurring items** whose dates touch the month, in full.
6. **Adjustments** as entered.
7. **Retroactive pay.** For each of the last twelve approved months, steps 1
   to 4 are computed again from today's facts. What that differs from the
   frozen month by, less what later months already settled, is one line
   naming the month it corrects.

Gross is the sum of earnings, deductions the sum of deductions, **total**
gross less deductions. Every amount is in the employee's currency and totals
are kept per currency.

**Loss of pay** is what a month pays less than a full one for days not
worked: the days outside somebody's employment and their unpaid leave. It is
read from the statement's own lines, so an approved month explains itself as
an open one does, and says a full month, the days not employed and what they
would have paid, the unpaid days and what one day is worth under the
company's rule, and the total. Hourly pay has no full month and so no loss.
A salary changing inside a month is not a loss.

**Leave.** Time Off's month close tells Payroll each absence that began in
the month: its type, whether it is paid, unpaid or statutory, its dates and
its working days. Payroll keeps them with the month's time and lists them on
one employee's month, so somebody reading a month sees every absence and
which ones changed pay. Only unpaid days change it.

**Checks** on every row: no salary, no bank account, no personnel number,
joined or left this month, salary changed, unpaid leave, no hours for an
hourly employee, a total below zero, and a total that moved against last
month by more than the company's threshold (10% by default), with the lines
that explain it.

## 6. A month's life

- **Open**: computed live from the facts each time it is read.
- **In review**: sent by a preparer; still live, edits refused.
- **Approved**: every row is frozen with a checksum. From here the exports are
  final, and a later change to a salary becomes retroactive pay next month.
- **Paid**: marked with the day the payments went out.

Every transition, adjustment and export is audited
(`payroll.activity.recorded`). `payroll.period.state_changed` and
`payroll.period.approved` are published without amounts.

## 7. Screens

All built from Reach, each in the toolbar every list has (`DESIGN.md`, "One
toolbar").

- **Overview** `/payroll/overview`: this month's state and next step, the
  totals, what needs attention, what changed since last month, twelve months
  of totals, and the total by department.
- **Pay runs** `/payroll/runs`: every month, by state, with its totals.
- **A pay run** `/payroll/runs/:month`: one row per employee with base pay, a
  column per category in use, gross, deductions, total and the change against
  last month. Views: all, needs attention, changed, joiners, leavers. Filters:
  department, location, legal entity, cost centre, manager, pay type,
  currency, check. Group by any of the first seven, with subtotals; a totals
  row at the foot. Sort and columns in the View menu. Send for approval,
  approve, send back, mark paid, reopen, export.
- **An employee's month** `/payroll/runs/:month/:personId`: every line with
  where it came from, the time inputs, the adjustments, and the last six
  months.
- **Employees** `/payroll/employees` and `/payroll/employees/:personId`: pay
  setup. Dated compensation, recurring items, bank account, personnel number,
  and the months paid. Add, import from CSV.
- **Settings** `/settings/payroll/general` and `/settings/payroll/items`: pay
  day, currency, proration, overtime multiplier, threshold, who prepares and
  approves, and the pay item catalogue with its codes.

Desk work: the phone app lists these screens as desktop only.

## 8. Export

Any month, any time; an export of a month not yet approved says so in the
file.

- **XLSX**: one workbook. _Summary_ (a row per employee, a column per pay
  item, totals), _Lines_ (a row per pay line: personnel number, item code,
  quantity, rate, amount), _Payments_ (name, IBAN, BIC, amount, currency,
  reference) and _About_ (month, state, who approved and when, checksum).
- **CSV**: each of the first three as its own file, comma with a decimal
  point or semicolon with a decimal comma.
- All rows, or only the rows the filters leave.

The _Payments_ sheet carries the preliminary total. A company whose provider
returns net amounts pays those instead; the sheet is for companies that pay
gross (contractors) or key the net in before upload.

## 9. Providers, later

Nothing in the module knows a provider's name today. Three things make one an
adapter, not a rewrite: the item **code** on every line, the **personnel
number** on every employee, and an export **format** registry in the
application layer that CSV and XLSX are the first two entries of. DATEV
becomes a third entry (its ASCII import file from the same _Lines_ rows) and,
after it, a port that sends the approved month and reads the net back.

## 10. Not in this module

Tax, social insurance, net pay, payslips, statutory filings, benefits
administration, salary bands and reviews, expense approval, time tracking.
No model reads pay.

## 11. Decisions taken for the owner to review

1. A new module key, `payroll`, and `compensation` stays unbuilt.
2. Gross only (§1).
3. People's salary arrives only when the company shares amounts in events;
   otherwise it is entered in Payroll (§3).
4. Calendar days is the default proration rule.
5. Overtime multiplier defaults to 1; Time Off's own price wins.
6. Retroactive pay looks back twelve approved months.
7. A paid month is never reopened.
8. A second approver is off by default.
9. Bank accounts are kept in Payroll, encrypted, for the Payments sheet.
10. Recurring items are paid in full in a part month.
11. Working days are Monday to Friday; public holidays are not subtracted.
12. Desktop only on the phone.
13. Only payroll staff see the module. An administrator, a preparer or an
    approver has Payroll in the sidebar; for everybody else it is not there,
    and its settings are an administrator's alone.
14. Back pay for a month that was never approved is paid only to somebody who
    started within the last twelve months.
15. People's salary event is taken only when it says what the amount is for
    (a month, a year, an hour) or Payroll already knows from an earlier one.
16. A bank account is an IBAN, whose checksum is verified, or a local number
    kept as typed. It is sealed with `PAYROLL_ENCRYPTION_KEY`; without the
    key Payroll refuses to keep one and the Payments sheet leaves the column
    empty. Salaries and statements are not sealed: row level security only.
17. An approved month keeps who each person was at approval (department,
    cost centre, number). The bank account is read when the file is written.
18. A month is reopened only while no later month is approved or paid.
19. Time entered in Payroll wins over what Time Off sent, until it is
    cleared. Time Off's close counts for the month it ends in.
20. A file exported before approval is named `-preliminary`.
21. A pay item's kind (earning or deduction) cannot change once made.
22. Grand totals stand above the table as four figures, per currency, and
    each group's subtotals are in its heading: Reach's table has no footer
    row, and one was not added for a single screen.
23. The columns shown are in the address, like every filter, so a view of
    the run is a link.
24. An import file is held under 700 KB (about ten thousand rows): it
    travels in one request.
25. A department, a location, a legal entity and a cost centre are picked
    from the ones in use; typing a new name adds it. Standing alone, Payroll
    has no other list to pick from.
26. Time Off's first-load JavaScript budget went from 566 KB to 567 KB
    (`apps/web/acceptance/perf.acceptance.test.ts`). Payroll adds to the
    shell what every module adds, a sidebar entry, an area and its actions,
    and the page measured 566.14.
27. Payroll's words were translated in the session, not by the model the
    translations workflow uses, and have not been read by a native speaker.
    A pay run is "Abrechnungslauf", "cycle de paie", "ciclo de nómina"; a pay
    item is "Lohnart", "rubrique de paie", "concepto de nómina".
28. Time Off's close names each absence's type to Payroll, except a type
    teammates see only as "Off" (sick, parental): that one arrives with
    its dates, its days and whether it is paid, and without its name, and
    Payroll shows it as "Time off".
29. Time Off's close lists everybody who took leave, not only people who
    clocked time, and one line a person whichever teams they clocked in.
    Before, a month of unpaid leave with no clocked time was never sent, and
    Payroll would have paid it in full.
30. Loss of pay is worked out with the proration rule in force when the
    month is read. A company that changes its rule reads old months by the
    new one; keeping the rule on the approved month is later work.
31. The run and the employees list answer a hundred rows at a time. Each
    group's count and subtotals come with the first answer, from Payroll, so
    a heading is right before its rows have arrived. The export is unchanged:
    a file is every row.
32. The assistant answers the people who run payroll three things: where
    the recent pay runs stand, who needs a look before the month in hand is
    sent and why, and who joined, left or is paid differently. Never an
    amount, a rate or a bank account, and not a total either: an answer may
    be read in a chat app.
33. No model reads anybody's pay. What the screens offer at the window's
    foot is computed by Payroll from the page's own figures. Payroll is not
    one of the places a model may read content.
