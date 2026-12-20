# Redesign, November 2026

The brief, as given: pages use cards; far fewer tabs, named formally; widgets
and tiles fit what they hold instead of stretching to the window; charts and
icons where they say more than words; one column only where several are not
better; the sidebar simpler; every module and every design-system component
reviewed; nothing left broken. Decisions below were taken without review and
are open to it.

## Principles

1. **Widgets, two to a row, across the page.** A dashboard is a `WidgetGrid`:
   two columns, each half the row, and the grid as wide as the page (since
   December 2026; it stopped at 71rem before, which left the rest of a wide
   window empty). One-figure tiles share a row equally. A widget spans half
   the row or the whole of it by what it holds.
2. **Cards group.** Every titled group on a page is a card (`Widget`, `Card`,
   or a surfaced `PageSection`). A list or table inside a card is the card's
   body, never a second card.
3. **Few tabs, formal names.** At most three tabs a section, nouns, no first
   person ("I owe", "Mine", "My learning", "Waiting" become "Assigned",
   "Personal", "Enrolled", "Pending"). Anything that is not one of the
   section's views is a page of its own in the header's More menu.
4. **Fewer places.** Configuration (templates, automations, agencies) lives in
   Settings or the More menu, not as sections beside the work.
5. **Figures are tiles of one size; trends are charts.** A number gets a tile;
   a series gets a sparkline or a bar chart, never a sentence.
6. **One component per job.** Screens are built from Reach only; when Reach
   lacks something, Reach gets it.

## Design system (packages/ui)

| Component              | Change                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `Widget`, `WidgetGrid` | New. Titled card with icon tile, count, one action, flush body; a grid the page's width. |
| `List`                 | Flush inside any surface: no card inside a card.                                         |
| `Card`                 | Marks itself a surface, so lists in it are flush.                                        |
| `PageSection`          | A surfaced section marks itself a surface.                                               |
| `DataTable`            | The card is as wide as its columns, not the page; column dividers only on hover.         |
| `Stat`                 | Used only as a fixed-size tile (`WidgetGrid size="sm"`).                                 |
| `TertiaryNav`          | Formal labels come from the manifests; at most three tabs a section.                     |

## Navigation, by module

**People**: Directory · Review (Pending · Flagged · Submitted · History) ·
Import and export · Insights (Summary · Workforce, each one page).

**Time Off**: under Time off, Overview · Requests · Approvals (Pending ·
Upcoming · History) · Calendar (Month · Timeline · Year); under Hours and
reports, Attendance (Live · Timesheet · Exceptions) · Insights. One button
(Request time off) and one Actions menu, grouped, on every page; what Kithena
suggests is offered in the assistant's container at the window's foot, never
as content of the page (December 2026).

**Performance**: Overview · Reviews (Assigned · Received · Completed) ·
Feedback (Received · Given · Requests) · Goals (Personal · Team · Company) ·
Learning (Enrolled · Catalogue · Sessions) · Cycles · Calibration. Recognition,
private notes, unlock requests, form templates and automations are in the
header's More menu.
Redesigned in December 2026: a cycle says what it waits for and offers the one
action that moves it; rules can be put on anybody, ask before letting new
matches in, and end; feedback opens on the people it is likely for; one export
dialog covers spreadsheets, PDFs and filing to Documents; what Kithena suggests
and what it is working on are at the window's foot (`apps/web/DESIGN.md`,
"Performance").

**Recruiting**: Overview · Jobs (All jobs · Requisitions) · Candidates
(All candidates · Talent pools) · Interviews · Offers · Analytics (one
dashboard: figures, six charts, Build a chart and Fairness on one page, where
it had seven tabs). The internal
job board and agencies are in the More menu.

**Onboarding**: Overview · Tasks · Templates · Analytics.

**Documents**: Documents.

## Settings

People's Organisation settings had eight tabs; they are one page, every part a
card, and an address naming a part scrolls to it. Integrations dropped its tab
row: the directory of integrations is the page, and each card opens that
integration as a page of its own with a way back.

## Pages

Every home and overview page becomes a widget dashboard: Home, Time Off's
Overview, Performance's Overview, Recruiting's Overview, Onboarding's
Overview, and each Insights page's figures. Lists of work are flush lists in
widgets; figures are fixed tiles; trends are charts.
