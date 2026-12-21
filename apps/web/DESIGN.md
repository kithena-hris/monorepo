# Design

The tenant app draws only from Reach (`packages/ui`): its tokens, components and motion. This file records how screens compose Reach, not a second system. When a screen needs something Reach lacks, Reach gets a variant first.

## The sidebar

- **A rail** (`shell-sidebar.tsx`, Reach's `PageLayout sidebarRail` with no panel): the company's mark, Search, every area as an icon named by its tooltip, then Settings and you at the foot. It is fixed while the page scrolls, and it never collapses, because there is nothing beside it to put away.
- **An area's sections fly out of its icon** on hover (Reach's 50 ms), on focus, on a tap, or with →: its name, its sections, and at the foot its settings and anything it pins (Time Off's clock). They come out over the page, never beside it, so the page keeps its whole width. An area with one page is named by its tooltip.
- **An area may group its sections** (`group` in its manifest): the flyout lists them under those headings, the group named as the area itself under the flyout's own title. Time Off's are Time off (Overview, Requests, Approvals, Calendar) and Hours and reports (Attendance, Insights).
- **Never scrolls, never cuts a word**: the rail holds one icon per area, a flyout only one area's sections, and section names wrap (`NavItem wrap`).
- **No keys on rows**: shortcuts live in the rail's tooltips, the search palette and the help sheet.
- **A press is never ignored**: the item is marked on its way at once (`NavItem pending`); every page a flyout leads to is fetched as the pointer or keyboard comes into it; a press whose page has not come after 8 seconds is loaded the ordinary way.

## One scroll

- **The window is the only scroll.** No page holds its content in a box of its own height: a long table grows the page (`DataTable fill` scrolls with the window, its rows virtualized against it and the next page asked for as the page nears its end), and the board's columns are as tall as their cards.
- **The page's header sticks** (`PageHeader`, at a desk): the breadcrumb rides away above it, the description folds as it lands, and the title, its status, the actions and the tabs stay. It spans the content column edge to edge (`--reach-page-gutter`), on the chrome material with a hairline once stuck. Nothing under it moves as it folds.
- **What sticks under it reads `--reach-sticky-top`**: a table's header, a toolbar, the Inbox's list toolbar, the directory's quick look and a list-detail's detail pane, which is the one thing that scrolls on its own, and only when it is taller than the window.
- **A table wider than the page scrolls sideways in its own box**, and its header still pins: it rides down the box under the page's header (`table-pin-head`). The row's box and its pinned column (the name) stay at the start while the rest scrolls past. The browser does the scrolling, never script: a gesture that starts sideways only keeps the page from sliding down under it.
- **A long list says how many it holds and where the reader is in it.** Under every table and virtual list, short or long, one pill (`ScrollPosition`): a map of the list on its side (every row, the rows loaded, a bright segment for the rows on screen that glides with the scroll and back), "Showing 200 of 1,003" running up as pages land, and Back to top once the first row is gone. It floats at the window's foot while the list runs past it and settles under the last row. Picking rows turns that same place into the selection's bar (inverted, as a mode the page is in), still led by the map and "150 of 1,000", then the count picked, the actions and the way out: one thing at the window's foot, the way a phone's toolbar becomes the selection's, so the reader never loses their place to it. Nothing marks scroll progress across the top of the window.
- **Sticky bars are solid.** A page's header and toolbar hide what scrolls under them rather than blurring it; glass is for what floats over the page (the phone's tab bar), not for bars the page passes beneath.
- **The directory's quick look opens on a click**, never by itself: until then the table has the page's width.

## One width

- **A page fills its column.** What a screen puts on the page reaches the edge its header and its tables reach: a widget grid, a list, a card, a settings page. Nothing stops short and leaves the rest of the window empty. The width is Reach's to give (`PageLayout`'s column, `--reach-page-gutter`); a screen sets no `max-w-*` on a region of the page and never narrows a `WidgetGrid`.
- **Three things are narrower, and each says why in its classes.** A column someone reads or writes top to bottom (a review being answered, a form being built) is centred (`mx-auto`), so the room left is on both sides. A control keeps its own measure, set in Reach (`Field` at 28rem, a line of text at `max-w-prose`), and lifts it under a finger (`touch:max-w-none`). What opens over the page (a dialog, a popover) has the width of what it holds.
- **`page-width.test.ts` holds this** for every app and remote under `apps/web`: a cap of `2xl` or more on a line that is none of the three fails the unit tests.

## One toolbar

- **A list's toolbar reads the same on every screen**: search first, then the filters in force as chips with a dashed **Add filter** after them and Clear all once there are any, then one **View** menu at the row's end (Reach's `Toolbar`, `ChipRow` and `ViewMenu`). People's directory is the pattern; the cycles list, a cycle's people and a rule's audience follow it.
- **A filter stays in the row; how the list is laid out folds away.** A filter changes which rows there are, so the ones in force can be seen and removed where they stand, and more are built in the conditions dialog (`FilterBuilder`), applied on Apply. The order, the grouping and the columns change how the rows are arranged and never which, so they are `ViewMenuSection`s in the View menu. Neither is a `Select` standing in the toolbar.
- **A list by state is a row of views above it**: view chips (`ChipGroupItem variant="view"`), one at a time, each with its count whichever is open.
- **All of it is in the address** (`?state=`, `?filter=`, `?match=`, `?group=`), so a filtered, grouped list is a link.
- **A widget is not a list.** Its `toolbar` keeps its few filters and its sort where a glance finds them (see Widgets and cards).
- **`list-controls.test.ts` holds what can be read from the source** for every app and remote under `apps/web`: a screen that offers an order or a grouping offers it in `ViewMenu`, and a screen that builds conditions shows them as chips with Add filter. It names the screens not yet in this shape, and the list only gets shorter: the Documents library and the Inbox open their conditions from a Filters button. One more is out of its reach and still to move: People › Review narrows by team and missing field with two `Select`s.

## Widgets and cards

- **Two columns at most, on every page.** A dashboard is a `WidgetGrid`: its widgets sit in two columns, each half the row, and one under 39rem; never three side by side, because a third loses the context of the first. A `Widget` with `span` 1 or 2 takes half the row, 3 or 4 the whole of it; anything else laid out beside widgets (a `ChartCard`, an assistant card) takes `widgetSpan(n)`. Cards laid out on a page outside a grid follow the same rule: two to a row at most. Small controls inside one card (a row of form fields, a set of choice cards) are not columns of the page.
- **A figure is a `Stat` tile on `WidgetGrid size="sm"`**, all tiles one size, with an icon. A trend is a chart, never a sentence.
- **Every widget leads somewhere.** A tile opens what it counts (`Stat`'s `href`: the label is the link, stretched over the tile, with a chevron); a widget or chart card carries its one action in its header (Open Inbox, All jobs, Calibrate, Remind, Team calendar). A figure with nothing to do about it is a figure nobody needed.
- **A table never shows a loaded row empty.** It draws ahead in the direction it moves, and a jump past what is drawn (a fling, a scrollbar drag, Back to top) is drawn inside the scroll event (`useCatchUp` in `lib/draw-ahead.ts`), so the frame it paints has the rows, not hairlines filling in.
- **A list widget shows its top five, never the whole list.** `WIDGET_LIMIT` (5) rows, as the widget's `toolbar` cuts them: a `SegmentedControl` of a few filters and a sort `Select`, both in the query string, so a filter changes which five show, never how many. Its `insight` sits above the rows on the card's sunken fill and says what the filtered rows add up to (a segmented `Progress`: overdue, this week, later; screening, interviewing, at offer). Its header offers "See all N" to the full list only when there are more than five; exactly five, or fewer, and the header has no link. Rows carry their detail: who and what it is about, when, and its state.
- **A widget that holds back rows says so.** Its count (`meta`) is every row there is, never how many it drew, and its `footer` reads "Showing 5 of 23" with the way to the rest: the full page, or the whole list over the page. Home's To do and Who's out do this; their filters are `Select`s and To do's grouping and order sit in one View menu, kept in the browser rather than the query string, because Home has one address and a filter there must not read the page again.
- **A widget is a card with a header**: an icon in a tinted tile, the title (wrapped, never cut), a count or state as `meta`, and one way on. A list or a table inside it is its body, flush to its edges (`flush`); a card never holds a second card. `Card`, a surfaced `PageSection` and `Widget` mark themselves `data-surface`, and `List` and `Table` drop their own card inside one.
- **A table spans the page.** Only one whose columns are laid out on fixed widths (`columnSizing="fixed"`) is as wide as they are.
- **Every titled group on a page is a card.** One column only where several would not read better; a profile's sections sit two to a row on a wide page.

## Navigation

- **Few places, few tabs, formal names.** At most three tabs a section, named as nouns with no first person (Pending, Upcoming, History; Assigned, Received, Completed), and a section with one view draws no tab row. Anything that is not one of a section's views is a page of its own in the header's More menu (manifest actions with `menu: true`). The places of every module are listed in `docs/redesign-2026-11.md`.
- **A page is one page, not a set of tabs.** Insights, Recruiting's Analytics and People's Organisation settings draw every part on one page; an address that names a part scrolls to it. Integrations is a directory whose cards open each integration as a page of its own, with one way back.

## Headers stay lean

- A page header holds a title, its status as `meta`, at most one primary action (`variant="primary"`), at most one secondary decision, and a `MoreMenu` (`apps/web/recruiting/src/shared.tsx`) for everything else.
- A view switch, search, sort and filters belong to a toolbar row under the header, never to the header.
- Inside a `ModalPage`, the header holds navigation (close, previous, next) and the `MoreMenu`. The decision (primary and Reject) sits in `ModalPageFooter`, where a thumb is.

## Recruiting surfaces

- **Spotlight** (`Spotlight` in `candidate.tsx`): one application, one surface, opened as a page from a link or over the board as a full-screen `ModalPage` (its content centred, `max-w-7xl`), so an offer can open over it. Its order:
  - an identity strip: `Avatar 2xl`, then the job on a line of its own, "Via Kithena Jobs · Applied 24 Oct" under it, then contact links (the header already names the person);
  - the stage rail: a `Stepper` with `free`, `size="sm"`, inside a padded `Card`; pressing a stage moves the candidate there through the move dialog;
  - a work column: up-next cards, Interviews and scorecards, Questionnaire, Evidence, Pre-hire, References, Messages (a `ChatLog` thread that scrolls in its own box), Journey;
  - the overlay's body is padded (`px-4 py-5`, `@2xl:px-8 @2xl:py-7`): `ModalPageBody` leaves page padding to its caller.
  - a sticky side column, `lg:` and `22rem` wide: Notes, Details, Read from the CV.

  Each section is a `Card` with a `CardHeader` and at most one action. Cards are never nested. J and K walk the board behind the overlay.

  A stage's work belongs to it. Before the offer stage, the spotlight books interviews and shows the time requests still open; from the offer stage on, those actions are gone and the interviews read as history. Leaving a stage closes its open time requests; going back before the offer stage withdraws the open offer; arriving at the offer stage drafts a new one from the job (`stage-work.ts` in the service). Coming back to a stage is a new visit with new work.

- **Journey** (`journey.tsx`): Reach's `Timeline`, one item per visit to a stage, newest first, the current one pulsing with "Now". Inside each visit, what happened while the candidate was there: emails, time requests and their answers, interviews (upcoming ones marked), scorecards, offers. Offered times show under their day as badges, the chosen one in success.
- **Offer** (`offers.tsx`): one centred column, no tabs and no steps: the checks and the total first, then Pay, Dates, Contract, Time and place, Probation and notice, Clauses and Benefits, each filled from the job and the country pack, and the rules that applied last. It opens as a `ModalPage size="column"` over the page it came from (`?offer=` on the offers list, the board or a candidate), and as a page of its own from a link. Money is a `CurrencyField` (the currency inside); every other number is a `NumberField` with its unit inside, a length in the unit the law gives it. There is no Save button: a press saves at once, typing saves once it pauses, and "Saved" sits beside the title. Benefits use the job's `BenefitPicker`, with a `TagsInput` for benefits written in for this offer alone.
- **Board** (`pipeline.tsx`): the `Kanban` is as tall as its longest column and the window scrolls it; no column scrolls on its own. A sideways swipe anywhere on the board scrolls the board, the scrollbar sits under the columns rather than on their edge, and columns snap only under a finger. The whole card drags (`dragActivator: { mode: 'card' }`), and a press opens the spotlight (`onCardOpen`). A card reads:
  - name and days in stage;
  - one badge row: ideal, match, knockout, duplicate;
  - an optional footer line: the next interview, or the scorecards owed.
- **Overview** (`home.tsx`, `Home`): four figures (open jobs with openings filled, active candidates with this week's new, interviews today with the next one, scorecards owed with how many are late), then Tasks and Jobs side by side, each a top-five widget. Tasks filter by kind (approvals, scorecards, interviews) and sort by due date; Jobs filter by state and department and sort by newest, candidates or new this week. The jobs insight is the filtered candidates by phase (screening, interviewing, at offer).
- **Jobs list** (`home.tsx`): a `SegmentedControl` of states (Open, Drafts, Closed, Archived, All) with counts, a search, and a `DataTable` with these columns:
  - the job, with its team and place;
  - its pipeline as accent bars, plus its active and new counts;
  - where it is live, as success badges;
  - its hiring manager as an avatar;
  - its state.

  A row opens the board. Its `RowMenu` carries the lifecycle from `job-actions.tsx`: edit, dashboard, archive, bring back, and delete for a job nobody applied to.

## Inbox

- **One feed** (`components/inbox/screen.tsx`, `lib/inbox/model.ts` `feedOf`), never lanes in tabs. Sections, in order, each a lean heading with its count:
  - **New**: arrived and not opened, newest first. A task is new until opened, for a week; an update until read. Its heading carries **Mark all seen**, its count is the one accent badge, and a task in it says **Needs you** on its row.
  - **Needs you**: tasks, overdue first, somebody else's last.
  - **Waiting on others**: the person's requests.
  - **For your information**: read updates, newest first.
- **Three of one kind stack** under one row (`StackRow`): the first item, "and N more like it", and its count; pressing it opens the rest beneath it.
- **Four views**, a segmented control (one view at a time, so never chips): **All** (`/inbox/all`: the other three together, newest first, by month), **Action required** (the Inbox itself, `/inbox`: your tasks, then an Awaiting response section for what you asked of others until it is answered; counted as the sidebar counts it), **Notifications** (`/inbox/updates`: what is only for you to know, New then Earlier, counted while unread) and **Completed** (`/inbox/done`: everything done or decided). One filter menu holds the module and Snoozed, with its count. Under a finger, Select is gone: rows swipe instead.
- **One place in the sidebar**: Inbox, with its count and no sections under it; what it shows is chosen on the page.
- **Every view is an address**: `/inbox` (Action required), `/inbox/all`, `/inbox/updates`, `/inbox/done`, `/inbox/snoozed`, each with `?item=`.
- **An item stays where it was while you are there**: opening one marks it seen without moving it; the next visit, or Mark all seen, sorts again.
- **The item opens beside the list** (`ListDetail`, list 30rem), riding beside it as the page scrolls, and is done there: each module's kind has its own body, and every link in it (Open Review, Do it, See the document) opens beneath it in the pane rather than leaving. A task with no body of its own (a review to write, feedback to give, peers to pick, an envelope to sign) draws its module's own screen in the pane (`task-screen.tsx`, `opensScreen`): filled in there, and once it is written the Inbox moves to the next. A page whose state lives in its address (People, Time Off) is the page itself in a same-origin frame without the app's chrome (`framed.tsx`, `frame-pane.tsx`), as tall as it is up to most of the window, and a write inside it reads the Inbox again. Open in … is in the item's menu only, never a button beside the title. A profile checklist, and a hire to set up (with its invitation sent from the pane), ask in place for exactly what is still needed, each section's required fields left empty, and nothing else; one Save.
- **Push** (Settings › Notifications): one card, "Push notifications on this device", above the rows; the rows' Phone switches route to every device a person turned push on for.

## Time Off

- **Six places under two headings.** Time off: Overview (everyone), Requests (your own, everyone), Approvals (managers and HR), Calendar (everyone). Hours and reports: Attendance (everyone), Insights (managers and HR). An employee sees four.
- **At most three tabs, in fixed places.** Approvals: Pending, Upcoming, History. Calendar: Month, Timeline, Year. Attendance: Live (managers, HR), Timesheet, Exceptions (HR). A section with one tab draws no tab row. `routes.test.tsx` holds the limit.
- **One header per section.** Every tab of a section shows the section's title and its one line from `routes.json` (`Header` in `frame.tsx`), so switching tabs never moves the tabs. What a view adds ("Week of 28 Sept · 40h scheduled", an export) sits in a row under the tabs, never in the header. The breadcrumb ends in the section's switcher; the tabs are the row under the header and nowhere else.
- **The same two controls on every page.** Request time off is the button, on every page of every section. Everything else is one **Actions** menu, the same wherever it is opened, each action under the heading of what it is about: Time off (Plan parental leave, Delegate approvals, Adjust a balance, Parental leave cases) and Attendance (Overtime and corrections, Kiosk code, Close the pay period). Nobody has to remember which page hides which action; a screen draws no header button of its own. `routes.test.tsx` holds this too.
- **Your requests is one list**, `/time-off/requests`, a place of its own in the sidebar, with Upcoming, Past and Cancelled as a switch over it (`?show=`).
- **Overview fills the page.** The balances lead, sharing the row between them at a desk and swiped one size under a finger. Under them four widgets, two to a row across the page's whole width, each about one thing with one way on: the clock, Your requests, Team today and Holidays. A list shows its first five and says how many there are. Insights is the same width.
- **The clock answers the press.** Clock in, a break and clock out show at once, on the Overview and in the top bar, counting from the instant of the press; Time Off's answer replaces it when it lands, and a refusal takes it back and says why.
- **What Kithena suggests is never content of a page.** It is offered in the assistant's own container at the window's foot (`Suggestions` in `suggestions.tsx`, Reach's `AssistantOffer`), where the Inbox offers its invitations and Documents says what it is reading. One suggestion at a time: what waits, one line on why, and the one press that does it; putting it away brings the next, and what was put away stays away while the browser is open. Overview: a request close to its start that nobody has decided, a balance below nothing, bridge days the balance still covers, and from October the days still unbooked. Attendance › Live: what waits for a decision, who has not clocked in once the day has begun, then today in a sentence. Insights: the month's points, each with the press that acts on it. An open approval: Kithena's closing line and the swap worth suggesting. The calendar's timeline: a clash, whose button opens the ways to solve it as a dialog. A parental leave plan or case: why the plan has its shape. A line a model wrote carries the AI tag before its words. Every figure is Time Off's own; a suggestion never writes, it opens the screen that asks and confirms. Screens a person opens to use the assistant (Describe it instead, Write a policy in plain words, a holiday list to draft from) are the tool itself and stay pages.
- **Insights is one page**, read top to bottom: the figures, the trends month by month, then every team once in one table (days taken, overtime, days left) beside who would lose days. The people behind a point open under the figures.
- **One way through time** (`PeriodNav` in `period.tsx`): "Today ‹ › October 2026" at the start of the page's one toolbar row, on the calendar, Timesheet, Exceptions and Pay period alike. What filters the view (whose time off, which holidays, week or month) and what leaves it (a feed, an export) share that row, at its end.
- **A count is a filter.** Today's In, On a break, Not in yet and Away are one switch with their counts that narrows the list (`?show=`), not four tiles beside it.
- **A quiet month says so in a card**, with the month before one press away (Exceptions).
- **The decision where the eye lands.** On a request waiting for you, Approve, Suggest other dates and Decline sit under the person at a desk and at the foot of a phone; then the balance, then What to know (the domain's own numbers, in a plain card) before the team it summarises.
- **The timeline never ends** (`calendar/board.tsx`, Reach's `DayBoard` from `@reach/ui/day-board`): people by days, scrolled sideways through the months and down through the people, with only what is on screen drawn, so the whole company costs what a team does. Today, the arrows and a scope are a scroll or a switch, never a page: the board keeps each month it has read for the team, the company and the caller, reads the month before and the month after ahead of the scroll, and reads the other two scopes once the browser is idle. A further month comes without its people (`TimeOffCalendarDays`). Hovering a bar says its type and its days at once. A free day after today on the caller's own row can be pressed, or a run of days dragged across, to open the request panel on those dates; today and the past take no press.
- **Whose time off answers at once.** The Team, Company, Me control shows the choice the moment it is pressed, on every view; on the timeline the address is told and no page is asked for.
- **A month's chip says what it is on hover, at once**, and so does a day of the year: the year's days share one tooltip.
- **What a view does not need at first is fetched when it is asked for**: the timeline's board with the Timeline tab, a day's panel when a day is opened, the ways to solve a clash on the press. The month loads without them.
- **Every page is the page's width**: Approvals' lists, Overtime and corrections, Parental leave cases and settings line up with the dashboards, the calendar and the timeline.
- **What sits over or under a list starts and ends where its rows do** (Pending): a group's heading, its button and the note under the lists share the rows' inset, groups stand further apart than a heading from its list, and a row without a checkbox keeps the checkbox's place so faces and names run in one column.
- **A person leads a row about a person**: Upcoming and History open with the face, as Pending does.
- **Describe it instead** is at the request panel's foot at a desk, beside Cancel and Send; under a finger the first step offers it.
- **The request panel** puts the types beside the dates at a desk; under a finger it is a step at a time.
- **Settings are one column**: the form in a padded card (`FormSections`), anything beside it stacked under it, one field per row.

## Performance

- **A cycle says what it waits for.** One line under its name, on the list and on its page ("Next: manager reviews due 12 Dec", "Every deadline has passed: ready to close"), from one rule in the domain (`nextStep`). The header has the one action that moves it on; the rest is under More. Copy and Repeat are in the list's row menu.
- **Overview is widgets, two to a row.** The figures, what is due, Your team (who has a review to write, who has not heard from you lately) and goals; a list shows its first five.
- **What Kithena suggests, and Kithena at work, are at the window's foot** (`Suggestions` and `Working` in `suggestions.tsx`): one offer at a time on every list and dashboard, and the waves with one line on what is being read while a review is drafted, a summary written, a chart chosen, a form checked or scores compared. Never both at once, never a card in the page. Work started inside a dialog shows on the dialog's button, because the foot sits under it.
- **Feedback opens on people.** Who it is likely for, each with why, before a letter is typed; typing narrows them, then searches everybody.
- **One list of cycles, a rule's among them.** A cycle a rule made carries the rule's name as an accent badge under its own, only while the list also holds cycles somebody started; narrowed to a rule's cycles alone, nothing is marked. The list follows One toolbar: its states are views above it, each with its count; how a cycle began and the rule that made it are filters (`?filter=`); Group by state or rule is in the View menu (`?group=`). The rules themselves are a place in the sidebar; the list's header has New cycle and nothing else.
- **Repeating is a step of a cycle's setup** (Repeat, before Launch): a switch, how often, how far ahead it is made, what happens to somebody new who matches, when it stops, and the rule's name. It is a wish on the draft; the rule is made when the cycle is scheduled or launched, its first cycle one step after this one. A cycle a rule made, or one whose rule exists, shows the rule there with the way to it.
- **A calibration session is picked, never typed**: the department from the cycle's own people, the calibrators from the managers, who alone may calibrate (the domain's `managerIds`; Performance refuses anybody else).
- **A rule reads as a sentence** on its page: when it runs, who it is for, what happens to people who start matching later, when it stops. The people it covers, the ones waiting for a yes and the ones attached by name are lists under it.
- **One export dialog**: the format as cards (spreadsheet, CSV, PDF, zip, Documents), then which reviews and whose view only when the format needs them.
- **Analytics reads top to bottom**: tiles against the cycle before, charts two to a row, raters with how far each is from the company, then the charts you kept and Ask for a chart.
- **Motion says what changed.** Rows and cards arrive in order once (`arrive` on `DataTable`, `useArrival`); a count that changes while the page is open travels to its new value (`AnimatedNumber`) and is never counted up from nothing on first draw; a section a choice opens is a `Reveal`. No screen has keyframes of its own.

## People › Review

- **All sums up, the chip lists.** Under All, missing details are one card (`MissingSummary`): how many HR fills in, how many wait on employees, how complete the records are, and Open missing details. The list lives under its own chip, never stacked under the decisions.
- **One figure, not four**: a `Progress` with "79% complete", and a warning `Badge` for what blocks payroll. No stat grid, no sparkline.
- **Two lanes, by who fills the gap in** (`SegmentedControl` with counts): For you to fill in (the default) and Waiting on employees (the default only when HR has nothing). Each lane has its one bulk action at the line's end: Fill in for all (the grid) or Remind N waiting.
- **A column to read, not a table to cross** (`VirtualList`, `max-w-3xl`): a row is the face, the name, "Missing: a, b, c +N", team · manager, and its one action beside it. Nothing scrolls sideways.
- **Find, narrow, group** (`Toolbar`): search by name, a team and a missing-field `Select` built from what the lane holds, and Group by team, manager or missing field in the View menu at the row's end. By missing field a person is under each field they lack, the largest group first. Every part is in the address (`lane`, `q`, `team`, `field`, `group`).

## Colour and motion

- Restrained: neutrals from the canvas and surfaces. The accent is reserved for the primary action, the current stage and progress.
- Stage dots follow `CATEGORY_TONE`. Success marks only an ideal match or a live target.
- Motion is Reach's own: the `ModalPage` slide-in, the `Kanban` lift and settle, and popovers on `popover-motion`. No screen adds keyframes.
- Every overlay (dialog, alert, sheet, modal page, palette) blurs what is behind it by one Reach token, `--reach-overlay-blur`, so the modal is the only thing to read.
- A card's description sits under its title, never beside it (Reach's `CardHeader`); an action stays on the title's line.
- Choices that a contract carries are picked, never typed: the region from the country pack's list, the collective agreement and group from the company's list in Settings, Pay bands.

## Payroll

- **A month is a table, one row an employee.** It follows One toolbar: what the run holds (everybody, needs attention, changed, joiners, leavers) is views above it, each with its count; who and how they are paid are filters; the order, the grouping and the columns are in View. All of it is in the address, the hidden columns too, so a view of the run is a link.
- **Totals are above the table, subtotals in each group's heading.** Four figures per currency (total, gross, deductions, employees) follow the filters; a second currency is listed under them and never added in. The table has a column for each kind of pay somebody in the run has, and no others.
- **The header has the one act that moves the month on** (Send for approval, Approve, Mark as paid) beside Export; sending back, reopening and the pay date are under More. Sending back and reopening ask why; paying asks when.
- **What stops a run is said once, above the figures,** with the way to the people it is about. A check on a person is a badge in their row: danger stops the run, warning wants a look, the rest say what happened.
- **Export asks three things at most:** the format, for a CSV which table and separator, and, when the list is narrowed, whether the file holds what is shown or everybody. A file made before approval says so in its name and in the dialog.
- **Money is typed in the reader's own form** (`1.234,50` or `1,234.50`) and read exactly; a figure is never a float on its way.
- **Only payroll staff have Payroll in the sidebar.** For everybody else the module is not there.

## Compensation

- **A review cycle is a worksheet, one row a person.** Beside what they are paid now sit the three things a decision is read against: where that pay falls in their band, their score from Performance, and the increase the cycle's guideline gives the two together. It follows One toolbar: what is left to do (to propose, waiting for me, submitted, approved, flagged) is views above it, each with its count.
- **The budget is above the worksheet and moves as proposals are drafted.** One line a currency: spent, the budget, what is left, and over in danger when it is.
- **A proposal is made in a dialog, amount and percentage in step.** Typing either writes the other. It is saved as a draft or submitted; "Draft everybody at their guideline" fills the rows nobody has touched.
- **A proposal's history ends with who it waits for.** Each step up the chain is a line; the step not yet taken is the last, named.
- **A person's page is their pay over time.** The amount in force, where it sits in the band drawn as a bar, then every dated change with its reason and who made it. A correction replaces a line and the replaced one stays, marked.
- **A band is drawn with the people in it,** as shares below, low, middle, high and above; a grade with people and no band is said above the table.
- **Who sees Compensation is its own settings' to say.** The people who run it see everything; a manager their team and an employee their own pay only where the company switched that on.
