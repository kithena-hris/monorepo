# Kithena

Headless, module-per-service HRIS. Every module must be sellable on its own.
That single constraint explains most of the structure here, so check any
proposal against it before writing code.

## Decisions already made

Do not relitigate these. If you think one is wrong, say so and stop rather
than quietly working around it.

- **TypeScript 7** (`tsc`) for fast local checks and the editor. **TypeScript
  6** (`tsc6`, via the `typescript6` npm alias) is the merge gate, because 7.0
  ships no programmatic API and typescript-eslint cannot run on it until 7.1.
  Collapse to one compiler when 7.1 lands.
- **GraphQL federation** with Pothos subgraphs and the Cosmo Router. No Apollo
  Router (Elastic license blocks self-hosted enterprise deployments).
- **No tRPC** anywhere in `services/*` or `packages/*`. It is permitted in
  `apps/admin` only. Connect-RPC is the escape hatch if typed synchronous RPC
  ever becomes necessary.
- **Zod 4** is the single schema source. One definition generates the TS type,
  the JSON Schema for the Redpanda registry, the OpenAPI spec, the GraphQL
  input validation, and the form resolver. Never hand-write a derived artifact.
- **Redpanda** with a transactional outbox and Debezium CDC. No dual writes.
- **Postgres 18**, schema-per-module, RLS for tenant isolation, Drizzle for
  queries, Atlas for migrations. 18 because Neon, where identity lives, already
  runs it, and one major version everywhere (Neon, the VM, local, tests, the
  Atlas dev database) means a query or migration proven in one place behaves
  the same in the others.
- **OpenFGA** for authorization. Org charts are graphs, not role tables.
  Documents and Recruiting are the exceptions: Recruiting decides access over
  each job's hiring team (`docs/tech-stack.md`, "Recruiting"). Documents:
  per-document grants, decided by its domain over
  its own rows (`docs/tech-stack.md`, "Documents"), and one of the three places
  a model may read content; the others are a job application in Recruiting
  (`docs/tech-stack.md`, "Recruiting") and reviews, feedback and a person's
  granted tools in Performance (`docs/tech-stack.md`, "Performance").
- **Temporal** for long-running human-in-the-loop workflows. BullMQ for
  fire-and-forget jobs.
- **Two names, and they are not interchangeable.** The product is **Kithena**
  (`@kithena/*`, `apps/web`, `apps/admin`, `services/*`). The design system is
  **Reach** (`@reach/*`, `packages/ui`, `apps/storybook`, `apps/docs`). Reach
  must never learn that Kithena exists; the dependency-cruiser rules already
  forbid the import, `pnpm docs:brand-leak` forbids the name reaching the
  documentation, and the naming should not blur what they enforce. Both marks
  live in `packages/ui/src/brand`, because a mark is presentation and nothing
  else.

  **Reach is used internally**, and its three sites are private:
  `design.kithena.com`, `storybook.kithena.com` and
  `storybook-mobile.kithena.com` sit behind Vercel Authentication on every
  URL, production domains included (`ssoProtection: all`, since the move to
  Pro on 18 Oct 2026), so only members of the Vercel team can open them.
  Before that they were world-readable for months, so treat anything already
  published there as seen.

  `pnpm docs:brand-leak` stays a merge gate and `.storybook/main.ts` still
  excludes the mark's stories: the sites are private by a project setting
  anyone with access can switch off, and Reach being sellable on its own does
  not depend on who can read the docs today. Selling Reach separately stays a live option,
  which is also why the naming rule holds — the dependency boundary is expensive
  to reverse and stays regardless, and the naming rule costs nothing while it is
  cheap. The day the docs start saying "Kithena", separation stops being a
  decision and becomes a project. Revisit deliberately, not by letting a
  reference slip in.

- **One design system, `packages/ui`.** Tailwind v4 (CSS-first, tokens as
  `@theme` variables), Radix primitives for behaviour, CVA for variants. It
  ships TypeScript source rather than build output — Next compiles it via
  `transpilePackages`, Vite compiles it directly. Storybook 9 hosts the docs
  and runs axe over every story as a merge gate.
- **Density is a property of the pointer, not of the screen.** Control heights
  come from `--reach-control-*`, which `@media (pointer: coarse)` re-points to
  the 44px tap floor and `[data-platform='tv']` re-points again for a 10-foot
  UI. A component never asks how wide the window is. Platform is declared by
  the app on `<html>`; it is not sniffed, because no media feature separates a
  1920px television from a 1920px monitor.
- **Two UI dependencies beyond Radix, both for behaviour nobody should
  hand-roll.** `@dnd-kit` for drag and drop: the native HTML API does not fire
  on touch at all, its drag image is unstyleable, and it has no keyboard story
  — dnd-kit supplies a keyboard sensor and the live-region announcements a drag
  needs to be audible. `@tiptap` (ProseMirror) for rich text: a
  `contenteditable` emits whatever markup the browser felt like, and content
  that is stored, versioned, exported and shown to a labour inspector has to be
  identical on every browser. Both are presentation-layer only and stay inside
  `packages/ui`.
- **Drag and drop keeps a preview of itself mid-gesture.** A destination
  container that has not been told a card is coming cannot open a gap for it,
  so the Kanban board moves the item in a throwaway copy as it crosses a
  boundary and discards that copy on drop. The props stay the truth either side
  of the drag.
- **Transactional email is Resend, behind a port, in `platform/messaging`.**
  A platform service rather than a module — nobody buys it, every tenant has it,
  and `ModuleKey` correctly does not list it. Identity calls it over internal
  HTTP rather than importing it: one process holds the signing key and the one
  plaintext copy of an enrolment token, the other holds a third party's API key.

  **`messaging.delivery` records outcomes and never a body.** No subject, no
  link, and an integration test asserts the column list. The enrolment link is
  the one secret passing through, and `platform.enrolment_token` keeps only its
  hash precisely so a backup or a support query yields nothing usable.

  **The email is Reach, resolved.** `packages/ui` may not be imported by a
  service and should not be — but an email is presentation with nowhere else to
  live, so the tokens are copied into `palette.ts` as sRGB (no mail client
  resolves `oklch()`) and `pnpm email:theme-drift` fails when one moves. Same
  trade as `reach-tokens.json` and `kithena-mark-data-uri.ts`, both of which
  copy a value and pay for it with a drift check.

  `docs/messaging.md` has the reasoning and the Resend settings that matter.

- **Charts are hand-drawn SVG in `packages/ui`, not a charting library.** The
  four shapes a dashboard needs are a few hundred lines; a library brings its
  own colour system, tooltip and focus behaviour, and the design system would
  then have two sources of truth for a colour and none for a focus ring. A
  module needing a genuinely analytical chart takes that as a module
  dependency.

- **The assistant is a platform service, `platform/assistant`.** Like
  messaging, nobody buys it and `ModuleKey` does not list it. It reaches a
  module only through that module's capability routes, whose shapes live in
  `packages/contracts` (`assistant/`), each pair with its own token; no module
  imports it or calls it. **The model only plans**: it sees capability and
  field names, never a value, and writes no text after anything is looked up.
  The assistant's domain computes every number and writes every answer, and
  the module decides who may see what. In a chat app a private leave type is
  never written beside a name unless the company has switched that on in Time
  Off.

- **Reach on a phone is `packages/ui-native`, on NativeWind 5.** Same names,
  same props where the platform allows, and the same `tokens.css`, read
  directly rather than copied; motion comes from `@reach/ui/motion`, the
  filter model from `@reach/ui/filter-model`, the order a document's boxes
  are filled in from `@reach/ui/placement`, and words and formats in the
  reader's language from `@reach/ui/i18n` and `@reach/ui/intl`, the only pure
  modules both libraries import. Behaviour nobody should hand-roll comes from a
  library (`@rn-primitives`, Reanimated, Gesture Handler, FlashList), never a
  second design system: Tamagui would be a second token source, gluestack and
  Paper someone else's look. The native app runs Expo SDK 57's React 19.2.3;
  its Storybook (`apps/storybook-mobile`, react-native-web, iOS stories on an
  iPhone 18 Pro Max and Android's on a Pixel 11 Pro, both drawn in CSS) runs
  the repo's React 19.3. NativeWind is a release candidate, pinned
  exactly, and its four workarounds are re-tested on every bump.

- **Kithena on a phone is `apps/tenant-mobile`** (Expo, Reach Mobile), the
  tenant app only. It signs in on the company's own `/login`, opened in the
  system's authentication sheet; the session comes back as a sealed one-time
  code only the app's PKCE verifier opens (`apps/web/src/lib/app-sign-in.ts`),
  and is then a bearer to `/api/mobile/*` on the company's host. No native
  passkey prompt, so no app association and no second set of origins.

Full reasoning lives in `docs/tech-stack.md`.

## Rules that are enforced, not suggested

**No cross-module imports.** A module reaches another module through events
and `packages/contracts`, never by importing it. `.dependency-cruiser.cjs`
fails the build. If a feature seems to need a direct import, the boundary is
wrong; raise it rather than adding an exception.

**Every module boots alone.** `just standalone <module>` starts a module with
no siblings present and runs its acceptance suite. A module declaring
`requiresPeopleSource: 'either'` must pass with the People module absent.

**Every contract field carries a classification policy.** `just codegen`
walks the Zod registry and exits non-zero on an unclassified field. The same
walk emits the Pino redaction paths, the AI gateway deny list, and the DSAR
export manifest. Files under `packages/telemetry/src/generated/` are outputs,
never edited by hand.

**Effective dating on everything.** `occurredAt` is when we recorded it,
`effectiveFrom` is when it takes effect in the domain. A promotion entered on
the 15th and effective on the 1st needs both, or payroll cannot compute a
retroactive delta. Corrections are typed events carrying `supersedes`, never
silent updates.

**Screens are built from Reach, not from markup that looks like Reach.**
Anything with behaviour, state or a visual treatment comes from `@reach/ui`: a
button, an input, a select, a switch, a card, an alert, a badge, a spinner, a
table, an avatar, a page header. Do not hand-roll one, and do not reach for a
raw `<button>`, a bare `<img>` used as an avatar or mark, or a `<label>` with
spans stacked to imitate a field.

Two things this rule is _not_. It is not a ban on HTML: `div`, `span`, `p`,
`ul`, `li`, `section`, `main`, `form`, `h1`–`h6`, `a` and a full-bleed
background `<img>` are structure and text, and Reach has no opinion about them.
And it is not a licence to add a component — check whether one exists under a
name you did not guess (`AvatarUploader` is the profile picker, `Field` carries
label, description and error) before concluding it does not.

When Reach genuinely lacks what a screen needs, **add it to Reach first**, as a
variant on the closest existing component rather than a new one beside it. A
company logo needed a square, uncropped avatar; that became `shape` and `fit` on
`Avatar`, not `CompanyMark`. The test is whether the design system can describe
the need without knowing who is asking — `shape="rounded"` can, `variant="company"`
cannot, and the latter is how a presentational package starts learning what a
tenant is.

Utility classes for layout and spacing are expected. Utility classes
reimplementing a component's appearance — a border, a radius, a padding and a
hover state assembled into something button-shaped — are the thing this forbids.

**A page fills its column.** What a screen puts on the page reaches the edge
its header and tables reach; Reach gives the width (`PageLayout`'s column), and
a `WidgetGrid`, a list, a card and a settings page all take it. Do not put a
`max-w-*` on a region of a page or narrow a `WidgetGrid`. Three things are
narrower: a column someone reads or writes top to bottom, centred with
`mx-auto`; a control, whose measure Reach sets (`Field`) and lifts under a
finger; and what opens over the page. `apps/web/src/lib/page-width.test.ts`
fails the unit tests on anything else, in every app and remote under
`apps/web`. `apps/web/DESIGN.md`, "One width", has the reasoning.

**A list's toolbar is the same on every screen.** Search, then the filters in
force as chips with a dashed "Add filter" after them, then one View menu at
the row's end: Reach's `Toolbar`, `ChipRow` and `ViewMenu`. A filter changes
which rows there are, so it stays in the row and more are built in the
conditions dialog (`FilterBuilder`); the order, the grouping and the columns
change only how the rows are laid out, so they are `ViewMenuSection`s. Neither
is a `Select` standing in the toolbar, and a list by state is a row of view
chips above it. Before giving a list a control, open People's directory and
build the same; if the pattern cannot hold what the screen needs, change the
pattern in Reach and every list moves together.
`apps/web/src/lib/list-controls.test.ts` fails the unit tests on an order or
a grouping outside `ViewMenu` and on conditions with no chips, and names the
screens not yet in this shape; never add a screen to that list.
`apps/web/DESIGN.md`, "One toolbar", has the reasoning.

**Everything that pops over the page moves the same way.** A menu, a
popover, a select's list, a hover flyout, a combobox: each uses Reach's
`popover-motion` utility (the sidebar flyout's motion, out of the side it opens
from, `--animate-flyout-in` / `--animate-flyout-out`) and, when it opens on
hover, `HOVER_OPEN_MS` and `HOVER_CLOSE_MS` from `packages/ui/src/lib/motion.ts`
(50 ms to open, 80 ms to close). Do not give a new surface its own keyframes,
durations or delays; if one needs something else, change the shared values
and every surface moves together.

**The design system stays presentational.** `packages/ui` may not import a
contract, a domain type or a data client, and `services/*` may not import
`packages/ui`. Both directions are dependency-cruiser rules. A module composes
screens out of the system; it never teaches the system what a Person is.

**Money is never a float.** `numeric(19,4)` in Postgres, minor units in
transport, `decimal.js` in application code. Calendar dates (hire, leave,
birthday) are `date`, not timestamps.

**No `new Date()` in domain code.** Inject `Clock` from `@kithena/domain-kit`.
Effective-dated logic is untestable otherwise.

## Layer boundaries

```
src/domain/          Pure. No drivers, no frameworks, no I/O.
                     Invariants and Result-returning operations live here.
src/application/     Use cases. Orchestrates domain + repositories + outbox.
src/infrastructure/  Drizzle repositories, Kafka consumers, external adapters.
src/graphql/         Subgraph. Thin. Maps domain failures to GraphQL errors.
```

Authorization is enforced in the domain and application layers, never only in
a resolver. GraphQL is one transport of four (REST, SCIM, webhooks, workers)
and a rule that lives in a resolver is a rule that leaks.

Zod validates shape at boundaries. Aggregate invariants live in domain
objects, and where a race is possible they are also enforced by a Postgres
constraint. A `superRefine` that queries the database is a design error.

## Commands

```bash
just dev                  # compose up, migrate, seed, run everything
just check                # fast typecheck (TS 7)
just check-strict         # authoritative typecheck (TS 6) — what CI gates on
just lint                 # oxlint + eslint + dependency boundaries
just test                 # unit
just test-all             # unit + integration + contract
just codegen              # regenerate derived artifacts from Zod contracts
just standalone timeoff   # boot one module with no siblings
just supergraph           # compose the federated schema locally
just admin-dev            # messaging, identity, the assistant, the auth origin and the back-office
just invite <tenant> <email>  # invite one person and send them their link
just storybook            # design system docs on :6006
just test-stories         # render every story in Chromium, run axe over it
just graph                # build or refresh the code knowledge graph (free, no model)
```

## Work in flight

**The People module is specified and not yet built.** Do not design it again;
pick the next unticked ticket and follow its spec references.

| What                                                             | Work from this              | Read-only copy                                                       |
| ---------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------- |
| Tickets, in order, with checkboxes                               | `docs/people-build-plan.md` | https://claude.ai/code/artifact/647ccf50-72b0-43ab-bd0a-7cbdd3ce9fd0 |
| Requirements                                                     | `docs/people-prd.md`        | https://claude.ai/code/artifact/aec9b244-64f7-4f53-ab16-7ae6e572da6a |
| Screens, 13, annotated with the Reach component each region uses | —                           | https://claude.ai/code/artifact/4d719b45-46cb-45da-9a0a-6b845f03332f |

Tickets are `PEO-001` to `PEO-078`. Everything before `PEO-060` is Phase 1 and
is needed for the module to boot alone.

**`docs/people-build-plan.md` in this repository is the only record of
progress.** Tick the box there when a ticket lands; git history is then what
says who did what and when. The published links are read-only copies for
sharing and reading on a phone — their checkboxes are stale by design, so never
read progress from them and never treat one as the thing to update.

**The Time Off module is specified and being built on the `time-off` branch.**
Requirements are in `docs/timeoff-prd.md` and the tickets, `TOF-001` to
`TOF-114`, in `docs/timeoff-build-plan.md`, which is the record of its progress
in the same way. Each lane is a pull request into `time-off`; `time-off` goes to
`main` once, when every lane has landed. The screens are `T1`–`T36` (web) and
`MT1`–`MT21` (mobile) in the same Claude Design project as People.

**The Assistant is specified and being built on the `assistant` branch.** A
platform service, `platform/assistant`, that answers questions in words across
the modules a company has: each module publishes typed capabilities in
`packages/contracts`, a model only plans which to call, and every call runs as
the asker in the module's own authorization. Requirements are in
`docs/assistant-prd.md` and the tickets, `AST-001` to `AST-036`, in
`docs/assistant-build-plan.md`, which is the record of its progress in the same
way. Each lane is a pull request into `assistant`; `assistant` goes to `main`
once, when Phase 1's lanes have landed.

**The Documents module is specified and being built on the `documents`
branch.** Requirements are in `docs/documents-prd.md` and the tickets,
`DOC-001` to `DOC-064`, in `docs/documents-build-plan.md`, which is the record
of its progress. Its screens are the **Kithena Documents** pages (web and
mobile) in the same Claude Design project. `documents` goes to `main` as one
pull request.

**The Recruiting and Onboarding modules are being built on the `recruiting`
branch**, both on that one branch, a commit per concern, one pull request and
one merge into `main`. Requirements are in `docs/recruiting-prd.md` (Part II is
Onboarding, a separate module, `onboarding` in `ModuleKey`). The tickets,
`REC-001` to `REC-150` and `ONB-001` to `ONB-015`, are in
`docs/recruiting-build-plan.md`, which is the record of progress. The screens
are the Kithena Recruiting, Jobs and Onboarding pages (web and mobile) in the
same Claude Design project. The public job site is a new app, `apps/jobs`. The
decisions in PRD §36 were taken on the owner's behalf and are open for review.
Read-only copies: the requirements at
https://claude.ai/artifact/CcpXLphRFuacM5NCed2BD6 and the tickets at
https://claude.ai/artifact/RPvxsmE6skmpEaiAn7nhKa.

**The Payroll module is built on the `payroll` branch** (`services/payroll`,
port 4008; `apps/web/payroll`; `payroll` in `ModuleKey`), one pull request
into `main`. Preliminary payroll: each month's gross pay for every employee,
computed from dated salaries, recurring items, one-off adjustments and Time
Off's month close, checked, approved by a second person if the company wants
one, and exported as CSV or XLSX for a payroll provider and a bank. No tax
and no net pay; a provider such as DATEV computes those, and a connection to
one is later work (PRD §9). Requirements are in `docs/payroll-prd.md`; the
tickets, `PAY-001` to `PAY-061`, are in `docs/payroll-build-plan.md`, which
is the record of progress and lists what was not built and what the owner
sets before the first deploy. The decisions in PRD §11 were taken on the
owner's behalf and are open for review. Desktop only: the phone has no
Payroll screens. The assistant answers payroll staff where a month stands
and who needs a look, never an amount, and no model reads anybody's pay
(PRD §11.30, §11.31).

**The Compensation module is built on the `compensation` branch**
(`services/compensation`, port 4009; `apps/web/compensation`; `compensation`
in `ModuleKey`), one pull request into `main`. What each employee is paid and
its history, pay components and awards, pay bands, and review cycles: who is
eligible, a budget, a guideline from the band position and the Performance
score, proposals approved up the chain and then by the people who run
compensation, and applied on a day. Requests outside a cycle go the same way.
Payroll, where a company has both, reads pay and awards from Compensation's
events. Requirements are in `docs/compensation-prd.md`; the tickets,
`CMP-001` to `CMP-063`, are in `docs/compensation-build-plan.md`, which is the
record of progress and lists what was not built. The decisions in PRD §10 were
taken on the owner's behalf and are open for review. Desktop only. The
assistant answers where a cycle stands and who has not proposed, never an
amount.

**The Performance and Development module is built** (`services/performance`,
port 4007; `apps/web/performance`; the phone's Performance screens), landed as
one pull request from the `performance` branch. Requirements are in
`docs/performance-prd.md` (`performance` in `ModuleKey`; Goals and Learning
live inside it). The tickets, `PRF-001` to `PRF-195`, are in
`docs/performance-build-plan.md`, which is the record of progress; the
unticked ones and the decisions taken for the owner to review are at its end.
Screens are the Kithena Performance v2 pages (web and mobile) in the same
Claude Design project, which win over v1 where they differ. The owner accepted
the AI decisions (PRD §22.2, §22.3): AI does everything a person can, numbers
included as suggestions a person confirms, reads connected tools only on each
person's grant, and every action is audited. Read-only copies: the
requirements at https://claude.ai/artifact/XizvxyfaS5jWHXz84vBSaj and the
tickets at https://claude.ai/artifact/AoEcvVQBkZgwdpm57etTTg.

## Adding a module

1. `services/<name>/module.manifest.ts` with `dependsOn: []`. If that array
   cannot be empty, stop and discuss the boundary.
2. Event contracts in `packages/contracts/src/events/<name>.ts`, every field
   registered with a classification policy.
3. Domain first, then application, then infrastructure, then subgraph.
4. Extend federated types rather than owning what the module does not own.
5. Add the module to the `standalone` matrix in `.github/workflows/ci.yml`.

## Working style

Write the failing test before the implementation for anything in `src/domain/`.
That layer is pure, so tests are cheap and the bugs that matter live there.

Prefer editing an existing file over creating a new one. Do not add a
dependency without saying why the existing stack cannot cover it.

Migrations are expand-contract only: add nullable, backfill, write, stop
reading, drop later. There are no down migrations against a multi-tenant
production database.

## The knowledge graph

The repository is past two thousand files, and a question that crosses
modules ("what reaches `personAccess`?", "how does a remote load into the
shell?") costs a dozen greps to answer from source. graphify turns the tree
into a graph of symbols, imports, calls and the concepts in `docs/`, with the
communities and bridges between them, and answers that kind of question from
the graph instead. It is a developer tool, not a dependency: nothing in the
product imports it and CI does not run it.

Install it once, then build the graph in each checkout or worktree:

```bash
uv tool install 'graphifyy[sql,terraform]'   # the extras parse migrations/ and the .hcl
just graph                                    # graphify-out/, gitignored
```

`just graph` reads code only and costs nothing. `/graphify` in Claude Code
adds the docs layer (PRDs, build plans, workflows) and spends model tokens;
run it when the docs matter to the question.

When `graphify-out/graph.json` exists:

- For a question about the codebase, run `graphify query "<question>"` before
  grepping. `graphify path "<A>" "<B>"` traces how two things connect and
  `graphify explain "<concept>"` describes one. Each returns a scoped subgraph,
  far smaller than the report or a raw grep.
- Read `graphify-out/GRAPH_REPORT.md` only for an architecture review, or when
  a query does not surface enough.
- After changing code, run `just graph` so the next answer is not stale.

The graph orients; the source decides. Read the file before editing it, and
treat an INFERRED edge as a lead, not a fact. The hooks in
`.claude/settings.json` nudge towards a query and do nothing when graphify
is not installed or no graph has been built.
