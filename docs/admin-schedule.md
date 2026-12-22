# /admin/schedule — scheduling the next reading group

The operator's view of the availability poll: a month calendar where each
candidate evening shows how many members are free, a hero card for the next
paper, and a details card that books the meeting. Built from the Claude
Design canvas "Schedule the next meeting" (Sep 2026) against the WiDS NYC
design system.

## Who sees it

Operator or admin only (`requireOperatorRole`, `canScheduleMeeting`). Leaders
pick papers; the date, venue and invite are the operator's call. Members are
redirected to the dashboard. The dashboard shows a "Schedule the next
meeting" link to those roles while a reading group is in prep.

## What it reads

Everything through the service client (`lib/schedule/loadPoll.ts`), because
`availability` is select-own under RLS and `members.active` sits outside the
authenticated column grant:

- The cycle's canonical `reading_group` meeting in `prep` with
  `planned_by_admin_id IS NOT NULL` — the same row `/wids-schedule-reading-group`
  Step 1 lands on, never a member's proposePaper placeholder.
- Its leader and paper (title, authors, year, url, whether a Paper Pal exists).
- The active roster, and every `availability` row for the meeting collapsed to
  its New York day.
- `blackout_periods`, so a marked evening that has since been blacked out is
  dropped from the poll.
- The last booked reading group's `location`, as the default venue.

The poll model (`lib/schedule/poll.ts`) is pure: one `CandidateDay` per marked
evening carries the free count, the free and not-free name lists and the
leader's status, so the cell, the details card and the heads-up note cannot
disagree. The leader is a member like any other — her answer is in the counts.

## Rules drawn from the design

- Heat tiers are absolute: 3 or fewer (paper), 4 to 5 (sage-50), 6
  (sage-100), 7 or more (sage-200). Counts on tinted cells use `fg-2`;
  `fg-3` fails 4.5:1 on the tints.
- Tint is reserved for evenings the leader can make. When she answered but
  did not mark an evening, the cell is paper with a dashed `paper-400` border
  and a third line "<Leader> not free". If she has not answered, nothing is
  dashed and the details card says so.
- The page opens on the most-free evening the leader can make, earliest on a
  tie (`bestCandidate`).
- Cells are real buttons with `aria-pressed` and a full label:
  `Thu, Oct 15: 7 of 8 free, Maya who leads is not free, selected`.
- Days outside the poll are plain, non-interactive and `aria-hidden`.

## What "Schedule and send invite" does

`scheduleMeeting` in `app/admin/schedule/actions.ts` makes the same row
changes as `/wids-schedule-reading-group` Step 6: `scheduled_at`, `location`,
`status='scheduled'` (guarded on `status='prep'` so only one submission writes),
then a `no_response` attendance row per active member. It then calls
`createCalendarEventAndSendInvites` in `lib/schedule/invites.ts`.

The browser claims a submission synchronously, before React paints the pending
button. A repeated matching booking POST returns its saved confirmation only
when the saved date/venue, Calendar receipt and accepted email journal agree.
It performs no attendance writes or provider calls. An unfinished booking or
a different date/venue stays saved and locked with recovery instructions.
If another request wins the guarded update, the loser reads that saved result.
An interrupted response asks the operator to reload durable progress rather
than sending another booking. Each new prep meeting gets fresh form state;
the previous meeting's confirmation remains above it after revalidation.

The sender uses Google Calendar and Gmail REST APIs with a dedicated operator
OAuth grant. It creates a 90-minute event with all active members as attendees
and `sendUpdates=all`, saves `calendar_event_id` / `calendar_html_link`, then
sends each member a separate multipart RSVP email. The link lands at
`/me/rsvps`, which requires sign-in and lists the saved upcoming meeting.
The HTML and text email bodies are composed in `web/lib/schedule/invitationEmail.ts`;
they have no unresolved template markers, comments, remote images, or auth tokens.

The event uses a stable `readinggroup<meeting-id>` id. A later attempt reads
that same event and checks its meeting identity, time, venue and attendees;
it does not create or update a second event. A missing saved event or mismatched
event requires operator review. The action rejects past start times and checks
configuration before booking.

Migration `041` adds `meetings.portal_invite_status` and a service-role-only
`meeting_invitation_deliveries` journal. Before a Gmail call, a conditional
write claims that recipient. A saved Gmail message id marks provider acceptance.
An explicit rejection leaves a known-unsent `failed` attempt. A timeout, 5xx,
missing receipt, process crash, or failed receipt write leaves `unknown` or
`sending`: retries skip it until a person reconciles Sent and the recipient's
inbox. There are no automatic Gmail retries.

After reload, the schedule page reads portal invitation progress independently
of the prep poll. Its **Retry unsent invitations** action is operator-only,
uses the saved date/venue and current active roster, preserves existing RSVPs,
and skips sent/held recipients. Historical/manual bookings have NULL portal
status and cannot be re-invited through this action. An attendance failure also
leaves the portal booking visible for recovery.

`sent: true`, `portal_invite_status='accepted'`, log success, and a green
progress banner mean **provider acceptance with saved receipts**. None proves
recipient delivery. Partial progress logs `needs_action` and remains visible.

"Send reminder" is likewise a request, not a send: it logs a `needs_action`
row (one per meeting per day) for the availability-chase task's `remind`
mode. "Save draft" keeps the pencilled date, time and venue in this browser's
localStorage until the meeting is booked.

## Production setup

Apply migrations `041_portal_invitations.sql` and
`042_isolate_scheduling_acceptance.sql` before deploying this app revision.
It is additive with no backfill: one nullable meeting column, one new table,
explicit service-role grants, RLS, and a restrictive deny policy for browser roles.
The migration runner checks both empty and historical default-grant baselines,
including a second application. `schema.ts` is a scoped type overlay for this
migration; regenerate the baseline Supabase types against the applied schema
before removing that overlay.

Use a dedicated Google OAuth client and offline refresh token for the operator
account owning the WiDS group calendar. Enable **Calendar API** and **Gmail API**
in its Google Cloud project. Grant these scopes only:

- `https://www.googleapis.com/auth/calendar.events`
- `https://www.googleapis.com/auth/gmail.send`

For a grant used only by the operator who owns the sending account, use Google's
[Personal mode onboarding](https://console.cloud.google.com/auth/overview/personal)
to create a dedicated project and Desktop app client. Personal mode restricts
authorization to the original creator and has no seven-day Testing token expiry.
An existing External project cannot be converted to Personal mode. Verify the
Audience page names the intended operator and shows **Personal** before replacing
the production grant. See [Google's audience documentation](https://support.google.com/cloud/answer/15549945#user-type-personal).

Obtain the offline grant using Google's `google-auth-oauthlib` InstalledAppFlow
with PKCE and a local loopback callback, requesting only the two scopes above.
Verify token refresh and owner/writer access to the dedicated WiDS calendar.
Store client id, client secret and refresh token together as sensitive variables
in Vercel Production, then rebuild and verify the production alias. This removes
the fixed seven-day Testing expiry; normal token revocation rules still apply.
Keep the dedicated refresh token separate from the existing draft-only tooling.
Do not extract or reuse connected-app credentials.

Configure these **server-only Production** environment variables in Vercel:

| Variable | Value |
|---|---|
| `WIDS_GOOGLE_CLIENT_ID` | Dedicated OAuth client id |
| `WIDS_GOOGLE_CLIENT_SECRET` | That client's secret |
| `WIDS_GOOGLE_REFRESH_TOKEN` | Offline grant for the operator, with both scopes |
| `WIDS_CALENDAR_ID` | The dedicated WiDS group calendar id; never default to `primary` |
| `WIDS_EMAIL_FROM` | Authorized operator Gmail address, with no display name |
| `NEXT_PUBLIC_SITE_URL` | `https://wids-nyc-reading-group-assistant.vercel.app` |
| `WIDS_SCHEDULING_ENABLED` | `true` only when activation is approved and credentials are ready |

The app refuses sending on `VERCEL_ENV != production`. Local fixture tests must
use a separate calendar/mail account and test roster. Turning off
`WIDS_SCHEDULING_ENABLED` prevents new booking/sending attempts without changing
saved meetings. It does not undo notifications already accepted by Google.
Do not print secrets or write them to committed files. Vercel configuration,
production deployment, and real group sends require the explicit confirmation
described in the governing `AGENTS.md`; a passing PR does not authorize them.

## Acceptance checkpoints remain open

Keep **signed-in scheduling** and **actual invitation delivery** open until each
has its own evidence. Unit tests, a build, CI, merge, deployment, Calendar API
success, and Gmail message ids alone cannot close both checkpoints.

1. Select an operator-approved test or real meeting, its leader/paper, a future
   candidate evening outside blackouts, venue and explicit recipient roster.
   For a single-recipient acceptance meeting, service-role tooling must set
   `meetings.test_recipient_id` to the authorized member id before the meeting
   is scheduled. Migration `042` hides that meeting from other member sessions.
   The poll roster, attendance rows and Calendar/email recipients are restricted
   to that active member; an unresolved test recipient fails closed. Initial
   sends and retries both enforce the boundary. The subject/body's paper title
   is prefixed `TEST —`, and test venues never become the normal venue default.
   Leave this column NULL for ordinary full-roster meetings. Do not deactivate
   the other members or change the global roster to run an acceptance check.
2. As the signed-in operator, schedule through `/admin/schedule`. Reload and
   verify the date, venue, Calendar id/link and invitation progress from saved
   state. Verify the same meeting appears on the member dashboard and `/me/rsvps`.
3. As a signed-in recipient, follow the delivered RSVP link, save an RSVP and
   reload it. Confirm their attendance row and that another member's RSVP was
   not changed. This establishes the scheduling/RSVP workflow checkpoint.
4. Read the **recipient's received message**, not merely the sender's Sent copy.
   Verify its recipient, subject, date/time, venue, Calendar link, HTML/text and
   usable RSVP destination. Check the Calendar invitation at the recipient too.
   Record message/event ids and timestamps without tokens or unrelated mail.
   Only this can establish actual delivery.

For held Gmail attempts, compare the journal timestamp/address with Sent and
the recipient's inbox. Mark a row `sent` only with the matching Gmail message
id, or `failed` only after establishing the earlier attempt did not send.
Never reset every row or delete the journal to retry a batch. Follow live SQL
confirmation rules for any manual reconciliation.

## Poll window and close date

The calendar pages over every month members could pick in: the day the poll
opened through the end of the following month (what `/availability` shows),
stretched to cover any later evening a late answerer marked. The "Availability
closes" date is the meeting's `created_at` plus seven days, the deadline
`/wids-meeting-start` writes into the announcement email; it is derived, not
stored.

## Tests

- `lib/schedule/__tests__/poll.test.ts` — tiering, the leader-busy rule,
  free/not-free lists agreeing with counts, the default-evening derivation,
  poll window, aria labels. Uses the design's sample poll as its fixture.
- `lib/schedule/__tests__/format.test.ts` — day keys, time parsing, labels.
- `app/admin/schedule/__tests__/SchedulePage.test.tsx` — the rendered cells,
  selection, the details card, month paging, scheduling and the empty state.
