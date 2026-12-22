"use server";

import { revalidatePath } from "next/cache";
import { requireOperatorRole } from "@/lib/auth/requireOperatorRole";
import { createSchedulingServiceClient } from "@/lib/schedule/invitationStore";
import { googleInviteConfig } from "@/lib/schedule/google";
import { logServerAction } from "@/lib/log";
import { nyDayAtTime, nyDayKey } from "@/lib/time";
import { createCalendarEventAndSendInvites } from "@/lib/schedule/invites";
import type { ScheduleResult } from "@/lib/schedule/details";
import {
  bookableMeetingFailure,
  bookingLogSummary,
  eveningFailure,
  parseBookingInput,
  type ScheduleFailure,
  type ScheduleInput,
} from "@/lib/schedule/booking";

export type { ScheduleInput, ScheduleResult };

type Svc = ReturnType<typeof createSchedulingServiceClient>;

async function gate(): Promise<{ ok: true; actor: string } | { ok: false; message: string }> {
  try {
    const ctx = await requireOperatorRole();
    return { ok: true, actor: `member:${ctx.userId}` };
  } catch {
    return { ok: false, message: "Only the operator can schedule meetings." };
  }
}

async function logFailure(meetingId: number, step: string, error: string, actor: string): Promise<void> {
  await logServerAction("scheduleMeeting", "failure", `meeting ${meetingId}${step}`, error, { actor });
}

// Members see the date on the dashboard hero and /me/rsvps; the schedule
// page goes to its empty state once nothing is left in prep.
function revalidateBookingPages(): void {
  revalidatePath("/dashboard");
  revalidatePath("/me/rsvps");
  revalidatePath("/admin/schedule");
}

async function loadBookingMeeting(svc: Svc, meetingId: number) {
  const { data: meeting, error } = await svc
    .from("meetings")
    .select("id, type, status, leader_id, paper_id, planned_by_admin_id, scheduled_at, location, portal_invite_status, calendar_event_id, calendar_html_link, test_recipient_id, members:leader_id(name), papers:paper_id(title), meeting_invitation_deliveries(status)")
    .eq("id", meetingId)
    .maybeSingle();
  if (error || !meeting) return { ok: false, message: "We couldn't find that meeting." } as const;
  return meeting;
}

type BookingMeeting = Exclude<Awaited<ReturnType<typeof loadBookingMeeting>>, { ok: false }>;

// A repeated POST reads the durable result; it must never re-enter delivery.
function savedBooking(meeting: BookingMeeting, scheduledAt: string, location: string): ScheduleResult | null {
  if (meeting.type !== "reading_group" || meeting.status !== "scheduled"
    || meeting.planned_by_admin_id == null || !meeting.portal_invite_status) return null;
  revalidateBookingPages();
  if (new Date(meeting.scheduled_at ?? "").getTime() !== new Date(scheduledAt).getTime() || meeting.location !== location) {
    return { ok: false, saved: true, message: "This meeting is already booked for a different date or location. Review invitation progress below." };
  }
  if (meeting.portal_invite_status === "accepted" && meeting.calendar_event_id && meeting.calendar_html_link
    && meeting.meeting_invitation_deliveries.every((d) => d.status === "sent")) {
    return { ok: true, scheduledAt: meeting.scheduled_at!, inviteSent: true, total: meeting.meeting_invitation_deliveries.length };
  }
  return { ok: false, saved: true, message: "The meeting is saved. Review invitation progress below before retrying unsent invitations." };
}

async function checkEvening(svc: Svc, meetingId: number, day: string): Promise<ScheduleFailure | null> {
  const [availabilityRes, blackoutRes] = await Promise.all([
    svc.from("availability").select("range_start").eq("meeting_id", meetingId),
    svc.from("blackout_periods").select("range_start, range_end"),
  ]);
  if (availabilityRes.error) return { ok: false, message: "We couldn't read the poll — try again." };
  if (blackoutRes.error) return { ok: false, message: "We couldn't read the blackout windows — try again." };
  return eveningFailure(day, availabilityRes.data ?? [], blackoutRes.data ?? []);
}

/**
 * Opens an attendance row per active member. The date is already saved by
 * now, so a failure here is a partial save: `saved: true` tells the page to
 * keep the message and lock the form.
 */
async function openRsvps(
  svc: Svc,
  meetingId: number,
  actor: string,
  testRecipientId?: number | null,
): Promise<{ ok: true; members: Array<{ id: number; email: string }> } | ScheduleFailure> {
  let query = svc
    .from("members")
    .select("id, email")
    .eq("active", true);
  if (testRecipientId != null) query = query.eq("id", testRecipientId);
  const { data: roster, error: rosterError } = await query;
  if (rosterError) {
    await logFailure(meetingId, ": roster", rosterError.message, actor);
    return { ok: false, message: "Saved the date, but couldn't read the roster for the invite.", saved: true };
  }
  const members = roster ?? [];
  if (testRecipientId != null && (members.length !== 1 || members[0].id !== testRecipientId)) {
    return { ok: false, saved: true, message: "The test recipient could not be resolved. No invitations were sent." };
  }
  if (members.length === 0) return { ok: true, members };
  const { error } = await svc.from("meeting_attendance").upsert(
    members.map((m) => ({ meeting_id: meetingId, member_id: m.id, rsvp_status: "no_response" })),
    { onConflict: "meeting_id,member_id", ignoreDuplicates: true },
  );
  if (error) {
    await logFailure(meetingId, ": attendance rows", error.message, actor);
    return { ok: false, message: "Saved the date, but couldn't open RSVPs — check the event log.", saved: true };
  }
  return { ok: true, members };
}

/**
 * Book the reading group: the same row changes /wids-schedule-reading-group
 * Step 6 makes (scheduled_at, location, status='scheduled', an attendance row
 * per active member), then the calendar event and RSVP email through
 * createCalendarEventAndSendInvites. Receipts are persisted before success;
 * a partial send remains visible after reload and can be resumed safely.
 *
 * Service client for every write: meetings and meeting_attendance have no
 * member-facing INSERT/UPDATE policy (migrations 008, 030).
 */
export async function scheduleMeeting(input: ScheduleInput): Promise<ScheduleResult> {
  const auth = await gate();
  if (!auth.ok) return auth;

  const fields = parseBookingInput(input);
  if ("ok" in fields) return fields;
  const { day, time, location } = fields;

  const svc = createSchedulingServiceClient();
  const meeting = await loadBookingMeeting(svc, input.meetingId);
  if ("ok" in meeting) return meeting;
  const scheduledAt = nyDayAtTime(day, time.hour, time.minute);
  const saved = savedBooking(meeting, scheduledAt, location);
  if (saved) return saved;
  const meetingProblem = bookableMeetingFailure(meeting);
  if (meetingProblem) return meetingProblem;
  const eveningProblem = await checkEvening(svc, meeting.id, day);
  if (eveningProblem) return eveningProblem;

  if (new Date(scheduledAt).getTime() <= Date.now()) {
    return { ok: false, message: "Choose a future evening for the meeting.", field: "day" };
  }
  try { googleInviteConfig(); } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invitation sending is not configured." };
  }

  // status='prep' in the WHERE makes a double submit a no-op instead of a
  // second booking; zero rows back means someone else got there first.
  const { data: updated, error: updateError } = await svc
    .from("meetings")
    .update({ scheduled_at: scheduledAt, location, status: "scheduled", portal_invite_status: "pending" })
    .eq("id", meeting.id)
    .eq("status", "prep")
    .select("id");
  if (updateError) {
    await logFailure(meeting.id, "", updateError.message, auth.actor);
    return { ok: false, message: "We couldn't save the meeting — try again." };
  }
  if (!updated || updated.length === 0) {
    const winner = await loadBookingMeeting(svc, input.meetingId);
    if (!("ok" in winner)) {
      const saved = savedBooking(winner, scheduledAt, location);
      if (saved) return saved;
    }
    return { ok: false, message: "This meeting was already scheduled." };
  }

  return deliverInvitations(svc, meeting, scheduledAt, location, auth.actor);
}

type InvitationMeeting = {
  id: number;
  test_recipient_id?: number | null;
  calendar_event_id?: string | null;
  papers: { title: string } | null;
  members: { name: string } | null;
};

async function deliverInvitations(svc: Svc, meeting: InvitationMeeting, scheduledAt: string, location: string, actor: string): Promise<ScheduleResult> {
  const rsvps = await openRsvps(svc, meeting.id, actor, meeting.test_recipient_id);
  if (!rsvps.ok) {
    // The date is saved even though a later step failed, so the pages that
    // show it must not keep serving the old "in prep" state.
    revalidateBookingPages();
    return rsvps;
  }
  const { members } = rsvps;

  const invite = await createCalendarEventAndSendInvites({
    meetingId: meeting.id,
    scheduledAt,
    location,
    paperTitle: meeting.test_recipient_id != null ? `TEST — ${meeting.papers?.title ?? "Reading group"}` : meeting.papers?.title ?? null,
    leaderName: meeting.members?.name ?? null,
    attendeeEmails: members.map((m) => m.email),
    calendarEventId: meeting.calendar_event_id,
  });

  await logServerAction(
    "scheduleMeeting",
    invite.sent ? "success" : "needs_action",
    bookingLogSummary({ meetingId: meeting.id, scheduledAt, location, attendees: members.length, invite }),
    undefined,
    {
      actor,
      metadata: {
        kind: "schedule_meeting",
        meeting_id: meeting.id,
        scheduled_at: scheduledAt,
        location,
        invite_sent: invite.sent,
        provider_accepted: invite.sent,
        recipient_delivery_verified: false,
        attendees: members.length,
      },
    },
  );

  revalidateBookingPages();
  return { ok: true, scheduledAt, inviteSent: invite.sent, total: members.length };
}

/** Only resumes a portal booking, with date/venue/roster read server-side. */
export async function retryMeetingInvitations(meetingId: number): Promise<ScheduleResult> {
  const auth = await gate();
  if (!auth.ok) return auth;
  const svc = createSchedulingServiceClient();
  const { data: meeting, error } = await svc.from("meetings")
    .select("id, type, status, planned_by_admin_id, scheduled_at, location, calendar_event_id, portal_invite_status, test_recipient_id, members:leader_id(name), papers:paper_id(title)")
    .eq("id", meetingId).maybeSingle();
  if (error || !meeting || meeting.type !== "reading_group" || meeting.status !== "scheduled"
    || meeting.planned_by_admin_id == null || !meeting.portal_invite_status
    || !meeting.scheduled_at || !meeting.location || !meeting.papers || !meeting.members) {
    return { ok: false, message: "This meeting has no portal invitation to resume." };
  }
  if (new Date(meeting.scheduled_at).getTime() <= Date.now()) return { ok: false, message: "This meeting has already started. Review invitations in the event log." };
  try { googleInviteConfig(); } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invitation sending is not configured." };
  }
  return deliverInvitations(svc, meeting, meeting.scheduled_at, meeting.location, auth.actor);
}

export type ReminderResult =
  | { ok: true; mode: "sent" | "logged" }
  | { ok: false; message: string };

/**
 * "Send reminder" on the poll banner. Reminder email is drafted by the
 * availability-chase task (scheduled_tasks/availability-chase.md, reply
 * 'remind'), not by the portal, so this records the operator's request as a
 * `needs_action` row the next chase run — or the operator — can act on.
 * One row per meeting per day; a double click is a no-op.
 */
export async function requestAvailabilityReminder(meetingId: number): Promise<ReminderResult> {
  const auth = await gate();
  if (!auth.ok) return auth;

  const svc = createSchedulingServiceClient();
  const { data: meeting } = await svc
    .from("meetings")
    .select("id, status")
    .eq("id", meetingId)
    .maybeSingle();
  if (!meeting || meeting.status !== "prep") {
    return { ok: false, message: "This poll isn't open any more." };
  }

  const today = nyDayKey(new Date());
  await logServerAction(
    "requestAvailabilityReminder",
    "needs_action",
    `Operator asked for availability reminders for meeting ${meetingId} — draft them with availability-chase 'remind'`,
    undefined,
    {
      actor: auth.actor,
      idempotencyKey: `availability-reminder-request:meeting=${meetingId}:day=${today}`,
      metadata: { kind: "availability_reminder_requested", meeting_id: meetingId },
    },
  );
  return { ok: true, mode: "logged" };
}
