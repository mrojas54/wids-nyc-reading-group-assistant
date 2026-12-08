# WiDS Member App

Next.js portal for the WiDS NYC AI Reading Group.

## Routes

| Route | What it does |
| --- | --- |
| `/` | Magic-link sign-in. Email field → Supabase sends a link → callback hands off to `/dashboard`. |
| `/dashboard` | Authenticated home. Light `card-hero` shows the next meeting (eyebrow → paper title → time/place/leader → RSVP buttons). When a prep meeting is open and the member hasn't submitted availability yet, a sage `hero-nudge` folds into the hero — tapping it routes to `/availability?meeting=<id>`. Once submitted, the nudge flips to a confirmed "Tap to change availability" state. A promoted Paper Pal card sits below the hero when the paper has a `paper_companions` row; legacy papers can fall back to `papers.companion_url`. The secondary stack ("Since you joined" stats + history) is demoted. Data path: `loadDashboard` in `lib/dashboard.ts` runs the queries and makes every show/hide decision; the page only lays out the cards. |
| `/me/rsvps` | "Manage your RSVPs" landing page for the `links.rsvpManage` footer token in transactional email. Auth-gated via proxy (`/me/*`); lists every upcoming `status='scheduled'` meeting (not just the dashboard hero's next one) with per-row `RsvpButtons`. Empty states cover: Auth session with no `members` row (`current_member_id` is NULL), and no upcoming meetings. Data path: `upcomingRsvps` in `lib/queries/member.ts`. |
| `/availability` | 30-day month-grid date picker (`MonthCalendar`). Without a query param, it uses the first `meetings.status='prep'` row ordered by `created_at DESC`, `type_priority DESC`, then `id DESC` (`newestPrepMeeting` in `lib/queries/meetings.ts`); the `type_priority` tie-break (migration `034`: `reading_group`, then `vibe_session`, then `admin`) deliberately prefers `reading_group` when bootstrap gave the rows the same timestamp. With `?meeting=<id>`, the id must be a positive integer for an existing prep meeting or the page 404s rather than silently falling back to another poll. Submitting replaces that member's rows for the meeting via the `replace_my_availability` RPC from migration `032` (one transaction; selected 6–9 PM ET windows; live as of 2026-08-15). When no prep poll is open, the page renders the shared `empty-state` "Sit tight." |
| `/papers` | Paper Pal inbox. Shows reading now, upcoming lead picks, member-proposed "want to lead" suggestions, and recently discussed papers. Signed-in roster members can propose catalog papers or volunteer for proposed meetings. See [../docs/paper-pal-portal.md](../docs/paper-pal-portal.md). |
| `/new` | Paper Pal synthesis upload page (`/new?paperId=<id>`). Gated by the `can_synthesize_paper_pal` RPC — only operator/admin or the paper's meeting leader sees the upload form. `NewPaperForm` uploads the PDF to the `papers-pdfs` bucket and POSTs `/functions/v1/analyze-paper`, streaming a 5-stage SSE progress flow. |
| `/papers/[id]` | Paper Pal reading page. If `paper_companions.payload` exists, renders the synthesized dashboard + assessment panel; else falls back to a static `web/content/papers/<id>.json` fixture; else shows a synthesize CTA (owner/leader) or read-only empty state; else 404s. No auth is required to read existing content — only synthesis is gated. Data path: `loadPaperPage` in `lib/paper-page.ts` picks the view; the page maps it to a component. |
| `/papers/[id]/present` | Presenter mode. Requires `paper_companions.payload`; derives slides from the synthesized companion and 404s when no payload exists. |
| `/admin/suggest` | Paper search/rank tool. Direct access and the API require an `operator` / `leader` / `admin` role. The dashboard's "Find a paper" prompt has an additional condition: it disappears once the next meeting has a paper. See [../docs/admin-suggest.md](../docs/admin-suggest.md). |
| `/admin/logs` | Operator event log over `command_log`. Requires the same leader-role gate as `/admin/suggest`, reads with the service-role client because the table is RLS-locked, and shows failures/warnings, filters, expandable context, and keyset "Load more" pagination. See [../docs/admin-logs.md](../docs/admin-logs.md). |

## UI conventions

- **Single CSS file:** all tokens and component classes live in [`app/globals.css`](app/globals.css). Sage-led palette (`--color-sage-*` for brand surfaces), warm paper neutrals (`--color-paper-*`), magenta accent (`--color-magenta-*`) used sparingly for the selected-state day-toggle, history badges, and the Companion eyebrow.
- **Tailwind v4 is CSS-first.** There is no `tailwind.config.*`; PostCSS loads Tailwind through [`@tailwindcss/postcss`](postcss.config.mjs), and `globals.css` starts with `@import 'tailwindcss'`. Keep custom theme tokens in the `@theme inline` block so generated utilities resolve to the runtime CSS variables defined later in `:root`.
- **Border-color compatibility is intentional.** Tailwind v4 changed the default border color to `currentcolor`; the base-layer shim in `globals.css` preserves the v3 visual default. Remove it only after adding explicit border color utilities anywhere that depended on the old default.
- **Mobile-first.** The `.shell` is `max-width: 480px` and member pages stack in one column. Operator surfaces (`/admin/logs`, `/admin/schedule`) are desktop-first with their own page-scoped stylesheet and collapse to one column under 960px; members never see them.
- **No icon library.** Inline 1.5-px-stroke SVG paths live in [`components/ui/Icon.tsx`](components/ui/Icon.tsx) (`arrowRight`, `check`, `calendar`, `clock`, `mapPin`, `external`, `chevronDown`, `chevronRight`, `chevronLeft`, `mail`).
- **Primitives compose by props.** `Button`, `Input`, `Banner` (with an `action` slot), `Badge`, `MeetingTypeBadge`, `Card`/`CardHeader`/`CardBody`/`CardFooter` and `Brandmark` (`variant="codex"` for operator chrome) live in [`components/ui/`](components/ui/). Pass `variant`/`tone`/`size`; don't restyle their chrome through `className`.
- **Design system source of truth:** the upstream Claude Design export (`wids-nyc-design-system`, `ui_kits/member-portal/v2/`). Key v2 classes added in the May 2026 redesign: `card-hero`, `hero-nudge`, `companion-card`, `section-h-soft`, `stats-v2`, `empty-state`, `skel`, `cal-stack` / `cal-month` / `cal-grid` / `day` / `cal-summary`.

## Local dev

1. Copy `.env.example` to `.env.local` and fill in values from Supabase project.
2. Run `nvm install && nvm use` to install/select Node from [`.nvmrc`](.nvmrc) (`24.23.0`; package metadata allows `^24.23.0 || ^26.13.1`).
3. `npm ci`
4. `npm run dev` — opens http://localhost:3000

## Contributing checks

CI installs from [`package-lock.json`](package-lock.json) with `npm ci`, audits
high-severity dependency issues across the full tree, then runs lint,
type-checking, and unit tests. Match those gates before web changes, and run
the production build for deployment-sensitive changes:

```sh
npm audit --audit-level=high
npm run lint
npm run typecheck
npm run test
npm run build
```

The temporary `--omit=dev` audit exemption (2026-07-27 → 2026-08-05) is gone:
`brace-expansion` 1.1.18 backported GHSA-mh99-v99m-4gvg, and the lockfile was
refreshed with `npm update`. If a transitive advisory looks stuck again,
check whether the lockfile is simply behind its own declared ranges before
concluding there is no upstream fix — plain `npm install` / `npm ci` will not
bump an already-satisfying pin.

**Dependabot** (`.github/dependabot.yml`) opens one weekly grouped PR for
`web/` minor/patch npm bumps (Monday 09:00 America/New_York). That turns
audit-driven CI breaks — e.g. the 2026-08-14 nanoid advisory — into scheduled
review instead of interrupting unrelated PRs. Majors stay ungrouped; `eslint`,
`typescript`, and `jsdom` majors are ignored until their revisit conditions in
that file are met. Python stays uv-locked (`uv lock --check`); there is no
Dependabot `pip` entry yet.

The `overrides` block pins transitive advisories (`protobufjs`, `sharp`, and
`postcss`). It also aliases `@next/eslint-plugin-next`'s `fast-glob` to
`tinyglobby`, which drops the fast-glob → micromatch → `braces@3.0.3` chain
(GHSA-vfj7-8cjw-p6xm has no patched `braces` release). The plugin only calls
`globSync(…, { onlyDirectories: true })`, and only when `settings.next.rootDir`
is set; `scripts/__tests__/eslint-glob-override.test.ts` guards both. Drop the
alias once the plugin stops depending on fast-glob. **`postcss` must stay a direct `devDependency` and the override
must read `"$postcss"`** (npm alias to that direct version), not a hard-coded
range. Dependabot only rewrites declared dependencies; a bare
`"postcss": "^8.x"` override is invisible to it, so the pin freezes while
advisories continue to land on the real package (seen 2026-09-11 before
`cc9d2c8`). Keep the direct dep + `$postcss` form whenever you touch overrides.

The scoped `@vercel/cli-config` → `zod: "$zod"` override replaces its fixed
Zod 4.1.11 dependency with the app's patched direct Zod release. Remove it
when the upstream package requires a patched version and the resolved graph
audits clean. Keep the scope on that package; do not downgrade Vercel Blob
to avoid the transitive advisory.

The app is intentionally forced onto Webpack for Next commands (`next dev --webpack`, `next build --webpack`). Vite is used by Vitest only
(`vitest.config.mts`; the `.mts` extension keeps the config real ESM without
setting `"type": "module"` on `package.json`), so Vite upgrades affect tests
rather than the production bundle.

## Mermaid rendering and upgrades

The portal uses Mermaid 12 with the WiDS `base` theme, explicit `layout: dagre`
and `look: classic`. Flowcharts retain their intrinsic dimensions; wide
figures scroll horizontally so labels stay readable on narrow screens.

The `chevrotain` → `lodash-es: 4.18.1` override addresses vulnerable parser
pins without downgrading Mermaid. Keep it scoped, and remove it only when the
resolved upstream graph audits clean without it. Check the installed graph
with `npm ls lodash-es chevrotain --all`; a manifest override alone does not
prove that a stale lockfile was refreshed.

For upgrades, run the portal gates above and inspect both desktop and narrow
browser views. Confirm labels, tier colors, arrows, and both ends of horizontal
scrolling. [The Mermaid 12 verification record](../docs/verification/mermaid-12.md)
contains the tested versions, RED/GREEN evidence, acceptance criteria and
remaining coverage limits. The upstream runtime floor is ES2024 / Safari
17.4+ / Node 22.12+; the recorded WebKit test is not certification of older
Safari releases or physical iPhones.

## Typed Supabase accessors

`createClient` in `lib/supabase/{server,browser,service}.ts` is constructed as
`createClient<Database>`. Any helper that takes that client **must** annotate
the parameter as `SupabaseClient<Database>` — a bare `SupabaseClient` defaults
the generic to `any` and silently discards schema checking at the function
boundary. Without the generic, `tsc --noEmit` accepted `.from("meetingz")`
(a table that does not exist) with zero errors.

Keep the generic on every accessor in:

- `lib/queries/` (`meetings.ts`, `member.ts`, `papers.ts`)
- `lib/logs.ts`
- `lib/paperpal/inbox.ts`
- `lib/suggest/orchestrator.ts`
- `lib/suggest/embedding-cache.ts`

What it catches today: unknown tables in `.from()`, unknown RPCs in `.rpc()`,
unknown columns in filters (`.eq` / `.gte` / `.order` / …), and unknown columns
inside a `.select("a, b, c")` string. That last case is reported **in the
result type** as `SelectQueryError<…> | null`, not at the call site — so it
only becomes a hard error when something consumes `data` in a type-checked
way.

### `lib/queries/` pattern

`lib/queries/` is split by subject: `meetings.ts` (the next and prep
meetings), `member.ts` (the signed-in member's own rows) and `papers.ts`
(catalog row and the Paper Pal gate), with shared pieces in `shared.ts`.
Callers import from `@/lib/queries`, which re-exports all of them.

Embedded selects land in a mapper parameter or an annotated local typed from
`Tables<"…">` `Pick` types (`PaperCompanionEmbed`,
`MeetingWithLeaderAndPaper`, `UpcomingMeetingRow`, and friends), never a
`.returns<T>()`. In postgrest-js 2.x `.returns<T>()` is a cast, so a
select-string typo compiles clean under it; the typed assignment is what turns
a renamed/dropped column into a real `tsc` error instead of a silent
`undefined` at runtime. The header of `lib/queries/index.ts` has the details.
Do not reintroduce `any` row-mappers or `as any[]` casts on those embeds;
they undo the generic.

### Runtime query failures vs empty data

Most dashboard accessors still return `null` / `[]` / `false` on failure so the
UI stays empty rather than throwing. Before #156 they also **dropped** the
PostgREST `error` field, so a permission failure or bad filter looked identical
to "no rows." They now call `logQueryError`, which writes one JSON line to the
server console:

```json
{"event":"query_failed","fn":"upcomingRsvps.meetings","message":"…","code":"…"}
```

`fn` is the accessor (and sub-query when there are two). This goes to **Vercel
function / `next dev` logs**, not `command_log` / `/admin/logs`. If a member
sees an empty dashboard, history, or `/me/rsvps` list that should have data,
search those logs for `event":"query_failed"` before assuming the roster is
empty.

**pgvector caveat** (`embedding-cache.ts`): `supabase gen types` maps the
`vector` column to `string` for both Row and Insert. Reads really are text
literals (`parseVector` decodes them); writes deliberately send `number[]`
and use a narrow cast because PostgREST accepts a JSON array and Postgres
casts server-side. Do not "fix" that by switching the write path to a string
without live-DB verification.

## Deployment

The portal is hosted on Vercel with the project's Root Directory set to `web/`. Authentication is handled by Supabase via magic-link sign-in. For the step-by-step first-time setup, see [DEPLOYMENT.md](DEPLOYMENT.md).

### Environment variables

| Name                              | Source                          | Notes                                                                                                                                       |
| --------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`        | Supabase project settings → API | Public; baked into client bundle.                                                                                                           |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`   | Supabase project settings → API | Public; safe to expose to browser — Supabase RLS enforces access control.                                                                 |
| `SUPABASE_SERVICE_ROLE_KEY`       | Supabase project settings → API | Secret; mark Sensitive in Vercel.                                                                                                           |
| `NEXT_PUBLIC_SITE_URL`            | Vercel deployment URL           | e.g. `https://wids-nyc.vercel.app`. Used to build magic-link callback URLs.                                                                 |
| `NEXT_PUBLIC_GITHUB_REPO`         | This repo                       | `mrojas54/wids-nyc-reading-group-assistant`. Used for the Colab "Open notebook" button on companion pages; if unset, the button is hidden.  |
| `SPECTER2_MODEL_BLOB_URL`         | Vercel Blob                     | Private Blob URL for `specter2_int8.onnx`. Required when `/admin/suggest` falls back to local WASM embeddings or runs cache warmup.          |
| `BLOB_READ_WRITE_TOKEN`           | Vercel Blob                     | Secret token read by `@vercel/blob` for private model fetches. Required with `SPECTER2_MODEL_BLOB_URL`; mark Sensitive in Vercel.            |
| `S2_API_KEY`                      | Semantic Scholar                | Optional. Read by `s2ApiKey()` in `lib/suggest/s2-client.ts` for the suggest, resolve-papers and backfill-embeddings routes. When unset or empty, they call S2 unauthenticated and log `s2_api_key_absent`; suggest falls back to WASM immediately on 429 rate limits. |

For the full suggest/SPECTER2 workflow, cache warmup, and troubleshooting guide,
see [../docs/admin-suggest.md](../docs/admin-suggest.md).

### Vercel project shape

- **Root Directory:** `web` (without this, Vercel won't find the Next.js app).
- **Framework preset:** Next.js (auto-detected when Root Directory is correct).
- **Deployment Protection:** Vercel Authentication on for Production until cutover. Removed in [member-app plan task 9.3](../docs/superpowers/plans/2026-05-03-wids-member-app.md#task-93-cycle-end-cutover) once members are ready to sign in.

### Node.js security updates

The [November 11, 2026 Node.js advisory](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases)
is addressed by 22.23.5, 24.22.3, and 26.13.1; the earlier
[October 21, 2026 advisory](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)
by 22.23.4, 24.22.1, and 26.12.1. Node 22 is no longer supported. Local
development and the primary CI job use `.nvmrc` (24.23.0); the CLI smoke job
independently tests the minimum permitted release. The package engine range
(`^24.23.0 || ^26.13.1`) allows only releases with both fixes within the 24
and 26 major lines and excludes unpatched releases and end-of-life
odd-numbered majors. Dependency versions remain locked.

[Vercel selects a major version and manages minor/patch updates](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).
Vercel offers 22.x, 24.x and 26.x. A `package.json` `engines.node` range
[overrides the dashboard's Node.js Version](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions#version-overrides-in-packagejson),
and Vercel builds on the newest major the range allows: with this range,
builds use 26.x even though the dashboard is set to 24.x (the build log
warns `Node.js Version "26.x" will be used instead`). `.nvmrc` does not
prove the deployed major or patch, so check which major each deployment
selected in its build log.

Before considering production remediated, record the deployment ID and
commit, inspect the selected major and build logs (`node -v`), and verify
the actual server runtime (`process.version` in server-side logs) meets
that major's patched floor. Build-time evidence alone does not establish
the function runtime. If the deployed runtime is older, arrange an approved
redeployment after Vercel makes the patched runtime available, then check
again. Merging to `main` triggers automatic production deployment; review
preview checks and obtain deployment approval before merging. Do not expose
a public diagnostic endpoint or log credentials to verify the version.

### Supabase auth callback

`<vercel-url>/auth/callback` must be in the Supabase project's allowed redirect URLs (Supabase dashboard → Authentication → URL Configuration). Without this, magic-link sign-in returns a 404 and the user is stuck on the callback page.

## Tests

- `npm test` — runs unit tests with vitest. Fast.
- **Parity test** (slow, ~30s; loads 113 MB ONNX from private Vercel Blob):

  Two env vars are required: `SPECTER2_MODEL_BLOB_URL` (the private blob URL) and
  `BLOB_READ_WRITE_TOKEN` (the Vercel Blob write token, stored in 1Password).
  Use `op run` to inject the token without it touching your shell history:

  ```sh
  nvm install && nvm use   # select the patched Node version from .nvmrc
  op run --env-file <(printf 'BLOB_READ_WRITE_TOKEN=op://Personal/4vsjnrbjyhlqju5mbtw2kcf3ba/credential\nSPECTER2_MODEL_BLOB_URL=https://dzoasz69j2a1a7lp.private.blob.vercel-storage.com/specter2/specter2_int8.onnx\nRUN_PARITY=1\n') -- \
    npm --prefix . test -- lib/suggest/__tests__/parity.test.ts
  ```

  Thresholds: median cos ≥ 0.99, min cos ≥ 0.93 across all fixtures in
  `scripts/specter2_parity_fixtures.json` (which must exist). They are defined
  once in `scripts/specter2_parity.py` (`INT8_PARITY`) and a Python unit test
  asserts the TS test carries the same numbers.

  **In CI this runs on a schedule, not per PR** — `.github/workflows/specter2-parity.yml`
  (Mondays, plus `workflow_dispatch`). It needs the same two values above as
  repository secrets (`SPECTER2_MODEL_BLOB_URL`, `BLOB_READ_WRITE_TOKEN`) and
  fails loudly, rather than skipping, when they are absent. The fixture file's
  schema is checked on every PR by `tests/specter2_parity_test.py`.

## Paper Pal local passage retrieval

[Supabase setup and commands](../docs/supabase-passage-search.md) cover the default
passage store, local embeddings, and hybrid-search CLI. The
[Turbopuffer integration](../docs/turbopuffer-local.md) is retained as an optional
backend. Member-facing discussion and understanding checks remain planned.
