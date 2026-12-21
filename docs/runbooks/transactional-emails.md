# Transactional email runbook

Use this runbook when you edit, preview, or operate the email templates for members. It connects each template file to the code that really uses it. Because of this, you do not think that work for previews only is production behavior.

## Architecture

- The template sources are in `assets/emails/template/` as `.html` and `.txt` pairs.
- `scripts/render_email_previews.py` does only flat Mustache-style substitution (`{{ token.path }}`). It has no partials and no conditionals. Scheduled-task prompts and Python composers must resolve all branches before the substitution.
- `scripts/welcome_availability.py` is the example of a composer. It does these steps in this sequence:
  1. It removes the block markers.
  2. It does the substitution.
  3. It wraps the lines of the text body.
- **HTML comments never go out in an email.** Each path that makes a body from a template runs `render_email_previews.strip_html_comments()` on the HTML *before* the substitution. These paths are:
  - `render_pair()` in the preview renderer
  - `compose()` in `welcome_availability.py`
  - `render_new_paper_email()` in `generate_prerequisites.py`

  Head comments contain repo paths, migration numbers, and other versions of the text that the recipient reads. None of this must be in an inbox, where "Show original" can show it. It also adds several KB to each send.

  The stripper keeps the Outlook conditional comments. It changes `<!--[if mso]>` and the downlevel-revealed `<!--[if !mso]><!-- -->` pair to sentinels, and then puts them back.

  If you add a new send path, you must run the stripper on it too. A `.txt` twin does not need the stripper, because its doc header is a `[[BEGIN:_doc]]` block.
- Because the stripper runs first, a token in live `{{ … }}` syntax inside a comment does not leak now. The comment is gone before `render()` reads it. Before this change, the recipient's real values went into the comment that was sent. For example, the header of `rsvp-confirmation.html` showed "Template tokens are Mustache-style (Maya)". The house style is still to write token names without delimiters, because this is clearer. But no code needs it now.
- **Never write a literal comment-close inside an HTML comment.** This is still a problem, and it is worse than before. `-->` ends the comment too early. The stripper then removes the comment only up to that point. The remaining notes show in the email as visible text.
- The preview renderer writes `*_rendered.html` and `*_rendered.txt` next to the sources. Git ignores these files. Do not commit them.
- **Member email is draft-only except the operator-triggered portal scheduling integration.**
  - Slash commands, scheduled tasks and Python composers make drafts. A person pushes Send.
  - The [portal scheduler](../admin-schedule.md) may send the initial Calendar/RSVP invitations after the operator selects **Schedule and send invite**. Its retry action resumes only known-unsent recipients; uncertain sends require review. This exception does not authorize automatic reminders, announcements, onboarding mail or other senders.
  - Do not connect a sender to draft workflows to "fix" them. This includes the Gmail send scope, `GMAIL_SEND_EMAIL` in Composio, Resend, and SMTP.
  - The Gmail MCP has no send tool. This agrees with the policy, but it is only a guardrail. If the MCP gets a send tool, the policy does not change. A tool that is available does not give permission.
  - Only the operator can change this policy, in their own words.
- Scheduled tasks for members make drafts through the operator Gmail MCP. Supabase Auth magic-link emails are a separate platform path. Supabase sends them from static templates that it keeps. This repo does not compose them, and they do not go out as the operator. This is the boundary:
  - The platform sends transactional auth email.
  - Member messages remain drafts for review except the scoped portal scheduling action above.
  - The portal's new multipart invitation is composed in `web/lib/schedule/invitationEmail.ts`, without the asset-template substitution path. Its Gmail message ids mean provider acceptance, not recipient delivery; migration `041` records each recipient's attempt before sending.
- Sends that occur a maximum of one time need migration `020_command_log_enrichment.sql`. It adds `command_log.idempotency_key` and the partial unique index `command_log_idempotency_key_unique`.
- Drafts of the new-paper announcement also need migration `022_papers_prerequisites.sql`. It adds the editable JSONB bundle `papers.prerequisites`.
- Welcome-and-availability drafts use migration `023_members_vouched_by.sql`. It keeps the optional member who vouched for the recipient.

## Shared fragments

The templates share three pieces of markup. The templates do not copy them. The three pieces are:
- the wordmark
- the skeleton of the primary CTA button
- the brand line of the footer

Each piece is in its own `assets/emails/template/_*_shared.html` file. A literal placeholder that is not Mustache puts it into the host templates. The placeholders are `__WORDMARK_BLOCK__`, `__CTA_BLOCK__`, and `__FOOTER_BRAND_BLOCK__`. Obey these two rules:
- Never use an HTML comment as a placeholder. `strip_html_comments()` runs before the substitution and deletes it.
- Never put the placeholder itself in `{{ }}`. `welcome_availability.py` runs `html.escape()` on each token value, and this damages a fragment placeholder in `{{ }}`.

`scripts.render_email_previews.splice_shared_blocks()` does the three replacements in one pass. `find_surviving_placeholders()` reports each placeholder that it did not replace.

`render_pair()` and `_compose_one()` in `welcome_availability.py` both call `splice_shared_blocks()`. They call it before they remove the comments, and before they use a token dict. Both raise an error (`RenderError` or `CompositionError`) if a placeholder stays at the end of the rendering. `welcome_availability.py` already has the same rule for `{{ }}` tokens and block markers: nothing that is not resolved goes out.

`render_new_paper_email()` puts in the shared fragments first. Then it removes the HTML comments. Then it replaces the tokens. It raises an error if a placeholder stays. This is the same contract as `render_pair()`. Because of this, `--mode render` is a correct source for drafts.

`magic-link.html` cannot use the splice procedure. A person pastes it into the Supabase Auth dashboard by hand, and it uses Go template syntax, not Python. Because of this, a person copies each fragment into it by hand. Each copy is between its own sentinel comments:
- `<!-- WORDMARK:BEGIN -->`
- `<!-- CTA:BEGIN -->`
- `<!-- FOOTER_BRAND:BEGIN -->`

Each one has a matching `:END`. Tests in `tests/render_email_previews_test.py` examine the copies. Edit the shared source file first. Then copy the change by hand into `magic-link.html`. Never do this in the opposite direction.

### Wordmark

`_wordmark_shared.html` has a 48x48 mark, "WiDS NYC", a magenta rule, and "AI Reading Group". It replaced four different treatments, one for each template. One of them was the last real send of `welcome-availability`, which went out with no wordmark. For that investigation, see `docs/runbooks/email-client-behavior.md`. That problem is not related to this change, and this change does not fix it.

- All the styles are inline. The fragment needs no class from the `<head>` of a template, with one exception: `.wordmark-name`. This class has no style. It is only a selector for the MSO conditional comment. Each host template must list `.wordmark-name` in the serif selectors of its `<!--[if mso]>` block. If it does not, the name line shows in Arial in Outlook on Windows.
- A parity test compares the copy in magic-link.html with the shared source, after it normalizes the whitespace. A smoke check also makes CI fail if the literal string `YOUR-DEPLOY-URL` is in the file again. That string went out one time, and nobody saw it, before this fragment existed.
- "WiDS NYC" and "AI Reading Group" are always live HTML text. They are never part of the mark image. The `<img>` has `alt="WiDS NYC"`. Because of this, if the image is broken or blocked, the reader sees text, not an empty brand bar.

### Primary CTA

`_cta_shared.html` makes only the *skeleton* of the button the same in all templates. The skeleton is the height (46px), the arcsize (22%), the font stack, the padding, and the border width. Before, these values were different in each template:
- width from 200 to 260px
- height 46 or 48px
- arcsize 20 or 22%
- three different font families

After the splice, the fragment still has `{{ cta.* }}` Mustache tokens. The label, href, color, and width really change for each send. This is different from the wordmark.

    cta.bg           #467560 (sage, the default) or #c8226d (magenta,
                     availability-reminder's documented design-system
                     exception — never use magenta elsewhere)
    cta.borderColor  #355c4b (sage) or #a51858 (magenta)
    cta.width        VML needs a fixed pixel width; keep it close to the
                     label's rendered length so Outlook doesn't clip or
                     crowd the text
    cta.href         the button's destination
    cta.label        the button's visible text

These tokens resolve through the normal token dict of each template, in the `render()` pass after the splice. They are plain text and URLs. Because of this, the token escape pass of `welcome_availability.py` does no damage here. This is different from the raw markup of the wordmark.

`availability-thanks.html` has no primary CTA and needs no `cta.*` tokens.

The hand copy in magic-link.html uses Go template syntax (`{{ .ConfirmationURL }}`) for `href` and `label`, not Mustache. Because of this, its parity check compares only the fixed structure with `_cta_shared.html`. It does not compare the full body.

### Footer brand line

`_footer_brand_shared.html` has only the literal text "WiDS NYC AI Reading Group" and its typography. It has nothing else from the footer.

The footers of the five templates are different on purpose. Some have a Member portal link, some have RSVP management, one has a mailto unsubscribe, and some have none. Because of this, only the one text that some footers really share is in the fragment. The links around it stay in each template.

These templates use the fragment. Each already had this exact phrase:
- availability-reminder
- availability-thanks
- rsvp-confirmation
- magic-link.html

These templates do **not** use it, on purpose:
- pre-meeting-reminder and new-paper-announcement. Their footers never had this phrase. To add it would be new content, not a consolidation.
- welcome-availability. Its footer has no preference-center link on purpose. To unsubscribe, the member sends a reply to a person. The template documents this inline.

## Template matrix

| Template | Current consumer | Status and limits |
|---|---|---|
| `magic-link.{html,txt}` | Supabase Auth dashboard -> Email Templates -> Magic Link | Static copy. Change the quote manually. See `docs/email-quotes.md`. `render_email_previews.py` does not render it. |
| `availability-reminder.{html,txt}` | `scheduled_tasks/availability-chase.md` Step 5c. `scripts/gmail_raw_drafts.py reminder-manifest` for the raw-MIME path. | Live only after the operator replies `remind`. The task makes one **draft** for each active member who has no `availability` row. The operator sends it. Before you use or change this template, read [Availability reminder requirements](#availability-reminder-requirements). |
| `rsvp-confirmation.{html,txt}` | `scheduled_tasks/pre-meeting-reminder.md` Step 4a and `scheduled_tasks/availability-chase.md` Step 5e | Live for attending RSVPs 2 days before a meeting. Also live for members who sent availability, in the chase follow-up that the operator starts. |
| `welcome-availability.{html,txt}` | `.claude/commands/wids-add-member.md` Step 5, through `scripts/welcome_availability.py` | The welcome-and-vouch email for a new member. Flow: [`docs/welcome-availability-flow.md`](../welcome-availability-flow.md). **The `render_email_previews` CLI does not drive it.** Block toggles for each send go through `compose()`. `compose()` calls the shared `resolve_blocks()` and `LEFTOVER_MARKER` from that module (the same grammar as availability-reminder). The two bodies come from one `Content` object. When a block is off, it goes out of the HTML and the `.txt` twin together. `compose()` raises an error. It does not return a body with a token that is not resolved or with a marker that stays. The template has one header and no header toggle. We removed the "court" variant, because it was not part of the Claude design. To see a preview, run `uv run python -m scripts.welcome_availability`. |
| `availability-thanks.{html,txt}` | `scripts/render_email_previews.py` | It has previews and tests, but no current scheduled-task spec uses it. Make sure of the send path before you connect it to a live workflow. |
| `meeting-thanks.{html,txt}` | The operator starts it. `scripts/render_email_previews.py` | A thank-you after a meeting, to **attendees only**, for all meeting types. The first use was vibe_session #41 (2026-09-29, draft `r4948173521769847118`). `post-meeting-thanks.md` has no path for that meeting type. The admin and reading_group bodies in that spec are still inline plain text. We made the template for the Gmail MCP `create_draft` path. It uses Unicode glyphs, not SVG, and it has `bgcolor` on each tint. When you make a draft through the connector, remove the empty 48px mark cell (`email-client-behavior.md`, option 3). It is a **draft**. The operator sends it. |
| `pre-meeting-reminder.{html,txt}` | `scripts/render_email_previews.py` | Preview only. The live `pre-meeting-reminder` task still sends `rsvp-confirmation` to attending members. It sends a plain-text reminder to tentative members and to members who did not reply. |
| `new-paper-announcement.{html,txt}` | `scheduled_tasks/new-paper-announcement.md` | The court/queens announcement. The **operator starts it** for each new cycle. It makes one Gmail **draft** for each member. It never sends automatically. The paper-card fields and the prerequisites come from `papers.prerequisites` (JSONB) through `scripts/generate_prerequisites.py` (`--mode gather`, then `render`). Each prerequisite item can be a string or `{text, url}`. A malformed or empty value makes the rendering fail. The operator gives the tokens for each send (`recipient.firstName`, `lead.*`, `signoff.names`, `links.*`). `quote.*` rotates from the shared pool. `render_new_paper_email()` puts in the shared fragments and fails if a placeholder stays. For the full field list, see Token contracts below. |

### Availability reminder requirements

These rules apply to `availability-reminder.{html,txt}`. The flow is in [`docs/availability-reminder-flow.md`](../availability-reminder-flow.md).

- **Location-chip marker.** The marker in the HTML is longer than the chase spec quotes it: `BEGIN-OPTIONAL-CHIP: location | OMIT …`. A matcher that uses the quoted form sends an empty chip and shows no error. Match the full marker from the HTML.
- **The `paper` and `paper_pending` block pair.** `resolve_blocks()` selects one block from `meetings.paper_id` before the substitution (chase Step 5c.1a). `paper_pending` is the "Paper Pal coming soon" state for a cycle where the leader did not choose a paper yet. It uses no `paper.*` token. `render_email_previews.py` makes a preview of the two states.
- **Recipients.** The task makes the drafts one recipient at a time. The lede ("It's been too long") is for a regular member who stopped. For a new member, use `welcome-availability`.
- **Logs.** Draft rows log `needs_action`, which shows amber on `/admin/logs`.

## Token contracts

This is the list of the merge fields for each template. It is the authority. **This is the only copy.** Before, the template head comments had a copy too. We changed those comments to pointers to this section. Two copies become different, and nobody sees it. Also, you cannot trust the templates to have the current list.

This section writes all token names without delimiters, for the reason in Architecture above. A token with delimiters inside a comment gets the real values of the recipient. It is also counted as required when its block is off.

### Portal link tokens

These are the `links.*` tokens that go to portal routes, and the route for each token. Each one is a real route in `web/app/`. Make sure of the route before you add a new token. A 404 in a footer does not show at send time. It shows only when a member clicks the link.

    links.portalBase         <portalBase>              sign-in / magic link
    links.availability       <portalBase>/availability?meeting=<id>
    links.rsvpManage         <portalBase>/me/rsvps     all upcoming meetings

`/me/rsvps` went live on 2026-08-11. Before that date, the token went to a route that did not exist. Each "Manage your RSVPs" footer link gave a 404. RLS limits the route to the member's own rows (`attendance_select_own`, `_insert_own`, `_update_own`). The middleware auth gate is in front of it. Because of this, a click from a member who is not signed in goes to the sign-in form, not to an empty page.

### `availability-thanks`

Required. Do not send if one of these is not resolved:

    recipient.firstName
    paper.title, paper.authorsShort, paper.citation, paper.url
    operator.displayName
    links.portalBase

Optional, with fallbacks:

    paper.location            omit the chip entirely if null
    paper.duration            fallback "~90 min"
    paper.companionDropDay    fallback "Wed"
    links.companionPreview    fallback to the literal "Preview link coming soon"
                              (see Step 5b note in availability-chase.md)
    quote.text / quote.by / quote.role
                              fallback to the seed Grace Hopper quote

### `meeting-thanks`

Required. Do not send if one of these is not resolved:

    preheader
    recipient.greeting        one name, or "Niki and Rosa" for a group draft
    meeting.kindLabel         "Vibe session" / "Reading group" / "Admin meeting"
    meeting.headline
    meeting.dateLine          e.g. "Sat, Sep 26"
    meeting.place             short neighbourhood, never the street address
    body.lede, body.next
    operator.displayName
    links.portalBase
    quote.text / quote.by / quote.role
                              rotate with select_quote(load_bundle(), today's day number)

### `rsvp-confirmation`

Required. Do not send if one of these is not resolved:

    recipient.firstName
    links.calendar, links.rsvpManage, links.portalBase
    paper.title, paper.authorsShort, paper.companionUrl
    cta.bg, cta.borderColor, cta.width, cta.href, cta.label
                              see "Shared fragments" above — sage by default

Optional or rotated. The fallback is `haiku[0]` and the Grace Hopper quote:

    haiku.line1, haiku.line2, haiku.line3
    quote.text, quote.by, quote.role

### `new-paper-announcement`

Required hydrated tokens. `render()` does not make output if one of these is not resolved:

    recipient.firstName
    lead.name, lead.initial, lead.blurb
    paper.title, paper.shortTitle, paper.summary, paper.authorsShort, paper.url
    prereqs.lede, prereqs.html          (the .txt twin uses prereqs.text)
    signoff.names
    links.availability, links.rsvpManage
    cta.bg, cta.borderColor, cta.width, cta.href, cta.label
                              see "Shared fragments" above — sage by default

Rotated from the shared pool, with a fallback:

    quote.text, quote.by, quote.role

### `availability-reminder`

The merge fields are in `scheduled_tasks/availability-chase.md` (Step 5: the operator `remind` flow). That file is the operational spec for this template. This runbook does not copy them. There is one exception: `cta.bg` and `cta.borderColor` must be the magenta pair (`#c8226d` and `#a51858`). This is the only template that uses the design-system exception, not the sage default. See "Shared fragments" above.

### `pre-meeting-reminder`

Before 2026-07-27, no file documented these tokens. An audit on that date found five tokens with no contract in a file, so we recorded them here. Today the template is for previews only. Make sure that the tokens agree with the live send path before you connect it to a workflow.

    recipient.firstName
    meeting.when, meeting.dayName, meeting.location, meeting.leader
    paper.title, paper.subtitle, paper.companionUrl
    questions.lede, questions.html      (the .txt twin uses questions.text)
    links.calendar, links.rsvpManage
    signoff.names
    quote.text, quote.by, quote.role
    cta.bg, cta.borderColor, cta.width, cta.href, cta.label
                              see "Shared fragments" above — sage by default

`scripts/discussion_questions.py` makes the `questions.*` tokens. Because of this, the template has no logic. See the Discussion-question workflow section below. `quote.*` comes from the shared pool, with a fallback. Apart from this, the `.html` and `.txt` twins have the same set of fields.

### `welcome-availability`

`scripts/welcome_availability.py` enforces this contract. It raises `CompositionError`. It does not return a body with a token that is not resolved or with a block marker that stays. For the lifecycle and the block toggles, see [`docs/welcome-availability-flow.md`](../welcome-availability-flow.md).

Always required (these show outside the optional blocks):

    vouch.firstName          members.vouched_by → members.name, first name only
                             Required even when Blocks(vouch=False) — see wart
                             in the flow doc (intro / preheader / footer).
    answerBy                 operator date, e.g. "Mon, Aug 3"
    links.availability       <portalBase>/availability?meeting=<id>
    signoff.names            e.g. "Michelle & Claudia"
    operator.email           footer reply-to
    cta.bg, cta.borderColor, cta.width, cta.href, cta.label
                             see "Shared fragments" above — sage by default

Required when their block is on:

    vouch.blurb              vouch block — sender-vs-third-party copy
    links.companion          paper_card — only if paper_companions.payload exists
    paper.title / paper.byline / paper.citation / paper.hook
    quote.text / quote.by    quote block — scripts/quotes.py rotation

Not used, on purpose:

    recipient.firstName      greeting is fixed "Hey Queen,"

Optional blocks (all are on by default): `vouch`, `meet_strip`, `availability`, `note`, `paper_card`, `quote`.

The HTML path escapes each token value. The `.txt` twin does not. After the substitution, the composer wraps the plain-text body again at 68 columns. It does not change URLs.

## Preview and validation

To render the templates that use flat substitution, run:

```sh
uv run python -m scripts.render_email_previews
```

The command prints a JSON payload with the rendered HTML and text bodies. It fails if a token that is not optional is not resolved. It also writes the ignored `assets/emails/template/*_rendered.{html,txt}` files again, so that you can examine them visually.

`welcome-availability` is **not** in that set. To see its preview, run:

```sh
uv run python -m scripts.welcome_availability
```

The focused tests for this pipeline are:

```sh
uv run pytest -c tests/pytest.ini -v \
  tests/render_email_previews_test.py \
  tests/welcome_availability_test.py \
  tests/discussion_questions_test.py \
  tests/quotes_select_test.py \
  tests/build_quotes_test.py \
  tests/prerequisites_test.py \
  tests/generate_prerequisites_test.py \
  tests/welcome_availability_test.py
```

CI collects all of `tests/`, which includes the focused tests above. It also runs `uv run ruff check scripts tests` and `uv run ty check`.

## Quote workflow

The shared pool of quotes from women in STEM is in `data/quotes/<author-slug>/`:

- `author.json` keeps the required author metadata (`id`, `name`, `role`).
- The newest `YYYYMMDD_quotes.json` file in the folder is the active set of quotes.
- `quotes.json` is only a symlink that helps people.
- Email selection uses only quotes with `verified: true`.
- A verified quote must have `sourceUrl` and `source`. If it does not, the build fails.

After you edit the quote data, build the bundle again and commit it:

```sh
uv run python scripts/build_quotes.py
```

This command validates the quote folders. It writes `web/lib/quotes.generated.json` again. The Python email previews (`scripts/quotes.py`) and the web dashboard (`web/lib/quotes.ts`) both use this file.

## Discussion-question workflow

`pre-meeting-reminder.{html,txt}` gets its question block from `data/discussion-questions/sample.json`, through `scripts/discussion_questions.py`.

Current limits:

- The question source is static and is for previews only.
- `load_questions()` needs a `questions` array that is not empty. Each item must be a string that is not empty.
- `question_tokens()` makes `questions.lede`, `questions.html`, and `questions.text`. Because of this, the template has no logic.
- The code cannot load questions for each paper yet. Do not document this as live behavior, and do not write code that needs it.

After you change the question source or the composer, run the preview command and `tests/discussion_questions_test.py`.

## Idempotency keys

Before you operate these workflows, apply all repository migrations in numeric sequence. Migration `020` gives idempotency. The new-paper announcement needs migration `022`. Welcome and add-member also need `023` (`members.vouched_by`).

A scheduled task that sends with a key must do these steps:
1. Look for the exact key first.
2. Insert the same key when it logs a success.
3. If the unique index gives SQLSTATE `23505`, read it as "already sent".

Current keys:

| Workflow | Key |
|---|---|
| Availability reminder to one member who did not send availability | `availability-chase:meeting=<meeting_id>:member=<member_id>` |
| `/wids-add-member` welcome send (after the operator confirms) | **The same key** as the chase reminder above. The two share the namespace on purpose, so that the nightly chase does not send a second reminder. |
| Availability thank-you to one member who sent availability | `availability-chase:thanks:meeting=<meeting_id>:member=<member_id>` |
| Pre-meeting reminder run for one meeting | `pre-meeting-reminder:meeting=<id>` |
| Post-meeting thanks: the leader draft is in the queue (reading_group, first run) | `post-meeting-thanks:leader-draft:meeting=<id>` |
| Post-meeting thanks: the members draft is ready (admin, vibe_session, second reading_group run, or fallback) | `post-meeting-thanks:meeting=<id>` |
| Post-meeting thanks: the spec has no path for the meeting type (the task stops and makes no draft; this does not block Step 1) | `post-meeting-thanks:unhandled-type:meeting=<id>` |
| New-paper announcement drafts for one paper | `new-paper-announcement:paper=<paper_id>` |

For `reading_group` meetings, `post-meeting-thanks` uses **two daily runs**:
1. The first run writes only the `leader-draft` key. This key does **not** mean that the members' draft exists.
2. The second run occurs after the leader replies, or in the fallback when the leader does not reply. It writes `post-meeting-thanks:meeting=<id>`. This key is the "already handled" gate for all statuses. The task writes it when it makes the **members' draft**, because it cannot see the send by the person.

Do not write that key when only the leader draft exists. If you do, the task never makes the members' draft. For the full path, see `scheduled_tasks/post-meeting-thanks.md`.

**Selection window (since 2026-08-14):** Step 1 selects `done` meetings with `scheduled_at` in **[now − 7d, now − 24h)**. It also uses a `NOT EXISTS` filter on the send key.

The old ceiling of 24–36h was too narrow. The `meeting-auto-advance` slack is larger: its first daily run is 24h or more after `scheduled_at`. Reading groups that meet at 18:30 ET were already about 38h old at the first run that could see them. Because of this, they never got into scope.

Idempotency limits the work, not the width of the window. A safety cap stops the task and reports if the query returns more than 2 rows.

The admin path and the fallback when the leader does not reply both **only make drafts**. This is the same draft-only policy as in the rest of this runbook. They log `needs_action` with `operator_action_required`, so that `/admin/logs` shows amber, not green.

The operator alerts of `availability-chase` do **not** use `idempotency_key`, on purpose. They use `metadata.kind = 'operator_alert'` and `metadata.meeting_id` for a 5-day cooldown. Because of this, the task can send the low-response alert again while too few members reply for a meeting.

Do not use `summary LIKE` scans in new or updated workflows. They break easily. They also do not give the database-level guarantee of a maximum of one send, which migration 020 gives.

## Common pitfalls

- Do not put back a ceiling of 24–36h on Step 1 of `post-meeting-thanks`. That window is narrower than the `meeting-auto-advance` slack, and the task then never thanks reading groups. Keep 24h–7d and the `NOT EXISTS` filter on the send key.
- Do not think that a template is live because it renders in previews. Look at the scheduled-task spec or the slash command that sends it.
- Do not commit the `*_rendered.*` preview files.
- Do not use `render()` or `render_pair()` for `welcome-availability`. Block markers that are not resolved would go out. Use `compose()`.
- `generate_prerequisites --mode render` puts in the shared fragments. If a `__WORDMARK_BLOCK__` or `__CTA_BLOCK__` string is still in `html`, the CLI now gives an error. Do not make a draft that goes around that error.
- `/wids-add-member` cannot send. Do not offer `reply send`. Open the Gmail draft. Do not write the chase idempotency key for a draft that nobody sent.
- The portal uses a `paper_companions` row as the current source of truth, and makes `/papers/<paper_id>` from it. The current reminder task specs still read `papers.companion_url`. If that old field is null, those emails leave out or replace the preview link, also when the portal companion exists. For the welcome paper card, make sure that `paper_companions.payload` exists before you keep `paper_card` on. In the two paths, do not use the old `/papers/<slug>/companion` shape.
- The change of quote in the magic-link email is manual in Supabase. It is separate from the structured quote pool that the other templates use.
- Claims about client behavior (loss of the mark, the compose cleaner) go in `docs/runbooks/email-client-behavior.md`, not in template head comments.
