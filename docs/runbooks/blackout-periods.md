# Blackout periods runbook

A blackout period is a date range that the operator sets. During that range, the group takes a break. In a blackout period:
- **The scheduler cannot schedule a meeting.**
- **A member cannot send availability.**

The periods are in the `blackout_periods` table. Two independent parts enforce them: the scheduler and the availability portal. Because of this, a period that you add applies everywhere, and you do not need to deploy again.

## Code paths

| Code path | Role |
|---|---|
| `migrations/021_blackout_periods.sql` | Makes the `blackout_periods` table and adds the two summer-break periods of 2026. |
| `migrations/039_winter_break_2026.sql` | Sets the winter period from December 19 to January 3. Its production row went in through the Data API on November 6, 2026. |
| `web/lib/blackout.ts` | The shared overlap helper (`isDayBlackedOut`, `blackedOutDays`, type `BlackoutPeriod`). It is the single source of truth for the question "is this day blocked?". |
| `.claude/commands/wids-schedule-admin.md` | Step 2 of the scheduler removes candidate slots with a `NOT EXISTS (… blackout_periods …)` clause. |
| `.claude/commands/wids-schedule-reading-group.md` | Uses the same filter (it uses the admin Step-2 query again). |
| `web/app/availability/page.tsx` | A server component. It gets the periods through the service client and gives them to the form. |
| `web/app/availability/AvailabilityForm.tsx` → `web/components/MonthCalendar.tsx` | Shows blocked days in grey and disables them in the calendar. Members cannot select them. |
| `web/app/availability/actions.ts` (`submitAvailability`) | The final server-side check. It refuses each sent day that is in a period. |
| `tests/blackout_periods_test.sql` | A psql fixture test for the scheduler filter and the `CHECK` constraint. |
| `web/lib/__tests__/blackout.test.ts`, `web/components/__tests__/MonthCalendar.blackout.test.tsx` | Unit tests and render tests for the helper and the grey calendar. |
| `web/components/__tests__/MonthCalendar.winter.test.tsx` | Tests the winter limits, disabled clicks, form prefill, and the month horizon of the calendar. The tests use mocks for the submission and the network. |

## The most important rule: `range_end` is not included

The table keeps each period as a **half-open interval `[range_start, range_end)` in `America/New_York`**. The period includes the start. The period does **not** include the end. A day is blocked when its meeting slot overlaps the period. The test is `slot_start < range_end AND slot_end > range_start`.

**To block a day to its end, set `range_end` to midnight at the start of the *next* day.** For example, to block Aug 21 – Sep 7 (both days included), end the period at `2026-09-08 00:00`, not at `2026-09-07`.

Always write the time zone in the literal (`'2026-09-08 00:00 America/New_York'`). The database reads a timestamp with no time zone in the time zone of the session. The result is wrong by the UTC offset. During EDT, each limit moves by four hours, and you see no error.

## Production periods (verified 2026-11-06)

| id | Blocked days (included, ET) | `range_start` | `range_end` (not included) | reason |
|---|---|---|---|---|
| 1 | Jul 12 – Jul 31, 2026 | `2026-07-12 00:00 America/New_York` | `2026-08-01 00:00 America/New_York` | Summer break part 1 (Jul 12 – Jul 31, 2026) |
| 2 | Aug 21 – Sep 7, 2026 | `2026-08-21 00:00 America/New_York` | `2026-09-08 00:00 America/New_York` | Summer break part 2 (Aug 21 – Sep 7, 2026) |
| 5 | Dec 19, 2026 – Jan 3, 2027 | `2026-12-19 00:00 America/New_York` | `2027-01-04 00:00 America/New_York` | Winter break (Dec 19, 2026 – Jan 3, 2027) |

The scheduler **can book Aug 1 – Aug 20, 2026**. The `SERIAL` sequence sets the `id` values. Before you edit a row, use the view query below to make sure of the `id`.

The winter row agrees with migration `039`. But the row went in through the Data API, because the migration API timed out. A new GET showed one winter row and no change to the summer rows. The insert did not make a migration-history row. The history reads also timed out, so the history is still not reconciled. For the times and the limits of the verification, see the [production insert record](../../migrations/README.md#winter-break-production-insert-2026-11-06). When a new database runs the migrations again, it can give the row a different ID.

## When a change applies

You do not need to deploy or restart. The two enforcement points read the table live:

- **The scheduler** reads `blackout_periods` each time that `/wids-schedule-admin` or `/wids-schedule-reading-group` runs.
- **The portal** reads the table each time that it renders `/availability` (the grey calendar). It also reads the table at each `submitAvailability` call (the server-side check).

Because of this, after you add a period, the calendar shows it in grey at the next page load of the member. The server action immediately refuses an availability submission from a member if the submission includes a blocked date. This is also true when the member opened the calendar before you added the period.

## Manage periods

Only the service role can use `blackout_periods`. The `ensure_rls` event trigger enables RLS, and the table has **no policies** on purpose. Because of this, the anon key and the authenticated (browser) key cannot see the table. `command_log` works the same way. Manage the table only from a privileged context:

- the **Supabase SQL Editor** (it runs as the table owner and is not subject to RLS)
- the **Supabase MCP** `execute_sql` or `apply_migration` tools (service role)
- an authorized server-side **Data API** request with a service-role credential

No operator page or slash command manages periods. A direct Data API write does not record migration history.

### See the current periods

```sql
SELECT id,
       range_start AT TIME ZONE 'America/New_York' AS starts_et,
       range_end   AT TIME ZONE 'America/New_York' AS ends_et_exclusive,
       reason
FROM blackout_periods
ORDER BY range_start;
```

### Add a period

```sql
INSERT INTO blackout_periods (range_start, range_end, reason) VALUES
  ('2026-12-24 00:00 America/New_York',
   '2026-12-27 00:00 America/New_York',   -- exclusive → blocks Dec 24, 25, 26
   'Winter holiday 2026');
```

The `CHECK (range_end > range_start)` constraint refuses a range that is reversed or that has a length of zero. Overlapping periods are permitted, and their days combine. The overlap test asks only if *a* period covers a slot.

### Make a period longer or shorter

First, use the view query to find the `id`. Then update the limit:

```sql
UPDATE blackout_periods
SET range_end = '2026-09-15 00:00 America/New_York'   -- now blocks through Sep 14
WHERE id = 2;
```

### Remove a period

When you delete a period, its dates open again immediately for the scheduler and for submissions.

```sql
DELETE FROM blackout_periods WHERE id = 2;
```

**Warning:** Always include the `WHERE` clause. A `DELETE` with no `WHERE` removes **all** periods. That is a destructive operation. Never use it to remove one row.

## What members and operators see

- **Member, calendar:** at `/availability`, blocked days show in grey, and the member cannot click them. The member cannot add them to a submission. If a member selected days before you added a period, the form removes those days from the first selection. Because of this, the "N days selected" count agrees with the days that the member can select.
- **Member, direct submission:** a special request can skip the calendar. But `submitAvailability` refuses it with `These dates fall in a blackout window and can't be selected: <dates>`. It also writes a `command_log` `failure` row (`name='submitAvailability'`).
- **Operator, scheduler:** blocked slots never show as candidate slots. If *all* sent slots are in a period, the schedule command stops with: "All submitted availability falls within a blackout window. No bookable slot — collect availability outside the blackout, or clear the relevant `blackout_periods` row."

## The final check fails closed

The grey calendar only helps the user. If the read for the display fails, `page.tsx` uses an empty list (`?? []`). A temporary read error then shows a calendar with no grey days, not a broken page.

The **final authority** is the `submitAvailability` server action. This action **fails closed**. If it cannot read `blackout_periods`, it refuses the submission. It does not let a blocked day through.

Do not change the page read to throw an error to make it the same. The difference is on purpose.

## Troubleshooting

| Symptom | Check |
|---|---|
| The day after the planned end is still blocked | `range_end` is not included. You probably set it one day too late. To block through Sep 7, end at `Sep 8 00:00`. |
| A limit is wrong by about 4 hours | The literal had no `America/New_York`, and the database read it in a different time zone. Insert the row again with the time zone in the string. |
| The calendar shows no grey days, but the scheduler still skips slots | The page read for the display probably failed (the empty `?? []` list). The server action and the scheduler still enforce the periods. Look in `command_log` or the Supabase logs for the read error. |
| A member says that the portal refused a submission | Use the view query to make sure that the date is in a period. The server action refuses an overlap, not only an exact day. |
| The scheduler stops with "All submitted availability falls within a blackout window" | This is correct when all sent slots are in a period. Collect availability outside the period, or remove or shorten the period. |
| An insert gives `new row … violates check constraint` | `range_end` must be greater than `range_start`. |

## Local verification

The scheduler filter and the `CHECK` constraint test uses fixtures far in the future (2099). It runs in a transaction and rolls back, so it keeps no data:

```sh
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f tests/blackout_periods_test.sql
```

The last line must be `blackout_periods_test: PASS`.

To test the portal helper and the grey calendar, run from `web/`:

```sh
npm test -- blackout
npm test -- MonthCalendar.winter
```

These tests cover:
- `lib/__tests__/blackout.test.ts`: overlaps and the days at the limits
- `components/__tests__/MonthCalendar.blackout.test.tsx`: a day in a period shows as disabled, and a day in a bookable gap does not

`MonthCalendar.winter.test.tsx` covers:
- each button from December 19 to January 3
- the selection of January 4
- the blocked prefill in `AvailabilityForm`
- the November horizon

Its December fixture uses December 1 as today, so the calendar shows December and January. The test uses a mock submission and never calls it.
