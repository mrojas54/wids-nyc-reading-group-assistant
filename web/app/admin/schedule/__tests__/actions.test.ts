import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, fail, fakeSupabase, has, ok, type Query, type Response } from "@/lib/schedule/__tests__/fakeSupabase";
import { nyDayAtTime, nyDayKey } from "@/lib/time";

// actions.ts pulls in next/cache, the operator gate, the service client and
// the command_log writer: all mocked, so these tests exercise only the
// action's own validation, write order and logging.
const { logServerAction, revalidatePath, requireOperatorRole, createCalendarEventAndSendInvites, googleInviteConfig } = vi.hoisted(() => ({
  logServerAction: vi.fn(),
  revalidatePath: vi.fn(),
  requireOperatorRole: vi.fn(),
  createCalendarEventAndSendInvites: vi.fn(),
  googleInviteConfig: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/schedule/invites", () => ({ createCalendarEventAndSendInvites }));
vi.mock("@/lib/schedule/google", () => ({ googleInviteConfig }));
vi.mock("@/lib/log", () => ({ logServerAction }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/auth/requireOperatorRole", () => ({ requireOperatorRole }));

let svc: ReturnType<typeof fakeSupabase>;
vi.mock("@/lib/supabase/service", () => ({
  createSupabaseServiceClient: () => svc.client,
}));

import { requestAvailabilityReminder, retryMeetingInvitations, scheduleMeeting } from "../actions";

const PREP_MEETING = {
  id: 41,
  type: "reading_group",
  status: "prep",
  leader_id: 1,
  paper_id: 7,
  planned_by_admin_id: 3,
  members: { name: "Maya" },
  papers: { title: "Attention Is All You Need" },
};
// Availability rows store 6 PM New York as range_start.
const OCT_15_6PM = "2026-10-15T22:00:00.000Z";
const ROSTER = [
  { id: 1, email: "maya@example.org" },
  { id: 2, email: "priya@example.org" },
];
const INPUT = { meetingId: 41, day: "2026-10-15", time: "7:00 PM", location: "  Think Coffee  " };

type Overrides = Partial<{
  meeting: Response;
  availability: Response;
  blackouts: Response;
  update: Response;
  roster: Response;
  attendance: Response;
}>;

function setup(o: Overrides = {}) {
  svc = fakeSupabase((q: Query) => {
    if (q.table === "meetings") {
      if (has(q, "update")) return o.update ?? ok([{ id: 41 }]);
      return o.meeting ?? ok(PREP_MEETING);
    }
    if (q.table === "availability") return o.availability ?? ok([{ range_start: OCT_15_6PM }]);
    if (q.table === "blackout_periods") return o.blackouts ?? ok([]);
    if (q.table === "members") return o.roster ?? ok(ROSTER);
    if (q.table === "meeting_attendance") return o.attendance ?? ok(null);
    throw new Error(`unexpected table ${q.table}`);
  });
}

const queriesOn = (table: string) => svc.queries.filter((q) => q.table === table);
const updateQuery = () => queriesOn("meetings").find((q) => has(q, "update"));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
  googleInviteConfig.mockReset();
  createCalendarEventAndSendInvites.mockReset();
  createCalendarEventAndSendInvites.mockResolvedValue({ sent: false, reason: "Integration needs attention." });
  logServerAction.mockReset();
  revalidatePath.mockReset();
  requireOperatorRole.mockReset();
  requireOperatorRole.mockResolvedValue({ userId: "u-1" });
  setup();
});
afterEach(() => vi.useRealTimers());

describe("scheduleMeeting", () => {
  it("refuses anyone the operator gate rejects, before touching the database", async () => {
    requireOperatorRole.mockRejectedValue(new Error("forbidden"));
    const r = await scheduleMeeting(INPUT);
    expect(r).toEqual({ ok: false, message: "Only the operator can schedule meetings." });
    expect(svc.queries).toHaveLength(0);
  });

  it.each([
    [{ day: "Oct 15" }, "Pick an evening from the poll first.", "day"],
    [{ time: "evening" }, "Enter a start time like 7:00 PM.", "time"],
    [{ location: "   " }, "Enter a location.", "location"],
  ])("rejects bad input %o without a query", async (patch, message, field) => {
    const r = await scheduleMeeting({ ...INPUT, ...patch });
    expect(r).toEqual({ ok: false, message, field });
    expect(svc.queries).toHaveLength(0);
  });

  it("books the evening: guarded update, one attendance row per member, needs_action log", async () => {
    const r = await scheduleMeeting(INPUT);
    const scheduledAt = nyDayAtTime("2026-10-15", 19, 0);
    expect(r).toEqual({ ok: true, scheduledAt, inviteSent: false, total: 2 });

    const update = updateQuery();
    expect(call(update, "update")).toEqual([
      { scheduled_at: scheduledAt, location: "Think Coffee", status: "scheduled", portal_invite_status: "pending" },
    ]);
    // status='prep' in the WHERE is what makes a double submit a no-op.
    expect(update?.calls.filter((c) => c.method === "eq").map((c) => c.args)).toEqual([
      ["id", 41],
      ["status", "prep"],
    ]);

    expect(call(queriesOn("meeting_attendance")[0], "upsert")).toEqual([
      [
        { meeting_id: 41, member_id: 1, rsvp_status: "no_response" },
        { meeting_id: 41, member_id: 2, rsvp_status: "no_response" },
      ],
      { onConflict: "meeting_id,member_id", ignoreDuplicates: true },
    ]);

    expect(logServerAction).toHaveBeenCalledTimes(1);
    const [name, status, summary, , extra] = logServerAction.mock.calls[0];
    expect([name, status]).toEqual(["scheduleMeeting", "needs_action"]);
    expect(summary).toContain("NOT sent");
    expect(extra).toMatchObject({
      actor: "member:u-1",
      metadata: { kind: "schedule_meeting", meeting_id: 41, invite_sent: false, attendees: 2 },
    });
    expect(revalidatePath.mock.calls.map((c) => c[0])).toEqual([
      "/dashboard",
      "/me/rsvps",
      "/admin/schedule",
    ]);
  });

  it("reports provider acceptance only after the sender saves its receipts", async () => {
    createCalendarEventAndSendInvites.mockResolvedValue({ sent: true, calendarEventId: "event-41", calendarHtmlLink: "https://calendar.google.com/event/41" });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: true, inviteSent: true });
    expect(createCalendarEventAndSendInvites).toHaveBeenCalledWith(expect.objectContaining({ meetingId: 41, attendeeEmails: ROSTER.map((m) => m.email) }));
    expect(logServerAction.mock.calls[0][1]).toBe("success");
  });

  const acceptedBooking = {
    ...PREP_MEETING, status: "scheduled", scheduled_at: "2026-10-15T23:00:00+00:00",
    location: "Think Coffee", portal_invite_status: "accepted", calendar_event_id: "event-41",
    calendar_html_link: "https://calendar.google.com/event/41",
    meeting_invitation_deliveries: [{ status: "sent" }, { status: "sent" }],
  };

  it("returns the saved confirmation for an identical repeated booking without sending again", async () => {
    setup({ meeting: ok(acceptedBooking) });
    expect(await scheduleMeeting(INPUT)).toEqual({
      ok: true, scheduledAt: acceptedBooking.scheduled_at, inviteSent: true, total: 2,
    });
    expect(updateQuery()).toBeUndefined();
    expect(queriesOn("meeting_attendance")).toHaveLength(0);
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/admin/schedule");
  });

  it.each(["pending", "needs_action"])("keeps a repeated %s booking saved and locked without another send", async (status) => {
    setup({ meeting: ok({ ...acceptedBooking, portal_invite_status: status }) });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: false, saved: true });
    expect(updateQuery()).toBeUndefined();
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });

  it("does not confirm a different date or venue as the requested booking", async () => {
    setup({ meeting: ok({ ...acceptedBooking, location: "Another venue" }) });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: false, saved: true });
    expect(updateQuery()).toBeUndefined();
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });

  it("does not turn incomplete delivery receipts into an accepted confirmation", async () => {
    setup({ meeting: ok({ ...acceptedBooking, meeting_invitation_deliveries: [{ status: "unknown" }] }) });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: false, saved: true });
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });

  it("reads the winner's saved confirmation when a concurrent booking wins the guarded update", async () => {
    let reads = 0;
    svc = fakeSupabase((q) => {
      if (q.table === "meetings") return has(q, "update") ? ok([]) : ok(reads++ === 0 ? PREP_MEETING : acceptedBooking);
      if (q.table === "availability") return ok([{ range_start: OCT_15_6PM }]);
      if (q.table === "blackout_periods") return ok([]);
      throw new Error(`unexpected table ${q.table}`);
    });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: true, inviteSent: true, total: 2 });
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
    expect(queriesOn("meeting_attendance")).toHaveLength(0);
  });

  it("restricts a test meeting to its saved recipient instead of the active roster", async () => {
    setup({ meeting: ok({ ...PREP_MEETING, test_recipient_id: 2 }), roster: ok([ROSTER[1]]) });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: true, total: 1 });
    const roster = queriesOn("members")[0];
    expect(roster.calls.filter((c) => c.method === "eq").map((c) => c.args)).toContainEqual(["id", 2]);
    expect(createCalendarEventAndSendInvites).toHaveBeenCalledWith(expect.objectContaining({ attendeeEmails: ["priya@example.org"], paperTitle: "TEST — Attention Is All You Need" }));
    expect(call(queriesOn("meeting_attendance")[0], "upsert")?.[0]).toEqual([{ meeting_id: 41, member_id: 2, rsvp_status: "no_response" }]);
  });

  it("does not send a test meeting when its recipient cannot be resolved exactly", async () => {
    setup({ meeting: ok({ ...PREP_MEETING, test_recipient_id: 2 }), roster: ok([]) });
    expect(await scheduleMeeting(INPUT)).toMatchObject({ ok: false, saved: true });
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });

  it("does not save a booking when sender configuration is missing", async () => {
    googleInviteConfig.mockImplementation(() => { throw new Error("Sender not configured."); });
    expect(await scheduleMeeting(INPUT)).toEqual({ ok: false, message: "Sender not configured." });
    expect(updateQuery()).toBeUndefined();
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });

  it("rejects a past meeting before saving it", async () => {
    vi.setSystemTime(new Date("2026-10-16T12:00:00Z"));
    expect(await scheduleMeeting(INPUT)).toEqual({ ok: false, message: "Choose a future evening for the meeting.", field: "day" });
    expect(updateQuery()).toBeUndefined();
  });

  it("skips the attendance upsert when the roster is empty", async () => {
    setup({ roster: ok([]) });
    const r = await scheduleMeeting(INPUT);
    expect(r).toMatchObject({ ok: true, total: 0 });
    expect(queriesOn("meeting_attendance")).toHaveLength(0);
  });

  it.each<[string, Overrides, string | { message: string; field: "day" }]>([
    ["the meeting is missing", { meeting: ok(null) }, "We couldn't find that meeting."],
    ["the meeting read fails", { meeting: fail("boom") }, "We couldn't find that meeting."],
    [
      "the meeting is already scheduled",
      { meeting: ok({ ...PREP_MEETING, status: "scheduled" }) },
      "This meeting isn't waiting to be scheduled.",
    ],
    [
      "it is a member's proposePaper placeholder",
      { meeting: ok({ ...PREP_MEETING, planned_by_admin_id: null }) },
      "This meeting isn't waiting to be scheduled.",
    ],
    [
      "it is not a reading group",
      { meeting: ok({ ...PREP_MEETING, type: "admin" }) },
      "This meeting isn't waiting to be scheduled.",
    ],
    ["no leader is picked", { meeting: ok({ ...PREP_MEETING, leader_id: null }) }, "Pick a leader and paper first."],
    ["no paper is picked", { meeting: ok({ ...PREP_MEETING, paper_id: null }) }, "Pick a leader and paper first."],
    [
      "the evening is not in the poll",
      { availability: ok([{ range_start: "2026-10-16T22:00:00.000Z" }]) },
      { message: "That evening isn't in the poll.", field: "day" },
    ],
    ["the poll read fails", { availability: fail("boom") }, "We couldn't read the poll — try again."],
    [
      "the blackout read fails",
      { blackouts: fail("boom") },
      "We couldn't read the blackout windows — try again.",
    ],
    [
      "the evening falls in a blackout",
      { blackouts: ok([{ range_start: "2026-10-15T21:00:00.000Z", range_end: "2026-10-16T03:00:00.000Z" }]) },
      { message: "That evening falls in a blackout window.", field: "day" },
    ],
  ])("refuses when %s, without writing", async (_label, overrides, expected) => {
    setup(overrides);
    const r = await scheduleMeeting(INPUT);
    expect(r).toEqual({ ok: false, ...(typeof expected === "string" ? { message: expected } : expected) });
    expect(updateQuery()).toBeUndefined();
    expect(logServerAction).not.toHaveBeenCalled();
  });

  it("treats zero updated rows as someone else booking first", async () => {
    setup({ update: ok([]) });
    const r = await scheduleMeeting(INPUT);
    expect(r).toEqual({ ok: false, message: "This meeting was already scheduled." });
    expect(queriesOn("members")).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each<[string, Overrides, string, string, true | undefined]>([
    [
      "the update fails",
      { update: fail("update died") },
      "We couldn't save the meeting — try again.",
      "meeting 41",
      undefined,
    ],
    [
      "the roster read fails",
      { roster: fail("roster died") },
      "Saved the date, but couldn't read the roster for the invite.",
      "meeting 41: roster",
      true,
    ],
    [
      "the attendance upsert fails",
      { attendance: fail("upsert died") },
      "Saved the date, but couldn't open RSVPs — check the event log.",
      "meeting 41: attendance rows",
      true,
    ],
  ])("logs a failure row when %s", async (_label, overrides, message, summary, saved) => {
    setup(overrides);
    const r = await scheduleMeeting(INPUT);
    // Past the guarded update the date is saved: the message is recovery
    // instructions, flagged so the page keeps it and locks the form.
    expect(r).toEqual(saved ? { ok: false, message, saved } : { ok: false, message });
    expect(logServerAction).toHaveBeenCalledTimes(1);
    expect(logServerAction.mock.calls[0].slice(0, 3)).toEqual(["scheduleMeeting", "failure", summary]);
    // A saved date must reach the dashboard and RSVP page even when a later
    // step failed; a failed update saved nothing, so nothing is revalidated.
    expect(revalidatePath.mock.calls.map((c) => c[0])).toEqual(
      saved ? ["/dashboard", "/me/rsvps", "/admin/schedule"] : [],
    );
  });
});

describe("retryMeetingInvitations", () => {
  const booked = { ...PREP_MEETING, status: "scheduled", scheduled_at: "2026-10-15T23:00:00Z", location: "Think Coffee", calendar_event_id: "readinggroup41", portal_invite_status: "needs_action" };
  it("requires the operator role before any reads or sends", async () => {
    requireOperatorRole.mockRejectedValue(new Error("forbidden"));
    expect((await retryMeetingInvitations(41)).ok).toBe(false);
    expect(svc.queries).toHaveLength(0);
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });
  it("resumes the saved booking, without rescheduling or clearing RSVPs", async () => {
    setup({ meeting: ok(booked) });
    await retryMeetingInvitations(41);
    expect(updateQuery()).toBeUndefined();
    expect(createCalendarEventAndSendInvites).toHaveBeenCalledWith(expect.objectContaining({ scheduledAt: booked.scheduled_at, location: booked.location, calendarEventId: booked.calendar_event_id }));
    expect(call(queriesOn("meeting_attendance")[0], "upsert")?.[1]).toEqual({ onConflict: "meeting_id,member_id", ignoreDuplicates: true });
  });

  it("keeps the single-recipient boundary on a test invitation retry", async () => {
    setup({ meeting: ok({ ...booked, test_recipient_id: 2 }), roster: ok([ROSTER[1]]) });
    await retryMeetingInvitations(41);
    expect(queriesOn("members")[0].calls.filter((c) => c.method === "eq").map((c) => c.args)).toContainEqual(["id", 2]);
    expect(createCalendarEventAndSendInvites).toHaveBeenCalledWith(expect.objectContaining({ attendeeEmails: ["priya@example.org"] }));
  });
  it.each([
    { ...booked, portal_invite_status: null },
    { ...booked, planned_by_admin_id: null },
    { ...booked, status: "prep" },
    { ...booked, scheduled_at: "2026-09-15T23:00:00Z" },
  ])("does not send for a historical, unowned, prep or past booking", async (meeting) => {
    setup({ meeting: ok(meeting) });
    expect((await retryMeetingInvitations(41)).ok).toBe(false);
    expect(createCalendarEventAndSendInvites).not.toHaveBeenCalled();
  });
});

describe("requestAvailabilityReminder", () => {
  it("refuses anyone the operator gate rejects", async () => {
    requireOperatorRole.mockRejectedValue(new Error("forbidden"));
    const r = await requestAvailabilityReminder(41);
    expect(r).toEqual({ ok: false, message: "Only the operator can schedule meetings." });
    expect(svc.queries).toHaveLength(0);
  });

  it.each([
    ["missing", ok(null)],
    ["no longer in prep", ok({ id: 41, status: "scheduled" })],
  ])("refuses when the meeting is %s", async (_label, meeting) => {
    setup({ meeting });
    const r = await requestAvailabilityReminder(41);
    expect(r).toEqual({ ok: false, message: "This poll isn't open any more." });
    expect(logServerAction).not.toHaveBeenCalled();
  });

  it("logs one needs_action row per meeting per NY day", async () => {
    setup({ meeting: ok({ id: 41, status: "prep" }) });
    const r = await requestAvailabilityReminder(41);
    expect(r).toEqual({ ok: true, mode: "logged" });
    expect(logServerAction).toHaveBeenCalledTimes(1);
    const [name, status, , , extra] = logServerAction.mock.calls[0];
    expect([name, status]).toEqual(["requestAvailabilityReminder", "needs_action"]);
    expect(extra).toMatchObject({
      actor: "member:u-1",
      idempotencyKey: `availability-reminder-request:meeting=41:day=${nyDayKey(new Date())}`,
      metadata: { kind: "availability_reminder_requested", meeting_id: 41 },
    });
  });
});
