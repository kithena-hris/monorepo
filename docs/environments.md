# Environments

Two environments, and one rule that shapes everything else.

## Staging never holds real customer data

Not a copy, not a subset, not "just to reproduce this one bug". This is an HRIS:
the data is legal name, home address, salary, bank details, sickness and
parental leave, and some of it is [GDPR Article
9](https://gdpr-info.eu/art-9-gdpr/) special-category data.

Staging gets synthetic data from `tools/scripts/seed-staging.ts`. If production
data is ever genuinely needed to reproduce something, it is anonymised first by
a script that lives in this repository and is reviewed like any other change —
not by an ad-hoc dump on somebody's laptop.

Separate databases, separate credentials and separate Vercel projects exist to
make the wrong thing hard rather than merely forbidden.

## What they are

|             | Staging                              | Production                   |
| ----------- | ------------------------------------ | ---------------------------- |
| Deployed    | from a pull request, once `ci` green | from `main`, once `ci` green |
| Approval    | none                                 | required, on the environment |
| Tenants     | `<company>.staging.app.kithena.com`  | `<company>.app.kithena.com`  |
| Back-office | `admin.staging.kithena.com`          | `admin.kithena.com`          |
| Database    | Neon `staging` branch                | Neon `main` branch           |
| Data        | synthetic only                       | real customers               |
| Customers   | test                                 | real                         |

## Promotion

```
PR opened / pushed
   └─ ci (14 checks) ──green──▶ migrate staging ──▶ deploy ──▶ smoke test
                                                              └─ url on the PR
merge to main
   ├─ ci (14 checks) ─────────────────┐
   └─ production deploy, at once      │
        ├─ builds (images, remotes)   │
        └─ ci passed? ◀────────────────┘ waits for it
              └──▶ migrate production ──▶ deploy
                                         └─ smoke test
                                            └─ fails? roll back
```

A merge starts the production deploy at once. Its builds run beside `ci` on
main. Nothing is released until the deploy's `ci passed` job is satisfied: at
once when the merge's tree is exactly the one a green pull request run tested
(the `ci/tested-tree` record below), otherwise when `ci` succeeds on the
commit. So the build the gates rejected is never published, and a proven merge
does not wait for `ci` on main to repeat the web acceptance its pull request
narrowed; that run still finishes, and a red one is fixed forward. It
can also be started by hand, for what git cannot see (a secret, a variable, a
deploy to repeat).

### A merge is not tested twice

A pull request's `ci` runs on `refs/pull/N/merge`, the pull request merged
onto main's tip at that moment. If nothing lands on main before
`gh pr merge --squash`, the squash commit has exactly that tree, and running
the suite on it again measures nothing new. So `ci` on main checks first and
skips what is already proven:

1. **The record.** When every required check of a pull request run is green,
   its `tested-tree` job sets a commit status `ci/tested-tree` on the PR's
   head: `tree=<tree it tested> ran=<gates it ran in full>`, linking the run.
   Only a workflow in this repository writes it as `github-actions[bot]`; a
   fork's token cannot write statuses at all.
2. **The check.** On a push to main, the `changes` job
   (`.github/scripts/retested-tree.sh`) finds the merged pull request whose
   merge commit is this commit, reads the newest such status on its head,
   confirms the linked run is a successful `ci` run of `pull_request` on that
   head, and compares `git rev-parse <sha>^{tree}` with the recorded tree.
3. **The skip.** On a match, `verify` and `standalone` skip, and `changes`
   turns off each narrowed gate (`contracts`, `web acceptance`, `integration`)
   the pull request ran in full. A gate the pull request narrowed (skipped by
   `changes`) still runs on main, so main stays the backstop for a detector
   that guessed wrong. The design system is not in `ci` at all: its own
   workflow, `design-system.yml`, starts only when a file it renders changed,
   never on main, and in full every Monday and by hand. The required checks still
   report green and `ci` concludes `success`, which is what a production
   deploy started afterwards checks for. The
   `changes` job's summary says which tree, which pull request and which run.

Anything short of a proven match runs the full suite: a direct push (no pull
request), no status (a fork, a merge before `tested-tree` finished, a failed
write), a status not written by this workflow, a run that is not green, any
API error, or a different tree because something else merged first. The step
cannot fail the job, and empty outputs mean "run everything".

How much it saves depends on the pull request. `verify`, `standalone` and
whichever of `contracts`, `web acceptance` and `integration` it reached are
always saved.

A draft pull request runs only `verify` and `contracts`; `integration`,
`standalone`, `web acceptance` and the design system run when it is marked
ready for review, and on every push after that.

The decision is a plain script, so it can be dry-run with local git and a fake
`gh` (`GH=<stub> REPO=o/r SHA=<commit> .github/scripts/retested-tree.sh`): a
commit with the recorded tree prints `matched=true`; a different tree, a
missing status, a status from another author, a red run or a failing API each
print `matched=false` with the reason.

**Migrations run before the deploy, never after.** Expand-contract means the new
schema is readable by the old code, so migrating first is safe. Migrating second
leaves a window where new code reads columns that do not exist yet.

## What a deploy ships

Only what changed since each target last shipped, and only when somebody
starts it. Vercel Hobby allows 100 deployments a day across every project; a
merge used to deploy its affected targets, about a dozen each, and production
ran out on 2026-10-16 and again on 2026-10-17. Now merges deploy nothing, and
one deploy ships everything merged since the last, once:
`gh workflow run vercel-production.yml` (the Reach sites included, when they
changed), or the checkbox form below.

**Nothing deploys automatically while on Hobby:**

- `vercel-preview` runs only on a pull request labelled `preview`: adding the
  label and every push after it deploy the apps that push affected.
- `vercel-staging` runs only by hand (`gh workflow run vercel-staging.yml --ref
<branch> -f targets=all`).
- Vercel's own Git deploys are off for the one project connected to the
  repository (`apps/admin/vercel.json`, `git.deploymentEnabled: false`); the
  workflows deploy through the CLI, which that setting does not affect.

Restore the automatic triggers (`workflow_run` after `ci` on `main`) when the
projects move off Hobby.

**Deploying by hand.** Actions → "deploy to production" → Run workflow, from
`main`. Tick "Everything" or any of People (service, screens, router and
migrations), Tenant app, Back office, Identity (and the sign-in pages),
Messaging, and Reach docs and Storybook. It deploys exactly what is ticked;
"Also deploy anything else that changed" adds what differs from production.
It runs the same jobs as `gh workflow run vercel-production.yml` (`vercel-production.yml`,
called with `only`), so migrations, smoke tests, rollbacks and the
`deployed/production/*` markers behave the same.

**Targets.** Each deploy workflow knows these, one gated group of steps each:

| Target          | Ships                         | Affected by                                                                                       |
| --------------- | ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `shell`         | `apps/web` (tenant app)       | `@kithena/web` or anything it depends on                                                          |
| `auth`          | `apps/auth/shell`             | `@kithena/auth-shell` …                                                                           |
| `admin`         | `apps/admin`                  | `@kithena/admin` …                                                                                |
| `identity`      | `platform/identity`           | `@kithena/identity` …                                                                             |
| `messaging`     | `platform/messaging`          | `@kithena/messaging` …                                                                            |
| `docs`          | `apps/docs`                   | `@reach/docs` … (production and previews only)                                                    |
| `storybook`     | `apps/storybook`              | `@reach/storybook` … (production and previews only)                                               |
| `people-remote` | `apps/web/people`             | `@kithena/web-people` … (not previewed)                                                           |
| `people`        | People's image, on the VM     | `@kithena/people` …, `deploy/vm/**`                                                               |
| `router`        | the router's image, on the VM | `@kithena/gateway` … (config, persisted operations), `services/people/schemas/**`, `deploy/vm/**` |
| `migrations`    | Atlas, Neon and the VM        | `migrations/**`, `atlas.hcl`                                                                      |

"…" is turbo's graph: a change to `packages/ui` reaches `shell`, `auth`,
`admin`, `docs`, `storybook` and `people-remote`; one to `packages/contracts`
reaches every app and service importing it. On top of that, every target but
`migrations` ships when `pnpm-lock.yaml`, the root `package.json`,
`pnpm-workspace.yaml`, `turbo.json`, `.npmrc`, `tsconfig.base.json` or
`patches/` changes, and every target of a workflow ships when that workflow
file or `tools/scripts/src/affected-targets.ts` changes. The mapping lives in
that one script, with its tests beside it.

**Measured against what is running, not against the previous commit.** After a
target deploys and passes its checks, the `mark` job moves a lightweight tag
`deployed/<env>/<target>` (`production` or `staging`) to that commit. The next
run diffs its commit against each target's tag, both trees, so:

- a deploy that failed, or was rolled back, moves no tag, and the next run
  ships that target again;
- a target skipped for a run keeps its older tag, so a change it has not
  shipped yet is still in the next diff;
- a target with no tag has never been deployed, and deploys.

Staging diffs the same way even though its commits come from different pull
request branches: going back from another branch's change is a change.
Previews diff against the pull request's merge base instead of a tag.

Nothing listens for these tags and a tag moved by `GITHUB_TOKEN` starts no
workflow. List them with `git ls-remote origin 'refs/tags/deployed/*'`.
Deleting one forces that target's next deploy.

**Forcing a deploy.** A secret or a variable changes nothing in git, so a
change there needs asking for:

```bash
gh workflow run vercel-production.yml -f targets=identity,messaging
gh workflow run vercel-production.yml -f targets=all
gh workflow run vercel-staging.yml --ref <branch> -f targets=shell
```

The named targets ship on top of whatever has changed; an empty `targets`
ships only what changed, which is how to retry. Production runs from `main`
only, and still needs the environment's approval. The first run after this
landed has no tags and ships everything once.

**What a merge costs.** Over the 40 merges to `main` before this change, every
one shipped all eight Vercel projects: 320 deployments. Measured with the
script, the same merges ship 203 — a People or identity change ships one, a
`packages/ui` change six. The rest of the 203 is the two things that still
ship everything: a change to `vercel-production.yml` (six of the 40) and a
dependency bump through the lockfile or root `package.json` (nine). A merge
touching only `docs/` or a root Markdown file ships nothing.

## Rolling back

Production promotes the previous deployment when its smoke test fails. That is
seconds, where a revert-and-redeploy is minutes.

Each target deploys in its own job (`vercel-production.yml` draws the graph at
the top), so the rollback is a job of its own too: it runs when any job
failed, once all of them have finished, and undoes everything the run
deployed — every Vercel project whose deploy succeeded, and every VM service
that recorded the image it replaced (`previous=`), clients first. Until it
has run, a target deployed in a branch that did not fail stays live, a
minute or two at most. The run is red; fix forward, do not re-run it.

**The database is not rolled back with it, and there are no down migrations.**
The previous build reads the new schema perfectly well — that is what
expand-contract buys. Undoing the migration is what would break it. A bad
migration is fixed forward, by another migration, reviewed like anything else.

## One-time setup

### DNS, at Cloudflare

Cloudflare holds the zone and issues the wildcard certificate. Vercel cannot
issue one without controlling DNS, and moving DNS to Vercel would mean
recreating these same records there instead.

**Recreate these five before changing nameservers.** They carry
`info@kithena.com`, and the domain is where mail delivery is decided. Verify a
real message arrives before switching, not after.

| Type | Name                   | Value                                                |
| ---- | ---------------------- | ---------------------------------------------------- |
| MX   | `@`                    | `mx1.spacemail.com` (priority 0)                     |
| MX   | `@`                    | `mx2.spacemail.com` (priority 0)                     |
| TXT  | `@`                    | `v=spf1 include:spf.spacemail.com ~all`              |
| TXT  | `spacemail._domainkey` | `v=DKIM1;k=rsa;p=MIIBIjANBgkq…` (see below)          |
| SRV  | `_autodiscover._tcp`   | `autoconfig.spacemail.com:443`, priority 0, weight 0 |

The DKIM value is long and must be copied whole; a truncated key fails
silently, in the sense that mail still sends and quietly starts failing
authentication. Read it back from the registrar rather than retyping it.

Two records also currently point the documentation sites at Vercel and need to
come across:

| Type | Name        | Value         |
| ---- | ----------- | ------------- |
| A    | `design`    | `76.76.21.21` |
| A    | `storybook` | `76.76.21.21` |

The back-office needs two more. It is deliberately **not** under
`*.app.kithena.com`: a browser will not offer an employee's passkey to a
relying party it does not match, so putting the back-office on its own
registrable domain means an operator's credential and an employee's cannot be
confused for one another. That isolation costs two DNS records and nothing else.

| Type  | Name            | Value                             |
| ----- | --------------- | --------------------------------- |
| CNAME | `admin`         | the Vercel project's alias target |
| CNAME | `admin.staging` | the Vercel project's alias target |

Then add the wildcards:

| Type  | Name            | Value                             |
| ----- | --------------- | --------------------------------- |
| CNAME | `*.app`         | the Vercel project's alias target |
| CNAME | `*.staging.app` | the Vercel project's alias target |

### Postgres, at Neon

One project, two branches: `main` for production and `staging` for staging. The
staging branch is a copy-on-write fork, which is what makes resetting it cheap
enough to actually do.

**The application must not connect as `neondb_owner`.** Neon's default role is
not a superuser, but it carries `BYPASSRLS`, which has the same effect: it reads
every tenant's rows regardless of any policy.

Measured on this project rather than assumed, on the staging branch, against a
table with `ENABLE` and `FORCE ROW LEVEL SECURITY` and a policy that matches
nothing when no tenant is set:

| Connected as   | `BYPASSRLS` | Rows visible with no tenant scope |
| -------------- | ----------- | --------------------------------- |
| `neondb_owner` | yes         | **2 — both tenants**              |
| `app_runtime`  | no          | 0                                 |

Scoped to one tenant, `app_runtime` sees that tenant's row and no other. So the
application connects as a role created `NOBYPASSRLS`; migrations may run as the
owner, because they are supposed to see everything.

**A new service role is created on Neon by hand, before the migration that
grants to it ships.** The migrations grant to `svc_identity`, `svc_messaging`,
`svc_people`, `svc_timeoff` and `svc_slack`; on Neon each exists, `NOLOGIN
NOBYPASSRLS`, on both branches (`main` and `staging`). The VM and the local
database create theirs (`deploy.sh migrate`, `tools/scripts/init-db.sql`); Neon
does not, and a missing one fails the production migration at its first
`GRANT`, as `svc_slack` did once:

```sql
CREATE ROLE svc_slack NOLOGIN NOBYPASSRLS;
```

**`svc_debezium` is the exception**: its migration
(`20260927230000_outbox_relay.sql`) makes it, `NOLOGIN`, everywhere. Its login
and `REPLICATION` are what a migration cannot give. On the VM `deploy.sh
migrate` gives them; on Neon, once per branch, as the owner, after the project's
logical replication is on (Settings → Logical replication; it restarts the
compute and cannot be turned off):

```sql
ALTER ROLE svc_debezium LOGIN REPLICATION PASSWORD '…';
```

The password goes to the environment's `IDENTITY_RELAY_PASSWORD` secret and the
branch's direct (not `-pooler`) host to `IDENTITY_RELAY_HOST_<ENV>`; the deploy
writes both into the VM's `relay.env`.

Checking the attribute is one query, and worth doing after any role change:

```sql
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolcanlogin;
```

The earlier version of this file said "must not be a superuser". That was the
right instinct and the wrong test — `neondb_owner` passes it and leaks anyway.

See [SECURITY.md](../SECURITY.md#writing-a-row-level-security-policy) for the two
details every policy needs.

### Why the back-office does not rebuild on every push

`apps/admin/vercel.json` sets an ignore command:

    npx --yes turbo-ignore @kithena/admin

`vercel.json` takes no comments, so the reason is here. Vercel's Git
integration builds a project on every push to every branch, and on 2026-08-22
that hit the Hobby plan's daily build limit — thirteen of the last twenty
deployments were Dependabot branches touching packages the back-office does not
depend on. The check on the open pull request then failed with
`upgradeToPro=build-rate-limit`, which looks exactly like a broken build and is
not one.

`turbo-ignore` asks turbo whether anything in `@kithena/admin`'s dependency
graph actually changed since the last deployment, and exits 0 to skip when
nothing did. A Dependabot bump to Storybook no longer spends a build; a change
to `packages/contracts` still does, because the back-office imports it.

This is a quota workaround. It is also just correct — a build that cannot
produce a different artifact is a build worth skipping — so it stays whatever
plan this ends up on.

### The auth origin's server

`apps/auth/shell` pins `typescript` to 6 while the rest of the repository uses 7. Modern.js compiles `server/` with the TypeScript programmatic API —
`TypescriptLoader({ appDirectory }).load()`, resolving from the app directory —
and `CLAUDE.md` already records that 7.0 ships no programmatic API. Concretely,
`require('typescript').sys` is `undefined` on 7.0.2 and the build dies in
`getFormatHost`. The pin is on that one package, so nothing else slows down.

Two things that do _not_ fix it, both tried: a `pnpm.overrides` entry keyed
`@modern-js/server-utils>typescript`, which cannot work because typescript is
only a devDependency there and no edge exists to override; and a
`packageExtensions` entry, which does place TS6 inside server-utils but is
resolved from the wrong place — the loader looks in the app directory, not its
own.

`apps/auth/shell/server/modern.server.ts` is a Modern.js custom Web Server. It
injects the internal token identity requires, and turns the session id identity
returns into an `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-` cookie —
removing it from the response body on the way.

It replaces a `tools.devServer.proxy` entry with two faults. The proxy passed
the body through untouched, so the session id arrived as JSON any script on the
origin could read; and `tools.devServer` only runs under `modern dev`, so a
built auth origin had no credential injection at all.

An earlier attempt at this concluded the feature was broken on 3.8.2 — that
middlewares never ran and that a type-only import panicked Rspack. Both
findings were wrong. Three stale `modern dev` processes were holding port 3100,
so every measurement was taken against a server running different code. The
symptom to recognise is `Port 3100 is in use. using port 3101.` in the startup
output: after that line, nothing you curl on 3100 is the server you started.

### A note on where this repository lives

`~/Desktop/workspace/claude/kithena`, with iCloud "Desktop & Documents" sync
turned on. That combination produces conflict copies — `composition 2.ts`,
`src/routes 2`, `oxlint 12` — because iCloud makes one whenever it sees
concurrent writes, and a build tool writes thousands of files in seconds.

1,531 were cleared from a single checkout on 2026-08-22, and thirteen copies of
real source files reached `main` on an earlier occasion. `.gitignore` now
matches directories and two-digit copies as well as the obvious
`name 2.ext` case, but that is a net rather than a cure: the repository wants
moving somewhere iCloud does not watch.

### Signing in with Google

Beside the passkey, per company: the back office's **Edit company → Signing
in** switch. The design is `docs/authentication.md`, "The tenant login page";
the code is `platform/identity/src/credential/application/sign-in-with-google.ts`.

One OAuth client serves every company, because Google allows no wildcard
redirect URIs. Set it up once, in the Google Cloud console:

1. **APIs & Services → OAuth consent screen**: user type _External_, app name
   Kithena, scopes `openid`, `email`, `profile` (none of them sensitive, so no
   verification review). Publish it to _In production_; in _Testing_ only
   listed test users can sign in.
2. **Credentials → Create credentials → OAuth client ID**: type _Web
   application_, authorised redirect URI exactly
   `https://auth.app.kithena.com/google/callback` (and
   `http://auth.app.localhost:3100/google/callback` on a separate client for
   local work). No JavaScript origins are needed.
3. Store the pair as repository secrets, and redeploy:

   ```bash
   gh secret set GOOGLE_SIGN_IN_CLIENT_ID
   gh secret set GOOGLE_SIGN_IN_CLIENT_SECRET
   gh workflow run vercel-production.yml --ref main
   ```

   The deploy passes both to identity (`--env`). Unset, Google is off at every
   company and the button never appears.

Who may sign in is decided in identity, not by the switch alone: a Google
account must belong to a Workspace (`hd`) or be a Gmail address (whose
mailbox is the Google account), have a verified address, and that address must
be the person's work address at the company. A personal Google account opened
on a company's own domain is refused. The first sign-in links the
Google account (`platform.credential`, kind `federated`, keyed by `sub`), and
enrols an invited person who has not set up a passkey.

### Connected tools: Slack and GitHub

What each person links in **Settings › Performance › My connected tools**, so
Performance's AI can draft from their own work (performance PRD §22.3, §23.1).
Every read is through that person's own token, about one subject, in the review
period; nothing read is kept. The code is
`services/performance/src/infrastructure/tools.ts`.

Both return through the auth origin's `/tools/<tool>/done`, which passes the
browser on to the company's `/performance/tools/<tool>/done`.

**Slack** uses Kithena's one Slack app, so a company must have added Kithena to
Slack first. The app needs the user scope `search:read` and the second return
address; both are in the manifest, so apply it once per environment:

```bash
cd platform/slack && python3 manifest.py production | pbcopy
# api.slack.com → the Kithena app → App Manifest → paste → Save
```

The person's token is kept by the Slack service, sealed in
`slack.person_token`. No new secret.

**GitHub** is a GitHub App the company installs on its organisation; it then
acts as each person who links it, and sees only repositories both the
installation and that person can.

1. **github.com → Settings → Developer settings → GitHub Apps → New**: name
   Kithena HR (`Kithena` is reserved by another account; the app is
   `kithena-hr` under `kithena-hris`), callback URL exactly `https://auth.app.kithena.com/tools/github/done`,
   _Request user authorization (OAuth) during installation_ off, webhook off.
   Repository permissions, read-only: _Pull requests_, _Issues_, _Metadata_.
   Account permissions: none. _Any account_ may install it.
2. Generate a client secret, and store the pair and the app's slug:

   ```bash
   gh secret set GH_APP_CLIENT_ID --env Production
   gh secret set GH_APP_CLIENT_SECRET --env Production
   gh variable set GH_APP_SLUG --env Production
   gh workflow run vercel-production.yml --ref main
   ```

   `GH_`, not `GITHUB_`: GitHub refuses those names. The deploy hands them to
   Performance as `GITHUB_APP_*`. Unset, GitHub shows as _Not available yet_. Its tokens are sealed under a key
   derived from `PERFORMANCE_WEBHOOK_KEY`, so that has to be set too; an
   expiring token is renewed as it is used.

### Identity, on Vercel

`platform/identity/api/[...path].ts` is the whole of the deployment surface: a
Vercel Node function that awaits the same `compose()` router `src/main.ts` puts
behind `node:http`. A Node function receives `VercelRequest` and
`VercelResponse`, which extend `IncomingMessage` and `ServerResponse`, so every
route moved across unchanged and so did its tests.

This ran on Fly until 2026-08-22. The reason it did was real at the time — the
service held a Postgres pool _and a Valkey connection_ across requests, and a
function-per-request runtime takes both away. Valkey is gone: challenges live
in Postgres, because a Valkey machine with no declared services could not be
autostarted by Fly's proxy and took a passkey enrolment down with it. What was
left was a Postgres pool, and Neon ships a pooler for exactly that.

So the argument had already dissolved before the platform was changed. What
finally decided it was operational: a trial organisation reaps idle machines,
refuses `fly deploy` for new Launch machines, and had left production with zero
machines for a day. Two platforms for one product, one of which could not
deploy.

Three things this depends on, none of them optional:

- **The pooled Neon host.** `IDENTITY_DATABASE_URL` must be the `-pooler`
  endpoint. A serverless instance opening a direct connection each time is
  the objection that sent this to a container in the first place.
- **`prepare: false` and `max: 1`** on the postgres client, set in
  `composition.ts`. Neon's pooler is PgBouncer in transaction mode, which
  hands a different server connection to each transaction — a prepared
  statement made on one is missing on the next. It fails as
  `prepared statement "s1" does not exist`, under concurrency and nowhere
  else.
- **A custom domain.** `ssoProtection` is `all_except_custom_domains`, so
  every `*.vercel.app` host answers `302` to a login page. Only
  `identity.staging.kithena.com` and `identity.kithena.com` are reachable,
  which is also why the smoke tests name them rather than the deployment URL.

`Dockerfile` and `src/main.ts` stay, and are not dead weight. They are what
`just dev` runs, and they are the reason this is still an HTTP server that
happens to be deployed as a function rather than one that can only ever be a
function. Nothing under `src/` imports anything from Vercel.

### Until then, the back-office is a locked door

The workflows deploy `apps/admin`, and it will serve its sign-in page and
refuse everything else — every page but that one fails closed to a redirect.
It cannot sign anybody in until `INTERNAL_API_URL` points at a running identity
service, which is what the section above is for.

Deploying the back-office before identity is therefore safe and useless in equal
measure, and it is worth knowing which before pointing DNS at it.

**And on this plan there is nothing in front of that door.** Vercel's Hobby plan
offers no deployment protection: not password protection, not Vercel
Authentication, and the API refuses `ssoProtection` on production outright. The
same sentence already appears in `CLAUDE.md` about the Reach sites. It matters
more here, because this is the only surface that crosses tenants — so the
application's own `currentOperator()` check is the entirety of what stands
between the internet and every customer's account list. It is written to fail
closed, including when identity is unreachable, which is the state it will be in
on the day it first deploys.

### Origins

Every enrolment and recovery link is built from `AUTH_ORIGIN`, and two services
read it: identity mints the link, messaging refuses to send one that is not on
that origin. They must agree, and the value differs per environment.

| Setting        | Local                            | Staging                             | Production                  |
| -------------- | -------------------------------- | ----------------------------------- | --------------------------- |
| `AUTH_ORIGIN`  | `http://auth.app.localhost:3100` | `https://auth.staging.kithena.com`  | `https://auth.kithena.com`  |
| `ADMIN_ORIGIN` | `http://localhost:3001`          | `https://admin.staging.kithena.com` | `https://admin.kithena.com` |

Set on the identity, messaging and tenant-app projects alike. A deployment that
sets it on one of them has services disagreeing about which links are ours, and
the symptom is every invitation refused as `untrusted_link` — a message that
names neither the setting nor the mismatch.

Identity **refuses to start** in production without it. That is deliberate: the
fallback is a localhost address, and a service that quietly emails a new hire a
link to a machine that is not theirs fails in a way nothing downstream can
detect. A boot failure naming the variable is the cheaper outcome.

### Secrets

Per GitHub Environment, never repository-wide, so a job cannot read the other
environment's database by accident:

| Secret          | Staging                                        | Production         |
| --------------- | ---------------------------------------------- | ------------------ |
| `DATABASE_URL`  | Neon `staging` branch                          | Neon `main` branch |
| `ATLAS_DEV_URL` | a throwaway database Atlas drops and recreates | same               |

`ATLAS_DEV_URL` must never point at the database being migrated. Atlas drops
everything in it to compute a diff.

### Hosting: People, the router and the remote

Both deploy workflows ship three more things, in this order, between the
migration and the tenant app:

```
migrate ──▶ People (VM) ──▶ Cosmo Router (VM) ──▶ People remote (Vercel) ──▶ shell (apps/web)
```

Schema, then service, then client, one layer further out each time. Production
rolls all of them back when a smoke test fails — clients first, then the
router, then People — and never the database.

**AWS is the only backend host.** People and the router run on one EC2
`c7i-flex.large` (2 vCPU, 4 GB, amd64, Ubuntu 24.04) in `us-east-1`, under
Docker Compose, stopped whenever nobody is using it ("The AWS host" below).
People holds three things a function-per-request runtime takes away: Kafka
consumer groups, the hourly and daily jobs in `infrastructure/background.ts`,
and the SIGTERM drain that lets a message in hand and a job in flight finish
(PEO-118). The Cosmo Router is a Go binary with no serverless build at all. So
they need a process, and the process lives on an instance that also runs what
they lean on. The frontends stay on Vercel Hobby, and identity and messaging
stay Vercel functions. Every object People stores — browser uploads, export
files, reports — and the nightly backups are in Amazon S3.

```
                         Cloudflare edge (TLS, DNS)
    browser / shell ──▶  api.kithena.com
       │                      │  Cloudflare Tunnel (outbound from the VM; no inbound port)
       │  presigned PUT  ┌─ EC2 c7i-flex.large, us-east-1 (sleeps when idle) ───────────┐
       │                 │  compose project kithena-production                          │
       │                 │   cloudflared ──▶ router :4000 ──▶ people :4001 ──┬─▶ redpanda │
       │                 │        └──── /v1/exports/files/* ─────────▶┘      ├─▶ temporal │
       │                 │                                                    ├─▶ openfga  │
       │                 │                                                    ├─▶ valkey   │
       │                 │                                                    └─▶ postgres │
       │                 │  amazon-ssm-agent ◀── deploys, operator (SSM, dials out)       │
       │                 │  instance role kithena-vm (IMDSv2, hop limit 2)               │
       │                 └───────────────────────────────┬──────────────────────────────┘
       ▼                                                 ▼
    S3 kithena-<account>-uploads     S3 kithena-<account>-exports, -backups

    shell, back-office, auth origin, identity, messaging (Vercel, always on)
    identity ──▶ Neon Postgres (platform schema, svc_identity)
```

**People's data lives in the VM's Postgres; identity's stays on Neon.** Identity
is request-driven and Neon lets it sleep between requests. People is a
long-running process that polls its own tables every minute (due webhook
deliveries) and every five (reconciliation), which would keep a Neon Free
compute awake around the clock: ~182 CU-hours a month against Neon Free's 100,
and the compute suspended from about the 16th. On the VM it costs nothing
extra.

Only the router is public, as `api.<domain>`, plus the one People path a
browser has to open directly: the signed, expiring export links. Everything
else — People's GraphQL and REST, Temporal, OpenFGA, Redpanda, Valkey, the VM
Postgres — is reachable only on the Compose network. That includes People's
REST API and the published schema artifact (`PEOPLE_PUBLIC_URL/v1/schema/versions/N`,
§13.4): a customer integration reaching `/v1/*` needs its own tunnel route when
it is wanted, and deciding which paths are public is that change's job.

**SCIM (PEO-072) is routed in production (2026-09-26).** People
serves it at `/scim/v2/*` on its own port and authenticates it itself, with
each connection's bearer token — an identity provider holds no user token, so
the router cannot front it. The integrations screen shows the base URL as
`PEOPLE_SCIM_URL`, else `PEOPLE_PUBLIC_URL` + `/scim/v2`
(`https://api.kithena.com/scim/v2` in production). The route is tunnel
configuration, set by an operator rather than by a deploy:

- [x] Add the public hostname rule `api.kithena.com`, path `^/scim/v2/` →
      `http://people:4001`, **above** the router's catch-all, on
      `kithena-production` (done: tunnel configuration version 2; and `api.staging.kithena.com` on
      `kithena-staging`). In the dashboard (step 5 below), or through
      Cloudflare's API for a remotely managed tunnel: read the current
      ingress with `GET /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations`,
      insert the rule before the last entry, and `PUT` the whole
      `config.ingress` back — the PUT replaces the list, so the export-links
      rule and the catch-all must be in it.
- [ ] Check it from outside: `curl -i https://api.kithena.com/scim/v2/Users`
      answers `401` with `content-type: application/scim+json` (People's),
      not the router's.
- [ ] Know that the VM sleeps (below). A provider that pushes while it is
      stopped gets Cloudflare's 530 and retries on its own schedule — Okta
      and Entra both do — but nothing wakes the VM for it. If a tenant needs
      provisioning to land within minutes at any hour, the VM has to stay
      up, which is a cost decision, not a code change.

**Time Off's routes.** Time Off answers a few paths that a browser, a
provider or a device opens without a Kithena token: the calendar feed a person
subscribes to, the kiosk, the providers' OAuth callbacks, and its own SCIM.
Each authenticates itself (a signed feed URL, a device credential, the OAuth
state); everything else under `/v1/timeoff/` refuses a request without the
router's `x-internal-token`. Slack's buttons are not among them: a press
reaches the Slack service over its socket and is passed to Time Off's internal
`integrations/slack/relay` with `SLACK_TIMEOFF_TOKEN`, which the tunnel never
routes. `TIMEOFF_PUBLIC_URL` is `https://api.kithena.com`, set by the deploy.

- [ ] Add the public hostname rule `api.kithena.com`, path
      `^/v1/timeoff/(calendar/feed\.ics|kiosk/|integrations/[a-z]+/(actions|callback)|scim/v2/)`
      → `http://timeoff:4002`, **above** the router's catch-all, on
      `kithena-production` (and `api.staging.kithena.com` on
      `kithena-staging`), the same way as SCIM's above.
- [ ] Check it: `curl -i https://api.kithena.com/v1/timeoff/integrations/google/callback`
      answers Time Off's refusal of a missing state, not the router's 404.
      (`actions` in the rule no longer answers anything; it can go.)

Companies without a recorded module list (PEO-114) are refused SCIM unless
People's own environment carries `KITHENA_ENTITLEMENTS` (the same JSON array
the router has); a SCIM request carries no forwarded list to fall back on.

#### What ships, and how

- **Images** — one job per changed image, in parallel, each on a native
  runner of the VM's architecture, chosen by the
  `VM_PLATFORM` repository variable (`linux/amd64`, the default and what the
  EC2 `c7i-flex.large` is, on `ubuntu-24.04`; `linux/arm64` on
  `ubuntu-24.04-arm` stays an option for a Graviton instance; both runners
  free for a public repository, and no QEMU), builds its image and proves it
  before anything is pushed. The router image is `apps/gateway/Dockerfile` with the supergraph
  composed against `http://people:4001` — People's name on the Compose
  network, the same in every environment, so one router image serves both —
  and `apps/gateway/scripts/smoke.ts` starts it: a persisted operation must
  pass, an unknown hash must be refused, a request without a token must get 401. People's image (`services/people/Dockerfile`, `node:24-bookworm-slim`)
  must boot and answer `/health`, which is where a native module built for the
  wrong architecture dies. Both are pushed to GHCR as
  `ghcr.io/<owner>/kithena-{people,router}:<sha>`.
- **Onto the VM** — the `vm` job, after the images, the migration, identity
  and messaging, assumes `kithena-deploy-wake` through
  GitHub's OIDC token, starts the instance, waits for its SSM agent to be
  `Online`, and SSHes in as `deploy` through a Session Manager tunnel
  (`AWS-StartSSHSession`) with the environment's `VM_DEPLOY_SSH_KEY`. It
  copies `deploy/vm/` to `~deploy/kithena`, writes the settings
  from the GitHub environment into root-only 0600 files on stdin, logs the VM
  into GHCR with the job's own token (expires with the job) and runs
  `deploy.sh <env> migrate`, then `deploy.sh <env> people <image>`, then
  `deploy.sh <env> router <image>`.
- **People's migrations** — the repository has one migration directory, one
  `atlas.sum` and one revision table, not a directory per module, and People's
  migrations lean on objects outside `people` (`platform.touch_updated_at()`
  on every `updated_at` trigger; a guarded check of `messaging.delivery`). So
  the split is by database, not by file: the workflow's existing step lints and
  applies the whole directory to Neon, where identity reads `platform`, and
  `deploy.sh migrate` applies the same directory to the VM's `kithena`
  database, where People reads `people`. Each database carries schemas nobody
  there uses, empty. `deploy.sh migrate` makes sure the database and its roles
  exist — `migrator` (owner, runs migrations, `CREATEROLE BYPASSRLS`, not a
  superuser: the same powers Neon's owner has), the service roles NOLOGIN as
  the "atlas dev roles" step creates them — then runs Atlas 0.37.0 (the version
  the Neon step pins, as a digest-pinned container) with `atlas.hcl`'s `vm`
  environment, then gives `svc_people` its login. `svc_people` stays
  `NOBYPASSRLS` and every `people` table `FORCE ROW LEVEL SECURITY`, as the
  migrations make it. Expand-contract still: a rollback never runs it.
  `deploy.sh` records the image it replaces, pulls, starts the service, waits
  for its healthcheck and then checks it properly: People must serve
  `/v1/openapi.json` (only mounted once `PEOPLE_DATABASE_URL` is set, where
  `/health` would pass without it) and then query `people.tenant` through its
  own URL as `svc_people` — the pool connects lazily, and a wrong password
  was shown to fail here and nowhere earlier; the router must answer
  `/health/ready`.
- **The router, from outside** — `ROUTER_URL/health/ready` through the tunnel,
  and a request without a token must get 401. The safelist was proven on the
  image; the live router refuses anything without a token identity minted for
  a signed-in session, which a workflow must never hold.
- **Rollback (production)** — the same `deploy.sh` call with the image the
  deploy printed as `previous=`. The VM keeps every image an environment is on
  or would roll back to, so a rollback never depends on the registry.
- **The People remote** — built and **signed in the job** with the environment's
  `PEOPLE_REMOTE_SSR_SIGNING_KEY`, then `apps/web/people/dist` is uploaded to
  Vercel as static files with the committed `vercel.json` headers. Vercel
  never builds it and never holds the key. Smoke
  (`apps/web/people/scripts/smoke-deploy.mjs`): the files are served
  `no-cache`, `nosniff` and with CORS for a tenant origin, the manifest
  verifies under the public key the shell is about to be given, and it is the
  manifest this job signed. The domain serves old and new files side by side
  for a while after the alias moves, so the smoke reads every file again until
  one consistent round passes, for up to three minutes. Before upload,
  `scripts/verify-ssr.mjs` runs the same check over `dist/ssr`.
  `assets/*` deliberately carries **no** `Cache-Control` of its own:
  `vercel.json` headers apply to every response, errors included, and a
  one-year `immutable` on a transient 503 kept that failure in a browser for a
  year (2026-09-29: People screens stuck loading for one person until the
  cached files were replaced). Vercel's default revalidates with the ETag, a
  304, which is cheap and can never pin a failure.
- **The browser never loads the remote from its own domain.** It loads it
  from `/_people/*` on the company's own host, which the shell's `proxy.ts`
  forwards to `PEOPLE_REMOTE_URL` with no cookie. The remote's `Cache-Control`,
  `ETag`, 304 and `nosniff` pass through unchanged. Served cross-origin, every
  company shared one browser cache entry per file, because they are all one
  site. That entry kept the first company's `Access-Control-Allow-Origin`, and
  Vercel's 304 carries none, so a second company's `import()` of
  `remoteEntry.js` was refused: "People is unavailable" for a brand-new
  company (2026-10-02, Meridian Freight). Same-origin, nothing is checked.
  The remote's own CORS allowlist stays as it is. Only the server reads the
  remote's domain directly: `routes.json`, and `ssr/*`, which it verifies
  against the signature.
- **The shell** gets `PEOPLE_REMOTE_URL`, `PEOPLE_REMOTE_SSR_PUBLIC_KEY`,
  `TIMEOFF_REMOTE_URL`, `TIMEOFF_REMOTE_SSR_PUBLIC_KEY` and `ROUTER_URL` as
  `--env` on its deploy, each only when set. The remote URLs are read at run
  time, by the server and by `proxy.ts` alike.
- **Every remote is configured the same way.** The shell's `AREAS`
  (`apps/web/src/lib/remotes.ts`) maps each area to its paths, its entitlement
  and a prefix, and the prefix names its settings: `<P>_REMOTE_URL` (where it is
  deployed), `<P>_REMOTE_SSR_PUBLIC_KEY` (the key its signed server build
  `ssr/<name>.cjs` must verify under) and `<P>_REMOTE_SSR=off` (render in the
  browser only). The browser loads it from `/_<name>/*` on the company's host.
  People is `PEOPLE` and `/_people`, and runs on `http://localhost:3002` when
  its URL is unset. Time Off is `TIMEOFF` and `/_timeoff`, for `/time-off` and
  `/settings/time-off`, and runs on `http://localhost:3003` (`apps/web/timeoff`)
  when its URL is unset; while it cannot be reached, those pages say Time off
  is unavailable.
  Each remote has a renderer process of its own, so one remote's deploy never
  interrupts another's server rendering.

People and the router are skipped with a warning while `ROUTER_URL_<ENV>` is
unset, and the remote while its project variable is, so the workflows run green
before any of this exists.

**Staging is opt-in.** It is a second Compose project on the same VM
(`kithena-staging`, `compose.staging.yaml`, its own tunnel and volumes) and it
only deploys once `ROUTER_URL_STAGING` is set. On a 4 GB VM leave it unset:
staging runs at production's limits, and the two together are 5.3 GB of
limits. It needs an 8 GB instance for both (`m7i-flex.large`), or a second
instance of its own.

#### Memory budget

Sized for 4 GB. The limits add up to 2.66 GB, leaving the kernel, Docker,
containerd, the SSM agent and the page cache (which Postgres leans on) about a
gigabyte. `bootstrap.sh` adds 4 GB of swap as headroom, at swappiness 10. They
are limits, not reservations, and they were set from measurement: the stack
run locally from these files through `deploy.sh` (arm64, cgroup v2), idle
after boot, then under a light load — every persisted operation through the
router ten times over, two imports through the GraphQL flow the People screens
use (2,000 and 1,600 rows: upload, dry run, commit) and two exports, the
second over 2,000 rows so it went through the BullMQ queue. Peak is the
highest `docker stats` reading across two such runs.

| Container                                   | Idle       | Light load, peak | Limit       | Knobs                                                                                                                   |
| ------------------------------------------- | ---------- | ---------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| people                                      | 233 MB     | 566 MB           | **768 MB**  | `NODE_OPTIONS=--max-old-space-size=384`                                                                                 |
| postgres (People's data, Temporal, OpenFGA) | 99 MB      | 247 MB           | **512 MB**  | `shared_buffers=128MB`, `effective_cache_size=512MB`, `work_mem=4MB`, `maintenance_work_mem=32MB`, `max_connections=80` |
| redpanda                                    | 78 MB      | 100 MB           | **512 MB**  | `--memory 320M`, `--smp 1`, dev-container mode (overprovisioned, no reserved memory)                                    |
| temporal (auto-setup)                       | 138 MB     | 303 MB           | **448 MB**  | `GOMEMLIMIT=320MiB`; pools `SQL_MAX_CONNS=5`, `SQL_VIS_MAX_CONNS=2`                                                     |
| router                                      | 28 MB      | 52 MB            | **128 MB**  | `GOMEMLIMIT=100MiB`                                                                                                     |
| openfga                                     | 16 MB      | 57 MB            | **128 MB**  | `GOMEMLIMIT=100MiB`; `MAX_OPEN_CONNS=10`                                                                                |
| valkey                                      | 7 MB       | 15 MB            | **128 MB**  | `maxmemory 64mb`, `noeviction` (BullMQ); limit twice that for the AOF rewrite's fork                                    |
| cloudflared                                 | 20 MB      | 46 MB            | **96 MB**   | —                                                                                                                       |
| **Total**                                   | **0.6 GB** | **1.4 GB**       | **2.66 GB** |                                                                                                                         |

Added since, measured the same way but not in the runs above: `slack` (**160
MB**, `--max-old-space-size=96`) and the two outbox relays, `relay-people` and
`relay-identity` (~175 MB each running, **224 MB** each; a 64 MB heap, the
image's OpenTelemetry agent off). With them the limits are **3.3 GB**; the swap
is what makes that fit, and `m7i-flex.large` is the step up if it stops fitting.
`timeoff` (**512 MB**, `--max-old-space-size=320`, one CPU) brings them to
**3.8 GB**. It started at 320 MB and half a CPU; in production on 9 October
2026 it idled at 249 MB and was OOM-killed at 314 MB twice in an hour under
a page's burst of reads (the Temporal worker's bundle and native core sit
outside the heap), and every restart took People's reads that ask it for
balances down too. `assistant` (**160 MB**,
`--max-old-space-size=96`; not yet measured, assistant PRD §15.2) brings them
to **3.75 GB**, to be measured the same way after its first deploy. If the sum
stops fitting, folding the assistant into Slack's process comes before
`m7i-flex.large`. `documents` (**384 MB**) and `recruiting` (**256 MB**,
`--max-old-space-size=160`, half a CPU; a guess, to be measured after its first
deploy) bring them to **4.4 GB** against 4 GB and the swap. Recruiting is
request-driven with light consumers, so it is the first candidate to fold into
another process if the VM starts swapping under load. `onboarding` (**192 MB**,
`--max-old-space-size=112`) brings them to **4.6 GB**; the two are the next to
share a process, or the cue for `m7i-flex.large`, once measured.

Nothing was OOM-killed and nothing restarted except `cloudflared`, which had
a dummy token and no tunnel to reach, so its figure is the binary retrying, not
carrying traffic. People is the one that moves: its peak was a 2,000-row
commit, and a much larger import is the first thing to watch
(`docker stats`); the heap cap turns a runaway into a heap error rather than
the OOM killer taking the consumers and the workers down with it. Postgres
connections at rest were 40 of 80 — Temporal's four services each open their
own pools, which at the image's defaults (30 each) would exceed Postgres' 100
on their own. CPU limits are caps on 2 vCPUs, deliberately oversubscribed.

Staging (`compose.staging.yaml`) overrides nothing: it runs at these sizes,
so it wants a VM of its own or an 8 GB one shared.

#### The AWS host

**Production runs on one EC2 `c7i-flex.large` in `us-east-1`, in an account on
AWS's Free plan, and the instance is stopped whenever nobody is using it.** A
stopped instance bills no compute and no public IPv4 address; only its 30 GB
volume is charged. The VM stops itself when idle and the People pages start it
again, so the credits pay for the hours somebody works rather than for every
hour. `deploy/aws/provision.sh` makes all of it — the instance, its role, the
three buckets, the wake roles and the budget — and prints every change before
it makes one.

**Architecture.** Four places, each doing the one thing it is cheapest at:

| Piece                                                                      | Where                                                                                                                                             | Always on?                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Tenant app (shell), People remote, back-office, auth origin, Reach docs    | Vercel Hobby                                                                                                                                      | Yes                                          |
| Identity and messaging                                                     | Vercel functions; identity's data on Neon Free                                                                                                    | Yes (Neon's compute sleeps between requests) |
| People, the router, Redpanda, Temporal, OpenFGA, Valkey, People's Postgres | One EC2 `c7i-flex.large`, reached only through Cloudflare Tunnel (public) and AWS Systems Manager Session Manager (deploys, SSH); no inbound port | No: sleeps when idle, wakes on demand        |
| Uploads, exports, reports, backups                                         | Amazon S3, three private buckets in the same region                                                                                               | Yes                                          |

**The Free plan** (accounts opened since July 2025): up to $200 of credits —
$100 at sign-up and up to $100 more for trying services — spent against normal
usage, for 6 months or until the credits run out, whichever comes first.
Within it only some instance types may be launched: `t3.micro`, `t3.small`,
`t4g.micro`, `t4g.small`, `c7i-flex.large` and `m7i-flex.large`.
**`c7i-flex.large` is the one that fits**: 2 vCPU and 4 GB, which is what the
memory budget above was measured for; the `t3`/`t4g` types are 1–2 GB and
cannot hold the stack. `m7i-flex.large` (8 GB, ~13% more an hour) is the step
up when staging should share the VM.

**What it costs a month** (us-east-1 on-demand):

|                                                                                      | Always on (730 h) | Stopped when idle (~4 h each weekday, ~90 h) |
| ------------------------------------------------------------------------------------ | ----------------- | -------------------------------------------- |
| `c7i-flex.large`, ~$0.085/h                                                          | ~$62              | ~$7.60                                       |
| Public IPv4, $0.005/h while running                                                  | ~$3.65            | ~$0.45                                       |
| 30 GB gp3, $0.08/GB-month, running or not                                            | $2.40             | $2.40                                        |
| S3: a few GB at $0.023/GB-month, a few thousand requests                             | < $0.25           | < $0.25                                      |
| Data out: inside AWS's 100 GB a month free                                           | $0                | $0                                           |
| EventBridge Scheduler, Budgets, IAM, Session Manager                                 | $0                | $0                                           |
| **AWS, a month**                                                                     | **~$68**          | **~$11**                                     |
| Vercel Hobby, Neon Free, Cloudflare (DNS, Tunnel), Resend Free, GHCR, GitHub Actions | $0                | $0                                           |

Always on, $200 of credits last under three months; stopped when idle, they
cover the whole six. S3's transfer from the instance is free in the same
region, and People's buckets hold little: an upload lives a day, an export
file two, a report eight, and backups thirty.

**Storage and credentials.** People writes to `kithena-<account>-uploads` and
`-exports`, and `backup.sh` to `-backups`, all as the instance role
`kithena-vm` through the SDK's (or the CLI's) default credential chain: no
access key exists anywhere. IMDSv2 is required, and its hop limit is 2, because
People runs in a container one network hop further from the metadata service
than the host; at 1, the container's token request dies on the way back and
the SDK finds no credentials. The role's whole policy:

```json
{
  "Statement": [
    {
      "Sid": "ListTheThreeBuckets",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": [
        "arn:aws:s3:::kithena-<account>-uploads",
        "arn:aws:s3:::kithena-<account>-exports",
        "arn:aws:s3:::kithena-<account>-backups"
      ]
    },
    {
      "Sid": "UploadsAndExports",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": [
        "arn:aws:s3:::kithena-<account>-uploads/*",
        "arn:aws:s3:::kithena-<account>-exports/*"
      ]
    },
    {
      "Sid": "BackupsWithoutDelete",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:AbortMultipartUpload"],
      "Resource": "arn:aws:s3:::kithena-<account>-backups/*"
    }
  ]
}
```

The backups bucket has no delete: a compromised VM can add a backup but cannot
remove the good ones; its lifecycle rule deletes after 30 days. "Object
storage" below has the buckets' rules.

**While it is stopped:**

- **Identity works.** Signing in, the back-office, email: all Vercel and Neon,
  always on.
- **The People pages wait.** A read through the tunnel finds nobody
  (Cloudflare answers 530, error 1033), then the router before People (it
  answers "Failed to fetch from Subgraph"); each is "waking", not an error
  (`apps/web/src/lib/waking.ts`). The read asks EC2 to start the instance
  once the response is sent (`lib/people.ts`, only for a signed-in person's
  read; idempotent, at most once a minute per function instance), and the
  page shows its header with "Waking up People, usually under a minute" in
  place of its body (`components/waking.tsx`). The page asks the server again
  after 2 s, 3 s, 5 s, then every 5 s, while the tab is visible, and shows
  itself in place when People answers; after three minutes it says so and
  offers Try again. Home, the inbox, Settings and Activity wait the same way;
  a write made meanwhile answers "Kithena is waking up, try again in a moment".
- **S3 is untouched.** The buckets do not sleep; their lifecycle rules keep
  deleting on time, and an upload URL signed before the stop still works for
  its five minutes.
- **Jobs catch up.** Nothing is lost by stopping: Kafka offsets, BullMQ's
  queue (Valkey's append-only file) and Temporal's timers are on the volume.
  Hourly and daily jobs run at their next tick after boot, the nightly backup
  runs at boot if it was missed (`Persistent=true`), and a full-values request
  whose week ran out while asleep expires when Temporal next runs. An
  approved import never sleeps through: it keeps the VM up (below), and one
  interrupted anyway (a deploy, a crash) carries on from its next chunk when
  People is back (`docs/ai-settings.md`, "Running in the background").
- **A backup is taken before every stop.** `idle-stop.sh` runs `backup.sh`,
  retries once, and refuses to stop after two failures unless the last good
  backup (`/etc/kithena/.last-backup`) is under 24 hours old.
- **A deploy wakes it.** Both deploy workflows assume `kithena-deploy-wake`
  (the deploy role; the name is older than its SSM half) through GitHub's OIDC
  token, start the instance, and wait until Systems Manager reports its agent
  `Online` before copying anything. A deploy counts as activity.

**What idle means** (`deploy/vm/idle-stop.sh`, every 5 minutes from
`kithena-idle-stop.timer`, every decision in `journalctl -u kithena-idle-stop`):
for `IDLE_STOP_MINUTES` (30 by default) no authenticated `/graphql` request in
the router's access log — the router logs only `/graphql`, never `/health`,
and a request without a valid token is a 401, which is the internet knocking,
not a person — **no question to the assistant** (its one `"assistant question"`
log line per question, never its words: a Slack question never passes the
router, so without this a morning of questions would not keep the VM up), no
kithena container started and nothing deployed, nobody
logged in and no Session Manager session open, no export job queued, running or retrying in BullMQ, no pending
Temporal activity on `people-full-values`, **no approved import running** (a
running workflow on `people-imports`, counted with `temporal workflow count`:
a run is open from its approval until it is over, chunk working or waiting to
be retried, so a 1,000-person import approved just before the window closes
is not paused half-way), and the VM up for more than 15 minutes. Then `backup.sh`, `docker compose stop` (People drains on SIGTERM) and
`shutdown -h now`, which `InstanceInitiatedShutdownBehavior=stop` turns into a
stop rather than a terminate. `compose stop` leaves `unless-stopped`
containers stopped, so `kithena-start.service` starts each project at boot.

**Waking needs no AWS key anywhere.** The tenant app's functions carry a Vercel
OIDC token, which `@vercel/oidc-aws-credentials-provider` exchanges for the
`kithena-workspace-wake` role through the IAM identity provider
`oidc.vercel.com/<team>`, trusted only for `sub =
owner:<team>:project:kithena-web-production:environment:production`. The role:

```json
{
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "ec2:StartInstances",
      "Resource": "arn:aws:ec2:<region>:<account>:instance/<id>"
    },
    {
      "Effect": "Allow",
      "Action": ["ec2:DescribeInstances", "ec2:DescribeInstanceStatus"],
      "Resource": "*"
    }
  ]
}
```

`Describe*` cannot be narrower: EC2 has no resource-level permissions for
describe calls. It reveals instance metadata in the account, which holds
nothing else. No stop permission: only the VM stops itself. The volume is
encrypted with the account's `aws/ebs` key, whose key policy already lets EC2
use it on behalf of any principal in the account, so starting needs no KMS
grant. With `WORKSPACE_INSTANCE_ID`, `AWS_ROLE_ARN` or `AWS_REGION` unset the
routes answer 404 and the page shows People's error as before, which is how
local dev runs.

**Getting in: Session Manager, no open port.** The security group has no
inbound rule and ufw denies everything inbound. The SSM agent (a snap on
Canonical's image, registered through `AmazonSSMManagedInstanceCore` on the
instance role) dials out to Systems Manager, and every way in rides that:
IAM decides who, CloudTrail records each `StartSession`, and there is no
third-party account and no VPN.

```bash
aws sso login
aws ssm start-session --target <instance id>          # a shell, as ssm-user (sudo)

# SSH and scp, through the same tunnel (~/.ssh/config):
Host i-*
  User ubuntu
  ProxyCommand aws ssm start-session --target %h --document-name AWS-StartSSHSession --parameters portNumber=%p
```

`ssh i-…` then works as `ubuntu` with the key pair named by `--key-name`, and
`scp file i-…:` too. An open session keeps the VM awake (`idle-stop.sh`
counts it). The deploy workflows get narrower rights than the operator: the
deploy role's policy is

```json
{
  "Statement": [
    {
      "Sid": "StartThisInstance",
      "Effect": "Allow",
      "Action": "ec2:StartInstances",
      "Resource": "arn:aws:ec2:<region>:<account>:instance/<id>"
    },
    {
      "Sid": "DescribeHasNoResourceLevelPermissions",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeInstances",
        "ec2:DescribeInstanceStatus",
        "ssm:DescribeInstanceInformation"
      ],
      "Resource": "*"
    },
    {
      "Sid": "SshSessionToThisInstanceOnly",
      "Effect": "Allow",
      "Action": "ssm:StartSession",
      "Resource": [
        "arn:aws:ec2:<region>:<account>:instance/<id>",
        "arn:aws:ssm:<region>::document/AWS-StartSSHSession"
      ],
      "Condition": { "BoolIfExists": { "ssm:SessionDocumentAccessCheck": "true" } }
    },
    {
      "Sid": "OwnSessionsOnly",
      "Effect": "Allow",
      "Action": ["ssm:TerminateSession", "ssm:ResumeSession"],
      "Resource": "arn:aws:ssm:<region>:<account>:session/*",
      "Condition": {
        "StringLike": {
          "ssm:resourceTag/aws:ssmmessages:session-id": "${aws:userid}*"
        }
      }
    },
    {
      "Sid": "SessionDataChannel",
      "Effect": "Allow",
      "Action": "ssmmessages:OpenDataChannel",
      "Resource": "arn:aws:ssm:<region>:<account>:session/*"
    }
  ]
}
```

trusted for `repo:<repo>:environment:staging` and `…:production` only. The
document check means a session without `AWS-StartSSHSession` is refused, so
the role cannot open a plain shell; SSH then wants the `deploy` key as well.
`DescribeInstanceInformation`, like EC2's describes, has no resource-level
permissions. Session ids of an assumed role begin with the role session name,
so AWS's `session/${aws:userid}-*` resource would never match; the tag Session
Manager puts on each session carries the caller instead.

#### The checklist: from an empty account to the first deploy

In order. Every step is once; rerunning a script is how a later change to it
lands.

1. **AWS account.** Sign up on the **Free plan**. Give the root user MFA and
   no access keys. Turn on **IAM Identity Center** in `us-east-1` with one
   user and the `AdministratorAccess` permission set, then on the laptop
   `aws configure sso` and `aws sso login`: the CLI signs in with short-lived
   credentials and no access key is ever created. Install the Session Manager
   plugin (`brew install --cask session-manager-plugin`, or AWS's package).
2. **Provision.** Create or import an EC2 key pair for the `ubuntu` user
   (`kithena-operator`), then `deploy/aws/provision.sh --vercel-team <team
slug> --budget-email <you> --key-name kithena-operator` and read the plan it
   prints; then the same with `--apply`. It makes, in this order: the security
   group (no inbound rule at all); the three buckets; the `kithena-vm` role
   (with `AmazonSSMManagedInstanceCore`) and instance profile; the instance (Canonical's
   Ubuntu 24.04 amd64 AMI through the SSM parameter, 30 GB gp3 encrypted,
   IMDSv2 only with hop limit 2, the instance profile, termination
   protection, `InstanceInitiatedShutdownBehavior=stop`, a public IPv4
   released while stopped); the Vercel and GitHub OIDC providers with the
   wake role and the deploy role; and a $50 monthly budget alerting at $1, $10 and $50 of usage
   before credits. Add `--start-hour 8 --stop-hour 20 --timezone <tz>` for an
   EventBridge Scheduler pair that starts it on weekday mornings and stops it
   nightly. Keep what it prints under "settings". Wait for
   `aws ssm describe-instance-information` to list the instance `Online`.
3. **The deploy key.** One ed25519 key pair, generated locally and never on
   the VM: `ssh-keygen -t ed25519 -N '' -C kithena-deploy -f kithena-deploy`.
   The private half, `kithena-deploy`, becomes the `VM_DEPLOY_SSH_KEY`
   environment secret in both `staging` and `production`; the public half goes
   to the bootstrap. Delete both files once they are stored.
4. **Bootstrap**, over SSH through Session Manager — port 22 is never opened:
   ```bash
   ssh -o ProxyCommand='aws ssm start-session --target %h --document-name AWS-StartSSHSession --parameters portNumber=%p' \
     -i kithena-operator.pem ubuntu@<instance id> \
     "sudo DEPLOY_SSH_PUBLIC_KEY='$(cat kithena-deploy.pub)' IDLE_STOP_MINUTES=30 bash -s" \
     < deploy/vm/bootstrap.sh
   ```
   It makes sure the SSM agent is running, installs Docker and Compose,
   unattended upgrades with a 04:30 reboot, 4 GB swap (swappiness 10), then
   SSH key-only with root login off, ufw (nothing inbound at all), the
   `deploy` user with that public key, the backup timer and the idle stop.
   Check `ssh deploy@<instance id>` through the same ProxyCommand with the
   deploy key works. The end state is **zero inbound rules** on the security
   group; if `--operator-ip` ever opened 22 as a fallback, close it:
   `provision.sh … --close-ssh --apply`. Nothing reaches the VM except
   through Session Manager (which dials out) and nothing is served except
   through the tunnel. Backups need nothing more: `backup.sh` finds its
   bucket from the instance and writes with its role. An instance
   bootstrapped before SSM keeps its old VPN client until removed by hand
   (`sudo tailscale logout && sudo apt-get purge -y tailscale`).
5. **Cloudflare Tunnel.** Zero Trust → Networks → Tunnels → Create
   (`cloudflared`), one per environment (`kithena-production`, and
   `kithena-staging` if wanted). Copy the token. Public hostnames, in this
   order:
   - `api.kithena.com`, path `^/v1/exports/files/` → `http://people:4001`
   - `api.kithena.com`, path `^/scim/v2/` → `http://people:4001` (SCIM,
     PEO-072)
   - `api.kithena.com` (no path) → `http://router:4000`

   (Staging: `api.staging.kithena.com`.) Cloudflare adds the DNS record.

6. **Vercel project for the People remote**, staging and production: Framework
   **Other**, Root Directory **empty**, no build command. **Do not connect the
   Git repository**: a Git build is unsigned. Add a custom domain to each. Ids
   go in `VERCEL_PROJECT_ID_PEOPLE_REMOTE_*`.
7. **Waking.** On the tenant app's Vercel project, enable OIDC (Settings →
   Security → Secure backend access, team issuer mode).
8. **An Ed25519 key pair per environment**, private half to the environment
   secret, public half to the repository variable:
   ```bash
   node -e "const k=require('node:crypto').generateKeyPairSync('ed25519');
   console.log('private', k.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'));
   console.log('public ', k.publicKey.export({format:'der',type:'spki'}).toString('base64'))"
   ```
9. **GitHub.** The environment secrets and repository variables below —
   `PEOPLE_ENV` with the bucket names `provision.sh` printed, and
   `VM_DEPLOY_SSH_KEY` in both environments, `WORKSPACE_INSTANCE_ID_PRODUCTION`,
   `WORKSPACE_INSTANCE_ID_STAGING`, `AWS_ROLE_ARN_PRODUCTION`,
   `AWS_DEPLOY_ROLE_ARN`, `AWS_REGION=us-east-1`, `VM_PLATFORM=linux/amd64`.
   The production deploy passes the first two and the region to the shell as
   `WORKSPACE_INSTANCE_ID`, `AWS_ROLE_ARN` and `AWS_REGION`.
10. **GHCR** — nothing to create: the first run publishes both packages and
    links them to the repository. Optionally set each package public
    (Package settings → Change visibility).
11. **Deploy.** Run the production workflow. Then open an import and an export
    on the People pages (the upload proves CORS and the role's `PutObject`;
    the export proves the exports bucket), leave it alone for 45 minutes,
    check `journalctl -u kithena-idle-stop` said `stop:`, the console says
    stopped and `aws s3 ls s3://kithena-<account>-backups/production/` has
    today's dump; open `/people` and watch it wake.

**Leaving the Free plan.** Before the six months or the credits end, upgrade
the account to the Paid plan in the billing console: nothing is recreated, the
same instance keeps running, the buckets stay, and the budget alerts start
meaning real money. A Free plan account that is not upgraded is closed when
the plan ends, and its resources — the buckets and the backups in them
included — go with it.

#### The bill of materials

| Piece                                               | Service, plan                                     | Limits that matter here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| People, router, Redpanda, Temporal, OpenFGA, Valkey | **One EC2 `c7i-flex.large`**, `us-east-1` (above) | ~$11 a month stopped when idle, paid from Free-plan credits. 30 GB of disk holds the images, the volumes and the swapfile; People's image is ~520 MB. Staging does not fit beside production (see "Memory budget").                                                                                                                                                                                                                                                                                                                                                       |
| Uploads, exports, reports, backups                  | **Amazon S3**, three buckets                      | Cents a month; SSE-S3, private, lifecycle rules as below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Public HTTPS for the router                         | **Cloudflare Tunnel** (Zero Trust Free)           | Free, no bandwidth charge; the VM opens no inbound port.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| People's database                                   | **The VM's Postgres**                             | Inside the instance's disk and memory; no separate bill. No point-in-time restore — see "Backups".                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Identity's database                                 | **Neon Free** (unchanged)                         | 100 CU-hours per project a month, 0.5 GB storage, 5 GB egress; scale-to-zero after 5 minutes. Identity is request-driven and sleeps, so it sits well inside the hours.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Frontends, identity, messaging                      | **Vercel Hobby**                                  | 100 deployments a day — every PR run spends several, one per project. **No deployment protection on production or a custom domain** (the API refuses `ssoProtection` there), which is why the back-office's own check is its only door. Hobby is non-commercial use only: the first paying customer is the trigger for Pro.                                                                                                                                                                                                                                               |
| Email                                               | **Resend Free**                                   | 3,000 emails a month, 100 a day, one domain.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Images                                              | **GHCR**                                          | Container registry storage and bandwidth are currently free; the published Packages allowance on GitHub Free is 500 MB storage and 1 GB/month transfer for private packages, if that ever applies. Measured: People's image is ~520 MB uncompressed, most of it one layer that changes every commit; the router's per-commit layers are under 1 MB. Five versions of each are kept (`delete-package-versions`). Pulls by Actions are free. **Making both packages public** (the repository is public and the images hold no secret) takes them out of any quota for good. |
| CI                                                  | **GitHub Actions**, public repository             | Standard runners free.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Private access                                      | **AWS Systems Manager Session Manager**           | Free for EC2 instances. IAM decides who, CloudTrail records every session; no inbound port, no third-party account.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

#### Why Session Manager for deploys

The deploy has to reach the VM without the VM listening on the internet. The
SSM agent dials out, so SSH through `AWS-StartSSHSession` needs no open port,
and the job's right to open that tunnel is the same OIDC-assumed role that
wakes the instance: no extra account, no OAuth client, and every session in
CloudTrail. The one secret is the `deploy` SSH key, which alone opens nothing
without the role. The alternative, SSH through Cloudflare Access, would route
deploys through the `cloudflared` container that the deploy itself manages —
a broken stack would lock out the fix. The agent runs on the host, beside
Docker rather than inside it.

#### GitHub: environment secrets (Settings → Environments → `staging` / `production`)

Same names in both environments, different values.

| Secret                           | Holds                                                                                                                                    |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `VM_DEPLOY_SSH_KEY`              | The `deploy` user's ed25519 private key, OpenSSH format (checklist step 3). The same key in both environments while they share the VM.   |
| `CLOUDFLARE_TUNNEL_TOKEN`        | That environment's tunnel token (step 5).                                                                                                |
| `PEOPLE_API_TOKEN`               | The token the router sends People as `x-internal-token`. Written to both on every deploy, so the two cannot disagree. Random, 32+ bytes. |
| `PEOPLE_ENV`                     | Every other People setting, as a dotenv file (below). Written to `/etc/kithena/<env>/people.env`, 0600, on every deploy.                 |
| `PEOPLE_REMOTE_SSR_SIGNING_KEY`  | The Ed25519 private key, base64 PKCS#8 DER. Never put in Vercel.                                                                         |
| `TIMEOFF_API_TOKEN`              | The token the router sends Time Off as `x-internal-token`. Written to both on every deploy, as `PEOPLE_API_TOKEN` is. Random, 32+ bytes. |
| `TIMEOFF_ENV`                    | Every other Time Off setting, as a dotenv file ("Time Off's settings" below). Written to `/etc/kithena/<env>/timeoff.env`, 0600.         |
| `TIMEOFF_REMOTE_SSR_SIGNING_KEY` | The Time Off remote's Ed25519 private key, base64 PKCS#8 DER, its own pair. Never put in Vercel.                                         |

`PEOPLE_ENV` — one multi-line secret, so a setting People gains later (the
Kafka SASL/TLS settings, the uploads bucket) is a secret edit, not a workflow
change. What each does is in `.env.example`. `KAFKA_BROKERS`,
`TEMPORAL_ADDRESS`, `OPENFGA_URL`, `VALKEY_URL` and `PEOPLE_DATABASE_URL` are
**not** in it: they are the Compose network's addresses, set in
`compose.yaml`, and the database password is generated on the VM by
`deploy.sh` and never leaves it.

```dotenv
PEOPLE_SECRET_KEYS=k1:<base64 32 bytes>
IDENTITY_URL=https://identity.kithena.com
PEOPLE_IDENTITY_TOKEN=…
MESSAGING_URL=https://messaging.kithena.com
MESSAGING_PEOPLE_TOKEN=…
TENANT_APP_BASE=https://{slug}.app.kithena.com
PEOPLE_PUBLIC_URL=https://api.kithena.com
# Exports: S3, through the instance role. No endpoint, no keys.
PEOPLE_EXPORT_BUCKET=kithena-<account>-exports
PEOPLE_EXPORT_S3_REGION=us-east-1
PEOPLE_EXPORT_LINK_BASE=https://api.kithena.com/v1/exports/files
PEOPLE_EXPORT_ENCRYPTION_KEY=<base64 32 bytes>
PEOPLE_EXPORT_SIGNING_KEY=<base64 32 bytes>
# Uploads: S3, written by the browser with a presigned PUT People signs as the
# instance role.
PEOPLE_UPLOAD_BUCKET=kithena-<account>-uploads
PEOPLE_UPLOAD_S3_REGION=us-east-1
```

`PEOPLE_EXPORT_SSE` and `PEOPLE_UPLOAD_SSE` are left at their default,
`AES256`, which S3 honours. There is no `_S3_ENDPOINT` and no
`_ACCESS_KEY_ID`: unset, People talks to Amazon S3 and takes the instance
role from the default credential chain. `PEOPLE_UPLOAD_CORS_ORIGINS` is only
for `pnpm --filter @kithena/people upload-bucket`, which production does not
need — `provision.sh` sets the CORS. Leave the plain `S3_*` out.

Export links are People's own signed URLs, never the bucket's: People reads
the object and decrypts it on `GET /v1/exports/files/…`, which is why that one
path is routed through the tunnel and the bucket stays private. Nothing
presigns a GET.

#### Time Off's settings

Time Off runs on the VM beside People (TOF-050b), deployed exactly as People
is: its own image (`services/timeoff/Dockerfile`, `ghcr.io/<owner>/kithena-timeoff`),
`deploy.sh <env> timeoff <image>` after audit and before the router, and the
router's supergraph routing Time Off's fields to `http://timeoff:4002/graphql`.
`TIMEOFF_API_TOKEN` is an environment secret written to both the router's and
Time Off's env files on every deploy, the rest is the `TIMEOFF_ENV` secret
written to `timeoff.env`, and the Compose addresses and `svc_timeoff`'s
password (generated on the VM by `deploy.sh`, like People's) are in
`compose.yaml`. `deploy.sh` checks that Time Off answers `/healthz`, holds a
non-empty `TIMEOFF_API_TOKEN` and reaches `timeoff.member` as `svc_timeoff`.
The VM job refuses to run while `TIMEOFF_API_TOKEN` or `TIMEOFF_ENV` is
missing, as it does for People's two.

`TIMEOFF_ENV`, one multi-line secret, as `PEOPLE_ENV` is:

```dotenv
TIMEOFF_FEED_SECRET=<openssl rand -base64 32>
# Optional; unset, the store named "timeoff" is found or created.
# TIMEOFF_OPENFGA_STORE_ID=
# Kafka SASL/TLS, when Redpanda leaves the VM: the same KAFKA_* as PEOPLE_ENV.
```

Its outbox is relayed with every other module's on the VM: `relay-people`
tails `people.outbox`, `timeoff.outbox`, `documents.outbox`,
`recruiting.outbox`, `onboarding.outbox` and `performance.outbox`, one
Debezium source for the one database, from the moment each joined the list
(no snapshot, so nothing written earlier is replayed). The activity log, each
module's consumers and each module's webhooks read the topics.

| Setting                                                          | Holds                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIMEOFF_DATABASE_URL`                                           | `svc_timeoff`'s connection. Unset: the subgraph serves its schema, every field answers UNAVAILABLE, no REST, no consumer, no job. A Compose address, like People's.                                                                                                                                                       |
| `TIMEOFF_API_TOKEN`                                              | What the router sends Time Off as `x-internal-token` (`apps/gateway/config.yaml`), the pair's own secret. Falls back to `INTERNAL_API_TOKEN`; empty refuses every request. Random, 32+ bytes.                                                                                                                             |
| `TIMEOFF_FEED_SECRET`                                            | Signs calendar feed links, kiosk QR codes and integration consent states, and keys kiosk badges and PINs. Required in production (the process refuses to boot without it); rotating it revokes every subscribed feed and means setting every badge and PIN again. Random, 32+ bytes.                                      |
| `TIMEOFF_OPENFGA_STORE_ID`                                       | Time Off's own store on the shared `OPENFGA_URL`, never People's `OPENFGA_STORE_ID`. Unset: found by name (`timeoff`) or created. Without `OPENFGA_URL` nobody approves or is HR in Time Off.                                                                                                                             |
| `TIMEOFF_PUBLIC_URL`                                             | Where Time Off's public routes are reached: the calendar feed, the kiosks (through the web app's `/kiosk/<id>/api/*`) and a provider's redirect, `<url>/v1/timeoff/integrations/<provider>/callback`. Default `http://localhost:4002`; the tunnel must route `/v1/timeoff/` before any of them works outside development. |
| `TIMEOFF_INTEGRATION_KEY`                                        | Seals a provider's tokens before they are stored (AES-256-GCM). 32 random bytes, base64. No adapter stores one since Slack moved to Kithena's one Slack app.                                                                                                                                                              |
| `TIMEOFF_GOOGLE_SERVICE_ACCOUNT`                                 | The JSON key of the Google service account that writes to members' calendars through domain-wide delegation (TOF-110). Unset: Google Calendar says it needs credentials.                                                                                                                                                  |
| `TIMEOFF_MICROSOFT_CLIENT_ID`, `TIMEOFF_MICROSOFT_CLIENT_SECRET` | The multi-tenant Microsoft Entra app that writes to members' Outlook calendars through Graph (TOF-110). Unset: Outlook says it needs credentials.                                                                                                                                                                         |
| `SLACK_URL`, `SLACK_TIMEOFF_TOKEN`                               | Kithena's one Slack app, owned by `platform/slack` (TOF-111): where Time Off reaches the Slack service (`http://slack:4102` on the VM), and the secret the pair shares, which the Slack service also holds and sends back with each press. Unset: Slack says it needs credentials.                                        |

`OPENFGA_URL`, `KAFKA_BROKERS`, `VALKEY_URL` and `TEMPORAL_ADDRESS` are the
same Compose addresses People reads. Who is HR in Time Off is whoever the back
office names as its administrator (`identity.tenant.administrator_named` for
`module.timeoff`), so Time Off consumes identity's topic as well as People's.

#### Documents' settings

Documents (`services/documents`, DOC-028) deploys like Time Off: a container on
the VM (`documents`, 4003, `svc_documents`), the router's subgraph, and its
remote on Vercel. Every piece is skipped until its setting exists, so the
module can merge first and switch on later. In this order:

1. **The bucket.** An S3 bucket (`kithena-<account>-documents`) the instance
   role may read and write. `DOCUMENTS_BUCKET=… DOCUMENTS_CORS_ORIGINS=https://*.app.kithena.com pnpm --filter @kithena/documents bucket`
   sets its CORS (a presigned PUT and GET from the tenant app) and a one-day
   lifecycle on `incoming/` and `outgoing/`. The sealed documents themselves
   have no lifecycle rule: Documents deletes them.
2. **Environment secrets** in `production`: `DOCUMENTS_API_TOKEN` (the
   router–Documents pair, `openssl rand -hex 32`) and `DOCUMENTS_ENV`:

   ```bash
   DOCUMENTS_BUCKET=kithena-<account>-documents
   DOCUMENTS_S3_REGION=us-east-1
   # 32 bytes, base64: what every stored file is sealed with. Lose it and the
   # files are unreadable. This secret is the copy every deploy restores
   # (backup.sh saves the database, not the .env files): never regenerate it
   # once a file is stored, and keep a spare from the VM (below).
   DOCUMENTS_ENCRYPTION_KEY=<openssl rand -base64 32>
   ```

   Without `DOCUMENTS_API_TOKEN` the deploy says so and skips Documents; the
   router is given a throwaway value it needs to start. Once it is set, run the
   production workflow with `targets: documents` to deploy the container.

3. **The remote**: a Vercel Hobby project for `apps/web/documents` with its
   custom domain, the secret `DOCUMENTS_REMOTE_SSR_SIGNING_KEY`, and the
   variables `VERCEL_PROJECT_ID_DOCUMENTS_REMOTE_PRODUCTION`,
   `DOCUMENTS_REMOTE_URL_PRODUCTION` and `DOCUMENTS_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`,
   as Time Off's three.
4. **Outside signers**: the tunnel routes `/v1/documents/sign/*` on the API
   host to `http://documents:4003`, the shell's Vercel project gets
   `DOCUMENTS_PUBLIC_URL` (that host), and `MESSAGING_DOCUMENTS_TOKEN` goes into
   both `DOCUMENTS_ENV` and messaging's settings so the link and its code are
   emailed. Without it, colleagues still sign with their login. Time Off's
   notices work the same way with their own pair: the environment secret
   `MESSAGING_TIMEOFF_TOKEN`, which the deploy writes into Time Off's settings
   with `MESSAGING_URL`, and the same value in messaging's settings.
5. **Selling it**: `module.documents` in `KITHENA_ENTITLEMENTS_PRODUCTION`, or
   switched on per company in the back office, which names its administrator.
6. **The assistant** (DOC-052): the environment secret
   `ASSISTANT_DOCUMENTS_TOKEN` (`openssl rand -hex 32`), the assistant–Documents
   pair; the deploy writes it into both `assistant.env` and `documents.env`,
   and `DOCUMENTS_URL` is in the assistant's compose settings. Unset, the
   assistant treats Documents as absent.
7. **Reading with a model**: nothing to add. The deploy writes the assistant's
   own `ASSISTANT_API_KEY` into `documents.env` too; `ASSISTANT_VISION_MODEL`
   in `DOCUMENTS_ENV` picks the model that reads scans and photos. Unset,
   Documents says its reading is not set up and every screen works without it.

Documents is not on staging.

#### Recruiting's settings

Recruiting (`services/recruiting`, REC-005) deploys as Documents does: a
container on the VM (`recruiting`, 4005, `svc_recruiting`), the router's
subgraph, and its remote on Vercel; and beside them Kithena Jobs
(`apps/jobs`, `jobs.kithena.com`), the public job site. Every piece is skipped
until its setting exists. In this order:

1. **The bucket.** An S3 bucket (`kithena-<account>-recruiting`) the instance
   role may read and write, for CVs and signed contracts, sealed by the service.
2. **Environment secrets** in `production`: `RECRUITING_API_TOKEN` (the
   router–Recruiting pair, `openssl rand -hex 32`) and `RECRUITING_ENV`:

   ```bash
   RECRUITING_BUCKET=kithena-<account>-recruiting
   # 32 bytes, base64: what every stored file is sealed with. As Documents'
   # key: this secret is the copy, never regenerate it once a file is stored.
   RECRUITING_ENCRYPTION_KEY=<openssl rand -base64 32>
   ```

   GitHub never shows a secret again, so the spare comes from the VM after the
   first deploy, into the password manager:

   ```bash
   aws ssm start-session --target <instance id>
   sudo grep ENCRYPTION_KEY /etc/kithena/production/recruiting.env /etc/kithena/production/documents.env
   ```

   The deploy writes `JOBS_ORIGIN=https://jobs.kithena.com` beside them: the
   links in candidates' emails, and the one origin the public routes answer
   from a browser. `MESSAGING_RECRUITING_TOKEN`, the Recruiting–messaging pair,
   goes into both this and messaging's settings so candidates are emailed
   (their codes, links and correspondence); without it nothing is sent.

   Replies come back by email (PRD §12.7) once Resend receives mail for a
   domain: the repository variable `INBOUND_DOMAIN` names it for Recruiting,
   which gives each candidate's thread the reply-to
   `<company>.<token>@<INBOUND_DOMAIN>`. Messaging needs the same
   `INBOUND_DOMAIN`, `RECRUITING_URL=https://api.kithena.com` and
   `RESEND_WEBHOOK_SECRET`, with a Resend webhook for `email.received` (and
   the delivery events) on `https://messaging.kithena.com/api/webhooks/resend`.
   It fetches the text, and posts it to Recruiting's
   `/v1/recruiting/public/<company>/replies` under the pair's token. Without
   the domain, replies go to the company's own reply address.

   A company's own domain for its careers page (REC-136,
   `careers.acme.com` serving `jobs.kithena.com/acme`) is added to Kithena
   Jobs' Vercel project through Vercel's API. Create an access token scoped
   to the team (Account Settings, Tokens) and store it as the `production`
   secret `VERCEL_DOMAINS_TOKEN`; the deploy writes it into `recruiting.env`
   with `JOBS_VERCEL_PROJECT_ID` (from `VERCEL_PROJECT_ID_JOBS_PRODUCTION`)
   and the team id. Without it the setting is not offered. Hobby allows 50
   domains a project and `jobs.kithena.com` is one, so 49 companies can have
   their own (`DOMAIN_CEILING` in `services/recruiting/src/domain/careers`);
   the 50th is told they are all taken. Pro lifts the cap. The company adds
   the records the setting shows (a CNAME to `cname.vercel-dns.com`, or an
   A record for a whole domain, plus Vercel's TXT proof when it asks for
   one) and presses Check; once verified, Kithena Jobs' proxy serves its page
   on that host and Recruiting answers the browser from it.

   Members connect their own calendar and Zoom (REC-135) through OAuth apps
   Kithena registers once. Every app's one redirect address is
   `https://api.kithena.com/v1/recruiting/public/calendar-callback` (under the
   tunnel's `/v1/recruiting/public/*` rule already); `CALENDAR_REDIRECT_URI`
   overrides it. Each pair goes in `RECRUITING_ENV`, and an app without its
   pair is not offered:

   - **Google**: nothing new. The deploy writes Time Off's
     `TIMEOFF_GOOGLE_SERVICE_ACCOUNT` into `recruiting.env` as
     `GOOGLE_SERVICE_ACCOUNT`, and Recruiting acts as each interviewer by
     domain-wide delegation with the same `calendar.events` scope. A company
     that allowed Kithena's service account in its Google admin console for
     Time Off has its interviewers' calendars, Meet links included, here too,
     with nothing to connect. Busy times are read from the events themselves,
     so no second scope is needed. A per-member Google OAuth client
     (`GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`) stays
     possible for Gmail accounts outside a Workspace, and is not needed for
     launch.
   - **Meet calls, heard as they end.** An hour before a Meet interview,
     Recruiting subscribes to its call through Google Workspace Events
     (`google.workspace.meet.conference.v2.ended`), acting as the organiser
     with the same service account. Google publishes to the Pub/Sub topic
     `projects/kithena/topics/recruiting-meet-events`. Its push subscription
     `recruiting-meet-events-push` posts to
     `https://app.kithena.com/api/hooks/google-meet`, signed with an OIDC token
     for the account `meet-events-push@kithena.iam.gserviceaccount.com` and that
     audience. The shell passes the push to Recruiting's
     `/v1/recruiting/public/hooks/google-meet` through the tunnel, waking the VM
     if it sleeps (503 meanwhile, and Pub/Sub retries). Recruiting checks the
     token and completes the interview at once.

     Set up 2026-10-24 in the `kithena` project: the Pub/Sub, Workspace Events
     and Meet APIs are on; `meet-api-event-push@system.gserviceaccount.com` may
     publish to the topic; Pub/Sub's service agent may sign as the push
     account. The three values are in `deploy/vm/compose.yaml`
     (`MEET_EVENTS_TOPIC`, `MEET_PUSH_AUDIENCE`, `MEET_PUSH_ACCOUNT`). None is
     a secret.

     **Each company's Google Workspace admin** adds one scope to the
     delegation they gave Kithena for calendars: Admin console › Security ›
     Access and data control › API controls › Domain-wide delegation, client ID
     `107687808140156883320`. Add
     `https://www.googleapis.com/auth/meetings.space.readonly` beside
     `https://www.googleapis.com/auth/calendar.events`. Without it the calendar
     still works, and the scorecards go out at the booked end instead of the
     call's real one.

   - **Microsoft**: the same Entra app as Time Off's Outlook calendar
     (TOF-110): the deploy writes `TIMEOFF_MICROSOFT_CLIENT_ID` and
     `TIMEOFF_MICROSOFT_CLIENT_SECRET` into `recruiting.env` as
     `MICROSOFT_CALENDAR_CLIENT_ID` and `MICROSOFT_CALENDAR_CLIENT_SECRET`.
     The app carries Time Off's application permission and Recruiting's
     delegated ones (`Calendars.ReadWrite`, `offline_access`), and both
     redirect addresses. It is "Kithena" (client id
     `15ed9e35-3c99-49ef-9167-6ee4926de7a5`) in the `infokithena` tenant,
     publisher domain `kithena.com`; its client secret expires on
     2028-10-16.

     **Publisher verification is still to do, once Kithena is a registered
     company.** Until then the consent screen says "Unverified", and members
     cannot consent for themselves: a customer's admin approves Kithena once
     for their directory before interviewers can connect Outlook (Time Off
     already asks for admin consent). To finish it: sign in to Partner Center
     as `admin@kithena.com` (a member of the tenant; `info@kithena.com` is a
     personal account and cannot enrol), join the Microsoft AI Cloud Partner
     Program only, with the company's legal details and `info@kithena.com` as
     the contact, then put the Partner ID in the app's Branding & properties,
     "Add MPN ID".

   - **Zoom**: a General app on the Zoom Marketplace, user-managed, the
     scopes `meeting:write:meeting` and `meeting:delete:meeting`, published
     before members outside Kithena's own Zoom account can add it.
     `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`.

   A grant is sealed with `RECRUITING_ENCRYPTION_KEY`, so it needs that too.
   Slack has no call a candidate can join, so it has no adapter here; an
   interview's call is posted to its interviewers through the chat app.

   The chat app (REC-137) is Kithena's one Slack app, through `platform/slack`,
   with the pair's secret `SLACK_RECRUITING_TOKEN` (a random 32 bytes, hex)
   in GitHub's `production` environment; the deploy writes it into both
   `recruiting.env` and `slack.env`, and `TENANT_APP_BASE` beside it for the
   links. With it: each morning, yesterday's new applicants are posted to a
   job's channel (chosen on the job's Publishing tab, a channel Kithena was
   invited to), interviewers who still owe yesterday's scorecard are
   reminded, an approver of an offer or a requisition is asked with an
   Approve button (rejecting needs a reason, so it opens Kithena), and a
   booked interview's interviewers are told when and how to join. Approve is
   sealed with `RECRUITING_ENCRYPTION_KEY` and relayed to
   `/v1/recruiting/integrations/slack/relay`, which the tunnel never routes.

   Indeed (REC-131, REC-132) is off until the partner agreement is signed.
   Then, from Indeed's Partner Console, put in `RECRUITING_ENV`:
   `INDEED_CLIENT_ID` and `INDEED_CLIENT_SECRET` (Job Sync and disposition
   sync, client credentials), `INDEED_APPLY_TOKEN` (Indeed Apply's API
   token, sent with each posting) and `INDEED_APPLY_SECRET` (what Indeed
   Apply signs each application with). Indeed Apply posts to
   `https://api.kithena.com/v1/recruiting/public/indeed-apply`, and a job
   with a questionnaire has it asked as Indeed's screener questions, read
   from `.../public/<company>/board-questions/indeed/<jobId>`; both sit under
   the tunnel's public rule, and `INDEED_PUBLIC_URL` moves the base. With all
   four set, Indeed shows as a target on a job (after its careers page, whose
   URL Indeed checks) and Glassdoor lists what Indeed receives.
   The adapter was written from Indeed's public docs; check the Apply payload,
   the screener questions and the expire and disposition mutations against
   Indeed's sandbox before the production client goes in.

   Indeed accepts an ATS only once it is a company with paying clients:
   its Job Sync terms take "content from paid clients" only, none from a
   free trial, and nothing from an ATS "in Beta". The partner request
   (https://partners.indeed.com/?becomePartner) waits for that.

   AI features (PRD §22) read `ASSISTANT_BASE_URL`, `ASSISTANT_API_KEY` and
   `ASSISTANT_MODEL`. The deploy writes the assistant's own `ASSISTANT_API_KEY`
   into `recruiting.env`, as it does for Documents; the other two, if set, go
   in `RECRUITING_ENV`. Without a key
   every AI feature answers that it is off, whatever a company switched on.
   Pick a provider that does not train on what it is sent and processes in the
   EU where it offers to (§22.2).

3. **The remote**: a Vercel Hobby project for `apps/web/recruiting`, the
   secret `RECRUITING_REMOTE_SSR_SIGNING_KEY`, and the variables
   `VERCEL_PROJECT_ID_RECRUITING_REMOTE_PRODUCTION`,
   `RECRUITING_REMOTE_URL_PRODUCTION` and
   `RECRUITING_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`, as Documents' three.
4. **Kithena Jobs**: a Vercel Hobby project for `apps/jobs` on
   `jobs.kithena.com`, its id in `VERCEL_PROJECT_ID_JOBS_PRODUCTION`, and in
   the project `RECRUITING_PUBLIC_URL` and `NEXT_PUBLIC_RECRUITING_PUBLIC_URL`
   (the API host) and `JOBS_ORIGIN`. The tunnel routes
   `/v1/recruiting/public/*`, `/v1/recruiting/listings*` and
   `/v1/recruiting/companies/*` on the API host to `http://recruiting:4005`:
   the reads are already public, and the candidate's routes take their token
   in a header. `svc_jobs_reader` is the role those reads run as; `deploy.sh`
   gives it a login and it can read `recruiting_public` and nothing else.
5. **Selling it**: `module.recruiting` in `KITHENA_ENTITLEMENTS_PRODUCTION`, or
   per company in the back office.

Recruiting is not on staging.

#### Onboarding's settings

Onboarding (`services/onboarding`, ONB-001) deploys as Recruiting does: a
container (`onboarding`, 4006, `svc_onboarding`), the router's subgraph and its
remote, `onboarding.kithena.com`. No bucket. In order:

1. **Environment secrets** in `production`: `ONBOARDING_API_TOKEN` (the
   router–Onboarding pair) and `MESSAGING_ONBOARDING_TOKEN` (the
   Onboarding–messaging pair, in messaging's settings too) for the welcome
   email. Without the first the deploy skips Onboarding.
2. **The remote**: `VERCEL_PROJECT_ID_ONBOARDING_REMOTE_PRODUCTION`,
   `ONBOARDING_REMOTE_URL_PRODUCTION`, `ONBOARDING_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`
   and the secret `ONBOARDING_REMOTE_SSR_SIGNING_KEY`.
3. **The welcome page** is on Kithena Jobs: the tunnel routes
   `/v1/onboarding/welcome*` on the API host to `http://onboarding:4006`, and the
   Jobs project has `NEXT_PUBLIC_ONBOARDING_PUBLIC_URL` (the API host).
4. **Selling it**: `module.onboarding`.

Onboarding is not on staging.

#### Performance's settings

Performance (`services/performance`, PRF-001) deploys as Onboarding does: a
container (`performance`, 4007, `svc_performance`), the router's subgraph and
its remote, `performance.kithena.com`. Its cycle stream (`performanceLive`)
reaches the router over SSE, the first subgraph subscription. No bucket: a PDF
is drawn on request. In order:

1. **Environment secrets** in `production`: `PERFORMANCE_API_TOKEN` (the
   router–Performance pair), `MESSAGING_PERFORMANCE_TOKEN` (the
   Performance–messaging pair, in messaging's settings too) for its emails
   and session invitations, and `PERFORMANCE_WEBHOOK_KEY` (32 random bytes,
   base64), which every webhook endpoint's secret is derived from: unset, no
   endpoint can be added, and rotating it changes every endpoint's secret.
   `ASSISTANT_PERFORMANCE_TOKEN` (the assistant → Performance's
   `/internal/capabilities*`) and `SLACK_PERFORMANCE_TOKEN` (the Slack app →
   Performance's `/internal/chat/*`, and the key its buttons are sealed with:
   rotating it voids every button already sent) are the other two pairs.
   All five are set. Without the first the deploy skips Performance. Its AI features
   read the assistant's model key, `ASSISTANT_API_KEY`; unset, they are off.
2. **The remote**: `VERCEL_PROJECT_ID_PERFORMANCE_REMOTE_PRODUCTION`,
   `PERFORMANCE_REMOTE_URL_PRODUCTION`, `PERFORMANCE_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`
   and the secret `PERFORMANCE_REMOTE_SSR_SIGNING_KEY`.
3. **Selling it**: `module.performance`.

Performance is not on staging.

#### Payroll's settings

Payroll (`services/payroll`, PAY-051) deploys as Performance does: a container
(`payroll`, 4008, `svc_payroll`), the router's subgraph and its remote. No
bucket: an export is built on request and handed to the browser. It sends no
email. In order:

1. **Environment secrets** in `production`: `PAYROLL_API_TOKEN` (the
   router–Payroll pair; `openssl rand -hex 32`) and `PAYROLL_ENCRYPTION_KEY`
   (32 random bytes, base64: `openssl rand -base64 32`), which seals every
   bank account. Without the first the deploy skips Payroll. Without the
   second Payroll runs and keeps no bank account: the Payments sheet leaves
   the account column empty. Losing the key loses every account kept under
   it, so a spare goes in 1Password after the first deploy, as Documents'
   and Recruiting's did. `ASSISTANT_PAYROLL_TOKEN` (`openssl rand -hex 32`),
   the assistant–Payroll pair, is optional: with it the assistant answers
   the people who run payroll where a month stands and who needs a look
   (never an amount); without it the assistant treats Payroll as absent.
2. **The remote**: a Vercel project for `apps/web/payroll`, then
   `VERCEL_PROJECT_ID_PAYROLL_REMOTE_PRODUCTION`,
   `PAYROLL_REMOTE_URL_PRODUCTION`, `PAYROLL_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`
   and the secret `PAYROLL_REMOTE_SSR_SIGNING_KEY`.
3. **Selling it**: `module.payroll`, switched on per company in the
   back-office. Only its administrators, preparers and approvers then see it.

Until 1 and 2 are done a merge deploys everything else and warns that Payroll
was skipped; the router carries its subgraph either way and answers a Payroll
question with an error nobody can reach, since no company has the module.

Payroll is not on staging.

#### Compensation's settings

Compensation (`services/compensation`, CMP-062) deploys as Payroll does: a
container (`compensation`, 4009, `svc_compensation`), the router's subgraph
and its remote. No bucket and no key of its own: an export is built on request
and handed to the browser, and it sends no email. In order:

1. **Environment secrets** in `production`: `COMPENSATION_API_TOKEN` (the
   router–Compensation pair; `openssl rand -hex 32`). Without it the deploy
   skips Compensation. `ASSISTANT_COMPENSATION_TOKEN` (`openssl rand -hex 32`),
   the assistant–Compensation pair, is optional: with it the assistant answers
   where a review cycle stands and who has not proposed (never an amount);
   without it the assistant treats Compensation as absent.
2. **The remote**: a Vercel project for `apps/web/compensation`, then
   `VERCEL_PROJECT_ID_COMPENSATION_REMOTE_PRODUCTION`,
   `COMPENSATION_REMOTE_URL_PRODUCTION`,
   `COMPENSATION_REMOTE_SSR_PUBLIC_KEY_PRODUCTION` and the secret
   `COMPENSATION_REMOTE_SSR_SIGNING_KEY`.
3. **Selling it**: `module.compensation`, switched on per company in the
   back-office. Who runs it is chosen in its settings; a manager sees their
   team's pay and an employee their own only where those settings say so.

Until 1 and 2 are done a merge deploys everything else and warns that
Compensation was skipped; the router carries its subgraph either way.

The container is limited to 192 MB on the VM, a guess to be measured after the
first deploy; the limits of everything on the VM already add up to more than
its 4 GB, so watch `docker stats` once it runs.

With Payroll in the same company, Payroll takes pay and awards from
Compensation's events and goes on accepting an amount entered there
(`docs/compensation-prd.md`, §10.1). With Performance, a finalized rating
arrives by event and sits beside each proposal.

Compensation is not on staging.

#### The assistant's settings

The assistant (`platform/assistant`, `docs/assistant-prd.md` §15) runs on the
VM beside Slack, deployed as Slack is: its own image
(`platform/assistant/Dockerfile`, `ghcr.io/<owner>/kithena-assistant`),
`deploy.sh <env> assistant <image>` after People and before Slack, a Compose
service at `http://assistant:4104`, and a `/health` check. No database, no
Kafka, nothing at rest. Slack asks it every question; it asks identity who is
asking and each module as that person, one secret per pair. Each pair's
secret is one environment secret the VM job writes into both ends on every
deploy, as `SLACK_PEOPLE_TOKEN` is, so the two cannot disagree. Every one is
optional: unset, that pair is refused, the module is left out of the answer
(or, for Slack's and the model's, every question is "The assistant isn't
available right now."), and the deploy warns rather than fails.

| Setting                                      | Written to                                          | Holds                                                                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SLACK_ASSISTANT_TOKEN`                      | `slack.env`, `assistant.env`                        | Slack → the assistant's `/internal/ask`. The token, not the body, says the channel. Random, 32+ bytes.                                                                      |
| `ASSISTANT_PEOPLE_TOKEN`                     | `people.env`, `assistant.env`                       | The assistant → People's `/internal/capabilities*`, and nothing else of People's. Random, 32+ bytes.                                                                        |
| `ASSISTANT_TIMEOFF_TOKEN`                    | `timeoff.env`, `assistant.env`                      | The assistant → Time Off's `/internal/capabilities*`, likewise.                                                                                                             |
| `ASSISTANT_IDENTITY_TOKEN`                   | identity's Vercel deploy (`--env`), `assistant.env` | The assistant → identity's `POST /api/internal/tenants/<id>/assistant/asker`. Identity has no fallback for it.                                                              |
| `ASSISTANT_API_TOKEN`                        | `router.env`, `assistant.env`                       | The router → the assistant's subgraph (`ask(question)`, the web's questions, AST-035) as `x-internal-token`. Random, 32+ bytes, unlike any other pair's.                    |
| `ASSISTANT_API_KEY`                          | `people.env`, `assistant.env`                       | The model's key (Groq by default), the one People's own words already use. `ASSISTANT_BASE_URL` and `ASSISTANT_MODEL` default as People's.                                  |
| `TENANT_APP_BASE_<ENV>`                      | `assistant.env` (`TENANT_APP_BASE`)                 | A repository variable, messaging's: where an answer's link goes, `https://{slug}.app.kithena.com`.                                                                          |
| `IDENTITY_URL`                               | `assistant.env`, by the VM job                      | Identity's public address, `https://identity.kithena.com` (staging's `identity.staging`): identity is on Vercel, so it differs by environment and is not a Compose address. |
| `PEOPLE_URL`, `TIMEOFF_URL`, `ASSISTANT_URL` | `compose.yaml`                                      | Compose addresses, the same in every environment; `ASSISTANT_URL` is Slack's.                                                                                               |

Identity's Vercel deploy also gets `KITHENA_ENTITLEMENTS` from
`KITHENA_ENTITLEMENTS_<ENV>`, the router's value, so a company with no modules
recorded holds the deployment's rather than none — without it the assistant
would tell that company it does not use People. `PEOPLE_IDENTITY_TOKEN` stays
a variable of identity's Vercel project, beside `IDENTITY_DATABASE_URL`, with
the same value as in `PEOPLE_ENV`.

The web asks through the router (AST-035): the supergraph routes `ask` to
`http://assistant:4104/graphql`, and the router sends the signed-in principal
with `ASSISTANT_API_TOKEN`, a support or view-as session included, which the
assistant forwards to each module unchanged. The router will not start with
an empty header value, so while the secret is unset the VM job writes a
throwaway into `router.env` and none into `assistant.env`: `ask` is refused
and nothing else changes. Set it with
`openssl rand -base64 32 | gh secret set ASSISTANT_API_TOKEN --env <env>`; the
next deploy that ships the router and the assistant picks it up.

#### GitHub: repository variables (Settings → Secrets and variables → Actions → Variables)

| Variable                                                                                  | Holds                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VM_PLATFORM`                                                                             | The VM's platform: `linux/amd64` (unset means this), which the EC2 `c7i-flex.large` is; `linux/arm64` only for a Graviton instance. Picks the native runner the images are built on; anything else fails the images job. |
| `WORKSPACE_INSTANCE_ID_PRODUCTION`, `AWS_ROLE_ARN_PRODUCTION`, `AWS_REGION`               | The EC2 instance id, the `kithena-workspace-wake` role and its region, all printed by `deploy/aws/provision.sh`. Passed to the shell, which then wakes the VM from the People pages. Any unset: waking is off.           |
| `WORKSPACE_INSTANCE_ID_STAGING`                                                           | The instance staging deploys to, which is production's while they share it. Both ids are also the SSH target: the deploy connects to `deploy@<id>` through Session Manager.                                              |
| `AWS_DEPLOY_ROLE_ARN`                                                                     | `kithena-deploy-wake`, the deploy role both deploys assume to start the VM, wait for its SSM agent and open the SSH tunnel. Required with `ROUTER_URL_*`.                                                                |
| `ROUTER_URL_STAGING`, `ROUTER_URL_PRODUCTION`                                             | `https://api.staging.kithena.com`, `https://api.kithena.com`. Unset: People and the router are skipped for that environment. Also the shell's `ROUTER_URL`.                                                              |
| `AUTH_TOKEN_AUDIENCE_STAGING`, `AUTH_TOKEN_AUDIENCE_PRODUCTION`                           | Exactly identity's `AUTH_TOKEN_AUDIENCE` in that environment (`kithena-router` locally). A mismatch refuses every token.                                                                                                 |
| `KITHENA_ENTITLEMENTS_STAGING`, `KITHENA_ENTITLEMENTS_PRODUCTION`                         | Exactly identity's `KITHENA_ENTITLEMENTS`, a JSON array, e.g. `["module.people"]`.                                                                                                                                       |
| `VERCEL_PROJECT_ID_PEOPLE_REMOTE_STAGING`, `VERCEL_PROJECT_ID_PEOPLE_REMOTE_PRODUCTION`   | The remote's Vercel project id (`prj_…`). Unset: the remote is skipped.                                                                                                                                                  |
| `PEOPLE_REMOTE_URL_STAGING`, `PEOPLE_REMOTE_URL_PRODUCTION`                               | The remote's custom domain, `https://…`, no trailing slash.                                                                                                                                                              |
| `PEOPLE_REMOTE_SSR_PUBLIC_KEY_STAGING`, `PEOPLE_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`         | The Ed25519 public key, base64 SPKI DER.                                                                                                                                                                                 |
| `VERCEL_PROJECT_ID_TIMEOFF_REMOTE_STAGING`, `VERCEL_PROJECT_ID_TIMEOFF_REMOTE_PRODUCTION` | The Time Off remote's Vercel project id (`prj_…`), a Hobby project like People's remote's. Unset: the remote is skipped with a warning.                                                                                  |
| `TIMEOFF_REMOTE_URL_STAGING`, `TIMEOFF_REMOTE_URL_PRODUCTION`                             | The Time Off remote's custom domain, `https://…`, no trailing slash. Passed to the shell as `TIMEOFF_REMOTE_URL`, and smoke-tested after each remote deploy. Unset: Time off is unavailable in the shell.                |
| `TIMEOFF_REMOTE_SSR_PUBLIC_KEY_STAGING`, `TIMEOFF_REMOTE_SSR_PUBLIC_KEY_PRODUCTION`       | The Time Off remote's Ed25519 public key, base64 SPKI DER. Passed to the shell as `TIMEOFF_REMOTE_SSR_PUBLIC_KEY`. Unset: its screens render in the browser only.                                                        |

The router's `AUTH_JWKS_URL` is identity's own domain and is written in the
workflow.

#### Backups and restore

`kithena-backup.timer` runs `backup.sh` at 03:30 UTC for every environment on
the VM:

- `<env>/<date>/people.dump` — `pg_dump -Fc` of People's database: every
  tenant's employee records, with its owner, grants, policies and Atlas's
  revision table.
- `<env>/<date>/postgres.sql.gz` — `pg_dumpall` of everything else: the roles,
  Temporal's workflows, OpenFGA's tuples.
- `<env>/<date>/topics.txt.gz` — every `kithena.*` topic, one record per line
  (`topic key value`, key and value base64; headers are not kept).

They go to `kithena-<account>-backups` through the instance role; no key is
stored on the VM. Retention is the bucket's 30-day lifecycle rule, and the
role cannot delete. `journalctl -u kithena-backup` has the
last run. Identity's data is not in it: it is Neon's, which keeps its own
history.

**There is no point-in-time restore for People's data.** The recovery point is
the last nightly dump: a disk lost at 03:00 loses almost a day of HR changes.
That is the price of one small instance and is acceptable while the founder
is the only user. It stops being acceptable with the first customer, and the
fix is the move in "Scaling later": RDS, which has point-in-time restore.
The move is a `pg_dump` from here and a `pg_restore` there, then
`PEOPLE_DATABASE_URL` pointed at the new host (as `svc_people`, the direct
endpoint rather than a pooler — People keeps a pool of its own and prepares
statements) and the workflow's migrate step pointed at it instead of the VM.

Restore, on the VM, as root. First the helper:

```bash
env=production; day=2026-09-24; p=kithena-$env
# The instance role, through IMDSv2; the bucket is provision.sh's name for it.
aws() { docker run --rm -i -e AWS_REGION=us-east-1 amazon/aws-cli:2.31.0 "$@"; }
bucket=kithena-<account>-backups

# People's database. Roles must exist: on a fresh volume, restore
# postgres.sql.gz (below) first, or run `deploy.sh $env migrate` once.
docker compose -p $p stop people
docker exec $p-postgres-1 psql -q -U kithena -d postgres \
  -c 'DROP DATABASE IF EXISTS kithena WITH (FORCE)' -c 'CREATE DATABASE kithena OWNER migrator'
aws s3 cp "s3://$bucket/$env/$day/people.dump" - \
  | docker exec -i $p-postgres-1 pg_restore -U kithena -d kithena --exit-on-error
docker compose -p $p start people

# The rest of the VM Postgres: roles, Temporal and OpenFGA.
docker compose -p $p stop people temporal openfga
aws s3 cp "s3://$bucket/$env/$day/postgres.sql.gz" - \
  | gunzip | docker exec -i $p-postgres-1 psql -q -U kithena -d postgres
# The topics: create them, then produce every record back.
aws s3 cp "s3://$bucket/$env/$day/topics.txt.gz" - | gunzip > /tmp/topics.txt
cut -d' ' -f1 /tmp/topics.txt | sort -u | xargs docker exec $p-redpanda-1 rpk topic create
docker exec -i $p-redpanda-1 rpk topic produce -f '%t %k{base64} %v{base64}\n' < /tmp/topics.txt
```

Then `deploy.sh` the current images again (or re-run the workflow) to bring
everything back up. All three were exercised locally: People's database
wiped and restored from the dump with its rows, its 43 revisions, `migrator`
as owner and FORCE'd RLS on all 30 tables, then People healthy on it and
`deploy.sh migrate` a no-op; the rest restored into an empty Postgres with
OpenFGA's store and Temporal's namespaces intact; and records round-tripped
through the line format.

**Postgres 17 to 18.** 18 cannot open a 17 data directory, so `compose.yaml`
gives it a new volume, `postgres18` (mounted at `/var/lib/postgresql`, where
18's image keeps `18/docker`), and the first `deploy.sh` of any service on a
VM whose `postgres` volume still holds a 17 cluster moves the data before
anything starts: `backup.sh <env>` to S3 (the upgrade stops, having changed
nothing, if that fails), every other service stopped, `pg_dumpall` of the old
cluster to `/etc/kithena/<env>/`, 18 started on the new volume, the dump
restored, the roles with their password hashes and the row count of every
table compared side by side, and only then a marker written on the new volume
and the stopped services started again. The marker makes every later deploy a
no-op; a run that failed part way leaves no marker, and the next one discards
the half-made volume and starts over. The old volume is never removed:
`docker volume rm kithena-<env>_postgres` once 18 has run long enough to
trust. A retry always dumps from 17 on the old volume, never from the
half-restored 18. Rehearsed locally against a 17 volume holding People's
migrated schema, roles and rows: a failed backup changed nothing, a restore cut
short left 18 stopped and unmarked, the retry restored everything with every
password login working, and a second run did nothing.

#### Scaling later

Everything above is a set of containers, S3 buckets and URLs, so each move is a
host or a setting, not a rewrite.

| Move                                                          | When                                                                                                                                                     | What changes                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `c7i-flex.large` → `m7i-flex.large` (8 GB), then `m7i.xlarge` | People's peak nears its 768 MB, the swap is being used, or staging is wanted beside production                                                           | Stop, change the instance type, start (the volume, role and instance id stay), then raise the limits in `compose.yaml`.                                                                                                                                                                          |
| People and router → ECS on Fargate                            | A second instance is needed (availability, or load one VM cannot carry), or a customer asks for an SLA                                                   | Same images (from GHCR, or pushed to ECR); `compose.yaml`'s environment becomes the task definition, the `kithena-vm` policy becomes the task role, the tunnel becomes an ALB. The buckets do not move. Waking and idle-stop go away.                                                            |
| Redpanda → Amazon MSK or Redpanda Cloud                       | Real event volume, or People running more than one replica                                                                                               | `KAFKA_BROKERS` and the SASL/TLS settings in `PEOPLE_ENV`, the `redpanda` service deleted.                                                                                                                                                                                                       |
| Temporal → Temporal Cloud                                     | Long-running workflows start to matter to customers, or auto-setup's single binary becomes the thing that pages                                          | `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, mTLS settings; the `temporal` service deleted.                                                                                                                                                                                                         |
| People's database: VM Postgres → Amazon RDS for PostgreSQL    | The first customer (for point-in-time restore), or data or load the VM's disk and memory cannot carry                                                    | `pg_dump` here, `pg_restore` there; `PEOPLE_DATABASE_URL` in `PEOPLE_ENV` (and out of `compose.yaml`); the migrate step pointed at the new host.                                                                                                                                                 |
| Valkey → ElastiCache                                          | Export queue durability matters beyond one disk                                                                                                          | `VALKEY_URL`.                                                                                                                                                                                                                                                                                    |
| OpenFGA → a managed OpenFGA                                   | Tuple volume or availability outgrows one container                                                                                                      | `OPENFGA_URL`, `OPENFGA_STORE_ID` and credentials.                                                                                                                                                                                                                                               |
| `us-east-1` → an EU region (`eu-central-1` or `eu-west-1`)    | **Before the first real customer's data.** Employee records of EU staff belong in the EU for GDPR, and moving is cheap only while nothing real is stored | `provision.sh --region eu-…` makes a new instance and new buckets beside the old; restore the last backup there, point `PEOPLE_ENV`'s regions and bucket names and the wake variables at the new ones, deploy, then delete the old. Move Neon's project to the matching region at the same time. |
| Identity's database: Neon Free → Launch/Scale                 | 0.5 GB of data, the CU-hour ceiling, or the first customer                                                                                               | The plan. Same connection string.                                                                                                                                                                                                                                                                |
| Vercel Hobby → Pro                                            | The first paying customer (Hobby is non-commercial), or production needs deployment protection                                                           | The plan.                                                                                                                                                                                                                                                                                        |

#### Kafka: SASL and TLS

People and identity build their Kafka client from one helper,
`kafkaConfigFrom` in `packages/db-kit/src/kafka.ts`, so a broker that needs
credentials works for every consumer or for none. A broker on a private
network needs only `KAFKA_BROKERS`; a managed Redpanda needs SASL/SCRAM and
TLS as well:

| Setting                                      | Holds                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `KAFKA_BROKERS`                              | Comma-separated `host:port`. Unset: nothing consumes.                                                                           |
| `KAFKA_SASL_MECHANISM`                       | `scram-sha-256` or `scram-sha-512`, as the cluster's user was created.                                                          |
| `KAFKA_SASL_USERNAME`, `KAFKA_SASL_PASSWORD` | The SCRAM user. A secret; never logged (kafkajs logs the broker only, and the password is not enumerable on the config object). |
| `KAFKA_TLS`                                  | `true` or `false`. Unset: on when SASL is set, off otherwise.                                                                   |
| `KAFKA_TLS_CA`                               | Optional PEM bundle for a broker with a private CA. Implies TLS. Certificate checks cannot be turned off.                       |

The three SASL settings go together or not at all. Half of them, an unknown
mechanism, an unreadable `KAFKA_TLS` or a `KAFKA_TLS_CA` that is not PEM stops
the process at boot rather than connecting without the credentials it was
meant to have; with `NODE_ENV=production`, SASL with `KAFKA_TLS=false` does as
well. The error names the setting, never its value.

#### Not covered here

- **Identity's consumer of People's events.** The relays publish both
  outboxes, but identity runs as Vercel functions and nothing there consumes
  `kithena.people.v1` (a person's access ending, their identity facts), so
  those do not yet reach identity in production.

### Object storage

Everything People stores, and the VM's backups, is in Amazon S3: three
private buckets in the instance's region, made by `deploy/aws/provision.sh`.
People keeps two stores, each its own bucket and settings, because they are
different trust boundaries:

| Bucket                      | Written by                                     | Holds                                                                                | Variables                                                         |
| --------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `kithena-<account>-uploads` | the browser, with a presigned PUT People signs | an import's file, for its import (≤ 24 h)                                            | `PEOPLE_UPLOAD_BUCKET`, `PEOPLE_UPLOAD_S3_*`, `PEOPLE_UPLOAD_SSE` |
| `kithena-<account>-exports` | People only                                    | export files, import reports and dry-run reports, all sealed by People (AES-256-GCM) | `PEOPLE_EXPORT_BUCKET`, `PEOPLE_EXPORT_S3_*`, `PEOPLE_EXPORT_SSE` |
| `kithena-<account>-backups` | `backup.sh` only                               | `<env>/<date>/…` dumps                                                               | none: derived on the instance                                     |

`PEOPLE_<STORE>_S3_ENDPOINT`, `_REGION`, `_ACCESS_KEY_ID` and
`_SECRET_ACCESS_KEY` each fall back to the plain `S3_*`, which is how one local
object store serves both on a laptop. **In production only the region is
set**: no endpoint means Amazon S3 (virtual-hosted URLs), and no keys means the
SDK's default credential chain, which on the instance is the `kithena-vm` role
through IMDSv2. The two keys go together or not at all; half a pair stops
People at boot. Keys remain for a store that is not on this instance, such as
a laptop's SeaweedFS.

**Every bucket:** Block Public Access (all four settings), default encryption
SSE-S3 (`AES256`), Object Ownership `BucketOwnerEnforced` (ACLs off),
versioning off, a policy that denies any request not over TLS, and a
lifecycle rule that also aborts a multipart upload left unfinished for a day.

**Server-side encryption, per store: `PEOPLE_UPLOAD_SSE`, `PEOPLE_EXPORT_SSE`**
— `AES256` (the default) or `none`. `AES256` asks for SSE-S3 on every write
(`x-amz-server-side-encryption: AES256`; for uploads it is signed into the
presigned PUT, so the browser must send it). S3 honours it, and the bucket's
default encryption would apply it anyway; asking makes an unencrypted write
impossible to sign. `none` sends no header, for a store that refuses it.

**Object keys, and the lifecycle rules that match them.** S3 lifecycle filters
are prefixes, not globs, so each key starts with how long it lives:

| Bucket  | Key                                                        | Written by                 | People deletes it                                                              | Lifecycle rule (backstop)  |
| ------- | ---------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------ | -------------------------- |
| uploads | `<tenant>/import/<upload id>`                              | the browser                | on commit, on the next upload, on a failed check, or after 24 h (hourly sweep) | whole bucket: 1 day        |
| exports | `exports/<tenant>/<export id>/<file>`                      | an export                  | after its link's 24 h (hourly sweep)                                           | prefix `exports/`: 2 days  |
| exports | `dry-runs/<tenant>/<upload id>/blocked-rows.csv`           | a dry run                  | after 24 h                                                                     | prefix `dry-runs/`: 2 days |
| exports | `imports/<tenant>/<checksum>/blocked-rows.csv`             | a commit                   | after 7 days, or at once on an erasure                                         | prefix `imports/`: 8 days  |
| exports | `shared/<tenant>/<export id>/<file>`                       | an export sent to somebody | after its 7 days (hourly sweep)                                                | prefix `shared/`: 8 days   |
| backups | `<env>/<date>/{people.dump,postgres.sql.gz,topics.txt.gz}` | `backup.sh`                | never (the role cannot delete)                                                 | whole bucket: 30 days      |

The sweep's own rule is `lifetimeOf` in
`services/people/src/application/export/object-store.ts`; the key builders are
`keyFor` (`export/job.ts`), `dryRunReportKey` (`screens/operations.ts`) and
`reportKey` (`import/commit.ts`).

**CORS, uploads only** — only the tenant app may PUT, only the headers the URL
signs, and nothing is exposed (People reads the object itself; the browser
needs no ETag). S3 allows one `*` in an origin and matches it as text, so
`https://*.app.kithena.com` is every tenant (and, since `*` spans dots, every
staging tenant too). A port cannot be a wildcard, so each local port is listed.

```json
[
  {
    "AllowedOrigins": ["https://*.app.kithena.com", "https://*.staging.app.kithena.com"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type", "if-none-match", "x-amz-server-side-encryption"],
    "MaxAgeSeconds": 3600
  }
]
```

`pnpm --filter @kithena/people upload-bucket` sets the same CORS and the
one-day rule over the S3 API from People's own variables
(`PEOPLE_UPLOAD_BUCKET`, `PEOPLE_UPLOAD_S3_*`, `PEOPLE_UPLOAD_CORS_ORIGINS`);
`just dev` runs it against SeaweedFS, and it works against S3 with an
administrator's credentials. `services/people/src/infrastructure/upload-bucket.ts`
holds the rules.

**What the bucket enforces, and what People checks.** The presigned PUT signs
the key (chosen by People, under the tenant), `content-length` (exactly the
declared size, at most 100 MB), `content-type: application/octet-stream`,
`if-none-match: *` (written once) and, unless `PEOPLE_UPLOAD_SSE=none`,
`x-amz-server-side-encryption: AES256`, for five minutes. Signed with the
instance role's temporary credentials, the URL carries their session token
and stops working when either expires. It carries no checksum: AWS SDK v3
would otherwise presign a CRC32 of an empty body, which S3 refuses
(`BadDigest`); the client is built with `requestChecksumCalculation` and
`responseChecksumValidation` at `WHEN_REQUIRED`, and a unit test holds it.
People then reads the object back and checks its size and SHA-256 before
anything is parsed, and again at the dry run and the commit. PRD §14.2 has the
table.

#### Locally

`docker compose` runs one SeaweedFS at `http://localhost:9000`; `S3_*` in
`.env.example` point both stores at it, and `just dev` runs `upload-bucket`
for `PEOPLE_UPLOAD_BUCKET`, which creates it and sets its CORS
(`PEOPLE_UPLOAD_CORS_ORIGINS`) and lifecycle. SeaweedFS implements bucket CORS
and answers the preflight as S3 does — the allowed origin passes, another is
refused — so the local browser upload is held to the same rule as
production. Only the S3 API is used.

## Local

`just dev` brings up the whole compose stack. Tenants resolve at
`<company>.app.localhost`, which most browsers send to `127.0.0.1` without a
hosts entry. `TENANT_HOST_SUFFIX` in `.env.example` is already set to match.

### The local S3

Production stores objects in Amazon S3 (uploads, exports, backups). Locally
and in the
integration tests that is SeaweedFS, `weed mini`, pinned by digest in
`docker-compose.yml` and `packages/testing/src/containers.ts` — keep the two
the same. S3 is on `:9000` (`S3_ENDPOINT`), the admin UI on `:9001`, and the
buckets `kithena-dev` and `people-exports` are created on boot by `-bucket`.

It replaced MinIO in September 2026, when MinIO's images stopped being publicly
pullable. Each candidate was run against the same checks:

| Check                                                         | SeaweedFS 4.47       | RustFS 1.0.0               | Garage 2.4.1                          |
| ------------------------------------------------------------- | -------------------- | -------------------------- | ------------------------------------- |
| SigV4, wrong secret refused                                   | yes                  | yes                        | yes                                   |
| Several buckets                                               | yes, created on boot | yes                        | yes, after a layout and key bootstrap |
| SSE-S3 (`AES256`) stored and reported                         | yes, no key to set   | only with a master key set | accepted, not reported                |
| Presigned GET; tampered URL refused                           | yes                  | yes                        | yes                                   |
| Presigned PUT; a length other than the signed one refused     | yes                  | yes                        | yes                                   |
| Rejects a checksum that does not match the body, as S3 does   | yes                  | no                         | yes                                   |
| `PutBucketCors`; preflight allows the origin, refuses another | yes                  | yes                        | allows `*` to any origin              |
| 100 MB multipart round trip, checksum intact                  | yes                  | yes                        | no, CRC32 mismatch on read            |
| Ready from start                                              | ~3 s                 | ~5 s                       | needs a CLI bootstrap                 |
| linux/amd64 and linux/arm64                                   | yes                  | yes                        | yes                                   |
| Licence                                                       | Apache-2.0           | Apache-2.0                 | AGPL-3.0                              |

RustFS passed nearly as much, but it accepted a presigned PUT carrying a
checksum of the wrong body, which S3 refuses — a test against it would have
passed for an upload production rejects. That checksum is worth knowing about
for anyone presigning: AWS SDK v3 adds `x-amz-checksum-crc32` of an empty body
to a presigned `PutObject` unless the client is built with
`requestChecksumCalculation: 'WHEN_REQUIRED'`, and the browser's upload then
fails with `BadDigest`.
