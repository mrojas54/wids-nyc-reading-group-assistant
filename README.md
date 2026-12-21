# WiDS NYC AI Reading Group Assistant

This repo holds two parts. One part is a semi-autonomous workflow that runs the WiDS NYC AI reading group. The other part is a portal for the members.

**Repo:** https://github.com/mrojas54/wids-nyc-reading-group-assistant

_The text of this README uses Simplified Technical English (ASD-STE100)._

## Two surfaces

- **Operator:** Claude Code slash commands (`/wids-bootstrap`, `/wids-meeting-start`, and others) and scheduled background tasks. They control the cycle: the schedule, the paper selection, the packets, the calendar, and the email. Run them from this repo.
- **Member portal:** a Next.js web app in [web/](web/). Vercel hosts it. Members sign in with a magic link. In the portal, a member can:
  - send availability
  - RSVP
  - see the status
  - read the companion page for each paper

  The portal will replace the Google Form after the cut-over.

## Documentation

| Surface | Guide | Spec | Plan |
|---|---|---|---|
| Operator | — | [2026-05-03-wids-nyc-reading-group-design.md](docs/superpowers/specs/2026-05-03-wids-nyc-reading-group-design.md) | [2026-05-03-wids-nyc-reading-group-implementation.md](docs/superpowers/plans/2026-05-03-wids-nyc-reading-group-implementation.md) |
| Member portal | — | [2026-05-03-wids-member-app-design.md](docs/superpowers/specs/2026-05-03-wids-member-app-design.md) | [2026-05-03-wids-member-app.md](docs/superpowers/plans/2026-05-03-wids-member-app.md) |
| Paper Pal portal | [docs/paper-pal-portal.md](docs/paper-pal-portal.md) | [2026-05-17-paper-pal-design.md](docs/superpowers/specs/2026-05-17-paper-pal-design.md) | [2026-05-18-paper-pal-pr2-implementation.md](docs/superpowers/plans/2026-05-18-paper-pal-pr2-implementation.md) |
| Find-a-paper / suggest | [docs/admin-suggest.md](docs/admin-suggest.md) | [2026-05-06-wids-find-paper-suggest-design.md](docs/superpowers/specs/2026-05-06-wids-find-paper-suggest-design.md), [2026-06-07-arxiv-taxonomy-design.md](docs/superpowers/specs/2026-06-07-arxiv-taxonomy-design.md) | [2026-05-06-wids-find-paper-suggest-implementation.md](docs/superpowers/plans/2026-05-06-wids-find-paper-suggest-implementation.md), [2026-06-07-arxiv-taxonomy.md](docs/superpowers/plans/2026-06-07-arxiv-taxonomy.md) |
| Pre-meeting reminder email | [docs/pre-meeting-reminder-flow.md](docs/pre-meeting-reminder-flow.md) | [2026-06-18-pre-meeting-reminder-email-design.md](docs/superpowers/specs/2026-06-18-pre-meeting-reminder-email-design.md) | [2026-06-18-pre-meeting-reminder-email.md](docs/superpowers/plans/2026-06-18-pre-meeting-reminder-email.md) |
| Availability reminder / chase | [docs/availability-reminder-flow.md](docs/availability-reminder-flow.md), [scheduled_tasks/availability-chase.md](scheduled_tasks/availability-chase.md) | — | — |
| Welcome + add-member | [docs/welcome-availability-flow.md](docs/welcome-availability-flow.md) | — | — |
| Raw-MIME Gmail drafts (mark) | [docs/runbooks/gmail-raw-drafts.md](docs/runbooks/gmail-raw-drafts.md) | — | — |
| Zotero bibliography | [docs/runbooks/zotero-bibliography.md](docs/runbooks/zotero-bibliography.md) | [2026-05-05-wids-zotero-integration-design.md](docs/superpowers/specs/2026-05-05-wids-zotero-integration-design.md) | [2026-05-05-wids-zotero-integration.md](docs/superpowers/plans/2026-05-05-wids-zotero-integration.md) |
| Operator event log | [docs/admin-logs.md](docs/admin-logs.md) | — | — |
| Transactional emails | [docs/runbooks/transactional-emails.md](docs/runbooks/transactional-emails.md), [docs/runbooks/email-client-behavior.md](docs/runbooks/email-client-behavior.md) | [2026-06-12-email-quotes-design.md](docs/superpowers/specs/2026-06-12-email-quotes-design.md), [2026-06-18-pre-meeting-reminder-email-design.md](docs/superpowers/specs/2026-06-18-pre-meeting-reminder-email-design.md) | [2026-06-13-email-quotes.md](docs/superpowers/plans/2026-06-13-email-quotes.md), [2026-06-18-pre-meeting-reminder-email.md](docs/superpowers/plans/2026-06-18-pre-meeting-reminder-email.md) |
| New-paper announcement | [scheduled_tasks/new-paper-announcement.md](scheduled_tasks/new-paper-announcement.md) | [2026-07-13-reading-group-email-and-prerequisites-design.md](docs/superpowers/specs/2026-07-13-reading-group-email-and-prerequisites-design.md) | [2026-07-13-reading-group-email-and-prerequisites.md](docs/superpowers/plans/2026-07-13-reading-group-email-and-prerequisites.md) |
| Blackout periods | [docs/runbooks/blackout-periods.md](docs/runbooks/blackout-periods.md) | [2026-07-12-blackout-dates-design.md](docs/superpowers/specs/2026-07-12-blackout-dates-design.md) | [2026-07-12-blackout-dates.md](docs/superpowers/plans/2026-07-12-blackout-dates.md) |
| SPECTER2 fallback trade-offs | [docs/fallback-playground.html](docs/fallback-playground.html): an interactive page. Open it in a browser. It needs no build step. | — | — |

## Prerequisites (one-time operator setup)

Do these steps before you run `/wids-bootstrap`.

### 1. Supabase project

1. Sign up at https://supabase.com (free tier).
2. Make a new project. Write down the project URL and the `service_role` key.
3. Apply all the files in `migrations/` in numeric order. Use one of these two methods:
   - Paste each file into the Supabase SQL Editor.
   - Use the Supabase MCP `apply_migration` tool. Remove `BEGIN;` and `COMMIT;` first.

[migrations/README.md](migrations/README.md) tells what each migration does. It also tells about the `ensure_rls` event-trigger problem and gives the checklist to use after you apply a migration. On 2026-11-30, the live project had all migrations through `040`. The status column in that file gives the date when each migration went live.

### 2. Google Drive root folder

1. In your Drive, make a folder with the name `WiDS NYC AI Reading Group`.
2. In that folder, make a subfolder with the name `cycles`.
3. Write down the URL of the root folder. You must paste it during the bootstrap.

### 3. Claude Code MCPs

Set up these MCPs in your Claude Code settings:
- **Supabase MCP:** connects to the Postgres project. It needs the project URL and the `service_role` key.
- **Drive MCP:** makes cycle subfolders and uploads PDFs. Most users have it already.
- **Gmail MCP:** sends email and makes drafts. Most users have it already.
- **Calendar MCP:** makes Meet events and in-person events. Most users have it already.

#### Destructive SQL guard

This repo installs a Claude Code `PreToolUse` hook at [.claude/hooks/destructive-sql-guard.sh](.claude/hooks/destructive-sql-guard.sh). [.claude/settings.json](.claude/settings.json) connects the hook. The hook examines Bash commands and the MCP SQL calls that match `mcp__.*__execute_sql` or `mcp__.*__apply_migration`.

The guard stops these statements on the production tables `members`, `meetings`, `papers`, `availability`, and `command_log`:
- `DELETE`
- `TRUNCATE`
- `DROP TABLE`
- `DROP COLUMN`

The guard lets the statement run only after the operator confirms that exact statement. Use this safe procedure:

1. Paste the exact destructive SQL into the chat.
2. Run a `SELECT` preview. The preview must show the rows or objects that the statement will change.
3. Wait for a clear "yes" (`yes`, `confirm`, or `proceed`) for that exact command.
4. Run the destructive statement again.

A general statement such as "reset the cycle" or "I told members" is not sufficient. Claude Code must obey this section as the policy.

### 4. Custom skill

The operator must install a `reading-group-guide` skill. The make-guide command uses this skill. If the skill is not installed, `/wids-make-guide` stops.

### 5. Scheduled-tasks MCP

After you run `/wids-bootstrap`, register the scheduled task prompts with the scheduled-tasks MCP. The bootstrap gives these prompts. See [scheduled_tasks/README.md](scheduled_tasks/README.md).

Register these 7 active task prompts:

| Task | Schedule |
|---|---|
| `pre-meeting-reminder` | daily |
| `calendar-rsvp-sync` | daily |
| `meeting-auto-advance` | daily |
| `post-meeting-thanks` | daily |
| `availability-chase` | daily |
| `cycle-keep-alive` | weekly, Monday |
| `prune-paper-pdfs` | weekly, Sunday |

Keep `new-paper-announcement` as a prompt that the operator starts. Do not put it on a schedule.

Do not register `leader-nudge`. It is **deprecated**. The Paper Pal companion flow replaces it.

### 6. Vercel project

Do this step only when the member portal is ready to deploy.

1. Connect this GitHub repo to Vercel.
2. In the project settings, set the **Root Directory** to `web`.
3. Add these environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SITE_URL`
   - `NEXT_PUBLIC_GITHUB_REPO=mrojas54/wids-nyc-reading-group-assistant`
4. For the SPECTER2 fallback in `/admin/suggest`, also add `SPECTER2_MODEL_BLOB_URL` and `BLOB_READ_WRITE_TOKEN` from Vercel Blob.
5. In Supabase, go to Authentication → URL Configuration. Add `<vercel-url>/auth/callback` to the list of allowed redirects.

Note: `S2_API_KEY` is optional. If it has no value, the suggest feature calls Semantic Scholar without authentication. When Semantic Scholar sets a rate limit, the feature uses the WASM fallback.

For all the deployment notes, see [web/README.md](web/README.md).

### 7. Custom SMTP for magic-link auth

The built-in SMTP of Supabase sends a maximum of about 2 emails each hour. When many members sign in at the same time, this limit stops some of them. Before the member portal goes live, set up **Resend** as a custom SMTP provider. Use a domain that you registered at Cloudflare.

For the procedure, see the runbook: [`docs/runbooks/smtp-auth-setup.md`](docs/runbooks/smtp-auth-setup.md)

The `.org` domain costs about $10 each year. The free tier of Resend (3,000 emails each month, 100 each day) is sufficient for this group.

## Running

When you complete the prerequisites, run `/wids-bootstrap` in Claude Code from this directory.

## Operator handbook

### Your tasks in each cycle (about 5 commands in 4 weeks)

1. **Week 4** (after the last reading group): run `/wids-meeting-start admin`. This command starts the planning and sends Form 1.
2. **Week 5** (continuous): from time to time, export the Form 1 responses CSV from Google Forms. Upload it to `<drive_root>/cycles/<cycle_label>/admin-form-responses.csv`. Each day, the `process-form` scheduled task reads the new rows. You do not need a command.
   Note: after the member portal cut-over, you will not do this CSV step. Members will send their availability in the portal.
3. **Week 5–6:** run `/wids-schedule-admin`. This command selects the date of the admin meeting.
4. **Week 6** (during or after the admin meeting):
   - Run `/wids-pick-leader`. The algorithm selects a leader. You accept the selection or change it.
   - Run `/wids-meeting-start reading_group`. This command sends Form 2.
5. **Week 7:**
   - From time to time, export the Form 2 responses to `<drive_root>/cycles/<cycle_label>/rg-form-responses.csv`. `process-form` reads them in the same way. This step also stops after the portal cut-over.
   - Run `/wids-schedule-reading-group`. This command selects the date and the venue of the reading group.
6. **At any time (optional):** run `/wids-status`. This read-only dashboard shows the state of the cycle.
7. **At any time (optional):** run `/wids-add-member <name> | <email> | [phone] | [whatsapp] | [vouched-by]` when a person asks to join between cycles. The command:
   1. Adds the member. It changes the email to lowercase and the phone number to E.164. It can also set the optional `vouched_by` FK.
   2. Makes a Gmail **draft** of the welcome-and-availability email for the meeting that is in `prep`.

   Open that draft in Gmail and send it yourself. The command cannot send email. See [Adding a member mid-cycle](#adding-a-member-mid-cycle) and [docs/welcome-availability-flow.md](docs/welcome-availability-flow.md).

#### The leader and the Paper Pal companion

The leader is a different person in each cycle. The leader:
1. Runs `/wids-find-paper`.
2. Makes the **Paper Pal companion** for the paper at `/new`, the operator page of the portal. To use this page, sign in as a member with `role='operator'`, or as the meeting leader.

When the paper and the leader are final, the operator runs the manual [`new-paper-announcement`](scheduled_tasks/new-paper-announcement.md) prompt. This prompt makes a Gmail draft for each member, for review. It never sends email.

The `/new` page does these steps:
1. It uploads the PDF of the paper to the `papers-pdfs` Supabase Storage bucket.
2. It sends a POST to `/functions/v1/analyze-paper`.
3. This function parses the paper and calls the provider. During this work, it streams the progress of its 5 stages as SSE.
4. The function UPSERTs the synthesis into `paper_companions`.

Paper Pal replaces the old `/wids-make-guide` + `/wids-make-companion` + `/wids-send-packets` chain. These slash commands stay as a fallback, but the portal flow is the supported path. Members read the companion live at `/papers/<id>`. The operator does not send a PDF packet by email. The live project has all migrations through `040`. For the full workflow of the members, the leader, and the operations, see [docs/paper-pal-portal.md](docs/paper-pal-portal.md).

### Adding a member mid-cycle

Use `/wids-add-member` for the usual case: a person meets you at an event and asks to join. The command does the work of two other parts, but for one member:
- the bulk CSV import in Step 5 of `/wids-bootstrap`
- the reminder part of `scheduled_tasks/availability-chase.md`

For the full lifecycle, the block switches, and the problems to avoid, see [docs/welcome-availability-flow.md](docs/welcome-availability-flow.md). For the operation steps, see [`.claude/commands/wids-add-member.md`](.claude/commands/wids-add-member.md).

```
/wids-add-member Ada Lovelace | ada@example.com | (212) 555-0143 | | Grace Hopper
```

The command does four things that are easy to do incorrectly by hand:

- **It changes the email to lowercase before the insert.** `web/app/auth/callback/route.ts` finds the member row for a sign-in with `.eq("email", user.email.toLowerCase())`. If a row has an uppercase letter, the member still gets a magic link and can still sign in. But `auth_user_id` does not link. The member then sees a dashboard with no record, and RLS stops the availability writes. To the operator, the problem looks like "the portal is broken for one person."
- **It changes the phone number to E.164.** `members_phone_e164_check` refuses `(212) 555-0143`. The command adds `+1` to a ten-digit number. If the number is not clear, the command stops and asks. It does not guess a country code. It also asks if the number is on WhatsApp. It does not assume, because about half of the roster uses WhatsApp.
- **`vouched_by` is a member id, not a name** (migration `023_members_vouched_by.sql`). The command finds the `members.id` for the optional voucher field and keeps the FK. Because of this, the vouch stays correct when you send the email again.
- **The send log records the `availability-chase:meeting=<id>:member=<id>` idempotency key.** The nightly chase uses the same key to find duplicates. Because of this, a member that you emailed personally does not get a second message the next night. Write that row only after you make sure that the draft went out from Gmail.

#### Email rule: draft only

The command only makes a **draft** of the email. Slash commands, scheduled tasks,
and Python composers keep this rule. The operator-approved exception is the
portal's **Schedule and send invite** action: once configured and activated, it
creates Calendar invitations and sends the initial RSVP email. Its explicit retry
action only resumes known-unsent recipients. See [portal scheduling](docs/admin-schedule.md).

Do these steps:
1. Open the draft in Gmail.
2. Send the draft, or edit it and then send it.
3. Tell the command that the email went out. The command then records the idempotency key.

Do not expect a `reply send` step.

This rule is a policy first and a capability second. The Gmail MCP has `create_draft` but no send tool. If it had a send tool, these commands would still only make drafts. Outside the scoped portal scheduling action, do not add a send path. These paths remain prohibited for draft workflows:
- the Gmail send scope
- Composio's `GMAIL_SEND_EMAIL`
- Resend
- SMTP

See [`docs/runbooks/transactional-emails.md`](docs/runbooks/transactional-emails.md).

#### Limit of the MCP path

When the MCP writes a draft, it removes all images, styles, and classes. Because of this, an email draft from the MCP never shows the WiDS mark. A test on 2026-09-02 showed this ([`docs/runbooks/email-client-behavior.md`](docs/runbooks/email-client-behavior.md)).

To keep the mark, use [`scripts/gmail_raw_drafts.py`](scripts/gmail_raw_drafts.py). This script writes raw MIME through the Gmail REST API with the OAuth of the operator. It has no send call. For the setup, see [`docs/runbooks/gmail-raw-drafts.md`](docs/runbooks/gmail-raw-drafts.md).

Note: the narrowest Google scope that writes drafts (`gmail.compose`) also lets a program send email. The script does not use that permission. The rule above stays in effect.

#### The welcome template

The command renders `assets/emails/template/welcome-availability`. This is the welcome-and-vouch design from the Claude Design handoff. The `availability-reminder` template is for a regular member who stopped coming. This template is for a new member who just asked to join.

The template has **six** optional blocks for each send:
- `vouch`
- `meet_strip`
- `availability`
- `note`
- `paper_card`
- `quote`

If you do not have the content for a block, turn the block off. Do not invent content. This is most important for the paper card when the companion link does not resolve.

To find if a companion link resolves, query `paper_companions.payload` for that paper id. Do **not** use `web/content/papers/<id>.json`. That is the deprecated static-fixture path, and most live papers do not have a file there.

`scripts/welcome_availability.py` makes the HTML body and the plain-text body from one content object. The HTML template (`welcome-availability.html`) and the plain-text template (`welcome-availability.txt`) are separate files. Do not edit only the HTML template to remove a block. If you do, the plain-text email can keep the block, for example a broken companion link.

To turn a block off, set its switch in `Blocks` on the `Content` object. One switch removes the block from the two bodies. For example, if the companion link does not resolve, use `Blocks(paper_card=False)`. This removes the paper card from the HTML email and from the plain-text email.

To see a preview, run:

```bash
uv run python -m scripts.welcome_availability
```

If no meeting is in `prep`, the command adds the member and stops. The next `/wids-meeting-start` will include the member.

### When something goes wrong

- **A DB write failed:** look at `/admin/logs`, or query `command_log` for the `failure` row with the error message. The portal records the failures of server actions with `source='server_action'`. For the filters, the extra fields, and the idempotency-key conventions, see [docs/admin-logs.md](docs/admin-logs.md).
- **The dashboard or `/me/rsvps` is empty, but data must exist:** when a PostgREST read fails, the portal still shows an empty page. It also writes `{"event":"query_failed",…}` to the **Vercel or `next dev` server logs** (not to `command_log`). Search for that event before you decide that the roster is empty. See [web/README.md](web/README.md#runtime-query-failures-vs-empty-data).
- **There are too few form responses:** `availability-chase` sends you an email. Reply with your instructions, or send a reminder to your members on WhatsApp.
- **Members cannot send some dates, or the scheduler does not use a period:** those dates are in a blackout period (the group is on break). To see, add, extend, or remove a period, see [docs/runbooks/blackout-periods.md](docs/runbooks/blackout-periods.md). That runbook also tells about the `range_end` problem: `range_end` is not included in the period.
- **The leader does not reply:** the Paper Pal companion flow does the follow-up with the leader. The separate `leader-nudge` task is deprecated. Do not register it.
- **A person moved the calendar event:** each night, `calendar-rsvp-sync` copies the change back to the DB.
- **The Paper Pal synthesis failed:** the `/new` upload page shows the error. Examine the Supabase Edge Function logs for `analyze-paper`. To try again, the leader uploads the PDF again at `/new?paperId=<id>`. For the deprecated `/wids-make-guide` chain only: a failure sets `meetings.status='guide_failed'`, and you must run the chain again manually.
- **The Zotero bibliography push failed:** find the `command_log` failure row with the name `/wids-make-companion:zotero-push`. Correct the credentials or the metadata. Then run `/wids-zotero-retry <meeting-id>`. See [docs/runbooks/zotero-bibliography.md](docs/runbooks/zotero-bibliography.md).
- **The task did not read the CSV upload:** look in `command_log` for the `process-form` rows. Make sure that the CSV path agrees exactly with the convention. This problem will stop after the portal cut-over.

### Rolling backups

The free tier of Supabase makes a backup each day and keeps it for 7 days. For more protection, run these statements from time to time:
```sql
COPY (SELECT * FROM members) TO STDOUT CSV HEADER;
COPY (SELECT * FROM meetings) TO STDOUT CSV HEADER;
-- ... etc per table
```
Keep the output files in your Drive folder.

### Going on vacation

When the operator is away, the cycle stops. The `cycle-keep-alive` and `availability-chase` emails wait in a queue until you come back. V2 will let a second operator do the work.

### Smoke testing

To do a test of the full cycle without a change to the production data, run `/wids-simulate-cycle` on a separate Supabase project. For the prerequisites, see [.claude/commands/wids-simulate-cycle.md](.claude/commands/wids-simulate-cycle.md).

### V2 candidates

For the full list, see `docs/superpowers/specs/2026-05-03-wids-nyc-reading-group-design.md`. The top candidates are:
- WhatsApp integration (Twilio)
- Meeting minutes that the system makes from the transcript
- Paper discovery similar to arxiv-sanity, in addition to the Zotero bibliography that is available now
- Support for a second operator

## Member portal local dev

```sh
cd web
cp .env.example .env.local   # fill in values
nvm install && nvm use       # install/select Node 24.23.0 from web/.nvmrc
npm ci
npm run dev
```

This opens http://localhost:3000. See [web/README.md](web/README.md).

## Python tooling

The operator Python helpers in [scripts/](scripts/) do these jobs:
- paper suggestions
- the Zotero push
- the arXiv taxonomy
- email preview renders

[uv](https://docs.astral.sh/uv/) manages these helpers. The dependencies and the tool settings are in one file, [pyproject.toml](pyproject.toml). The committed `uv.lock` pins the resolved set. The minimum version is **Python 3.13**. CI runs `uv sync --frozen --python 3.13`. Keep these two the same.

If `uv --version` does not work, install `uv` first. Use the [official installer](https://docs.astral.sh/uv/getting-started/installation/). Then start the shell again, so that its install directory is on `PATH`.

```sh
uv sync --python 3.13    # install the locked dependency set (creates .venv/)
uv run pytest tests      # run the Python test suite
uv run ruff check scripts tests
uv run ty check          # type-check the scripts/ package
```

`uv sync --frozen` makes sure that the lockfile agrees with `pyproject.toml`. CI runs this command. After you change a dependency, run `uv lock` again to keep the lockfile current.

The lockfile does not include the large torch and transformers packages. Only the SPECTER2 embedding scripts need them. Each script gives its packages with `--with` in the command at the top of the file.

Those three SPECTER2 scripts and `.github/workflows/export-specter2.yml` stay on **`--python 3.11`** on purpose. On 3.13, the uv resolver can select a wrong `optimum` package from 2018 that has the same name, and it does not show an error. See [docs/admin-suggest.md](docs/admin-suggest.md), section "Python and the ML stack".

### Shared script helpers

Five small modules in `scripts/` keep one policy for all operator tools:

| Module | Role | Callers |
|---|---|---|
| [`scripts/env_file.py`](scripts/env_file.py) | A small `KEY=VALUE` reader for the `web/.env.local` fallback (no interpolation) | `welcome_availability` / `generate_prerequisites` / `zotero_push` / `pilot_cli` |
| [`scripts/paper_urls.py`](scripts/paper_urls.py) | One policy to get a DOI from a URL (path only; arXiv hosts give `None`) | `find_paper_suggest`, `paper_metadata` |
| [`scripts/paper_metadata.py`](scripts/paper_metadata.py) | URL normalization, and metadata lookup from arXiv, CrossRef, `citation_doi`, or the DB | `zotero_push` |
| [`scripts/zotero_api.py`](scripts/zotero_api.py) | Zotero item and note payloads (`wids_paper_id` correlator in `extra`), and the pyzotero calls that send them | `zotero_push` |
| [`scripts/vecmath.py`](scripts/vecmath.py) | One `cosine` function (a zero norm gives `0.0`, not `nan`) | ranking, and SPECTER2 verify and export |

The tests in `tests/shared_helpers_test.py` check the import sites. Because of this, no person can add a second local copy of a helper.

## Repository layout

```
migrations/          SQL migrations, applied in numeric order (see migrations/README.md)
supabase/functions/  Deno edge functions (Paper Pal synthesis + assessment)
.claude/commands/    Operator slash commands (markdown)
scheduled_tasks/     Scheduled background task specs (markdown)
scripts/             Operator-side Python helpers (uv-managed; see "Python tooling")
docs/                Guides, specs, and plans
tests/               SQL smoke tests (RLS) + Python unit tests (pytest)
web/                 Next.js member portal app
.dvmrc               Deno version pin (CI + Cursor/Claude cloud agents; currently 2.9.5)
web/.nvmrc           Node version pin for the portal (24.23.0)
pyproject.toml       Python deps + ruff/ty config (single source of truth)
```

[`.dvmrc`](.dvmrc) pins the Deno version for `supabase/functions/`. These three tools read that file:
- CI (`denoland/setup-deno` with `deno-version-file`)
- `.cursor/install.sh`
- the Claude Code cloud hook (`.claude/hooks/session-start.sh`)

Because of this, a Deno 3 release cannot change the type check in one environment only. Change the pin only on purpose. Do not install "latest" in one place and a version range in a different place.
