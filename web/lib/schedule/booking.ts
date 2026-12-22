// The checks scheduleMeeting (app/admin/schedule/actions.ts) makes before it
// writes, and the log line it writes after, as pure functions of the rows it
// read. The action keeps only the reads and writes, in order, so each rule
// here is unit-tested without a fake database.
import { isDayBlackedOut, type BlackoutPeriod } from "@/lib/blackout";
import { nyDayKey } from "@/lib/time";
import type { ScheduleResult } from "./details";
import { parseDayKey, parseTimeLabel, type TimeParts } from "./format";

export type ScheduleFailure = Extract<ScheduleResult, { ok: false }>;

export type ScheduleInput = {
  meetingId: number;
  /** YYYY-MM-DD, one of the poll's candidate evenings. */
  day: string;
  /** As typed: "7:00 PM". */
  time: string;
  location: string;
};

export type BookingFields = { day: string; time: TimeParts; location: string };

/** The typed fields, checked before any query. */
export function parseBookingInput(input: ScheduleInput): BookingFields | ScheduleFailure {
  if (!parseDayKey(input.day)) {
    return { ok: false, message: "Pick an evening from the poll first.", field: "day" };
  }
  const time = parseTimeLabel(input.time);
  if (!time) return { ok: false, message: "Enter a start time like 7:00 PM.", field: "time" };
  const location = input.location.trim();
  if (!location) return { ok: false, message: "Enter a location.", field: "location" };
  return { day: input.day, time, location };
}

/** The columns of the meeting row the checks read. */
export type BookableMeeting = {
  type: string;
  status: string;
  leader_id: number | null;
  paper_id: number | null;
  planned_by_admin_id: number | null;
};

/**
 * Only an operator-planned reading group still in prep, with a leader and a
 * paper, can be booked. A member's proposePaper placeholder has no
 * planned_by_admin_id and is not the operator's to book here.
 */
export function bookableMeetingFailure(meeting: BookableMeeting): ScheduleFailure | null {
  if (meeting.type !== "reading_group" || meeting.status !== "prep" || meeting.planned_by_admin_id == null) {
    return { ok: false, message: "This meeting isn't waiting to be scheduled." };
  }
  if (meeting.leader_id == null || meeting.paper_id == null) {
    return { ok: false, message: "Pick a leader and paper first." };
  }
  return null;
}

/**
 * The evening has to be one someone actually marked, and not since blacked
 * out. The calendar greys both, but the client is not the gate.
 */
export function eveningFailure(
  day: string,
  availability: ReadonlyArray<{ range_start: string }>,
  blackouts: BlackoutPeriod[],
): ScheduleFailure | null {
  if (!availability.some((r) => nyDayKey(r.range_start) === day)) {
    return { ok: false, message: "That evening isn't in the poll.", field: "day" };
  }
  if (isDayBlackedOut(day, blackouts)) {
    return { ok: false, message: "That evening falls in a blackout window.", field: "day" };
  }
  return null;
}

/** The command_log summary for a booking, sent or not. */
export function bookingLogSummary(args: {
  meetingId: number;
  scheduledAt: string;
  location: string;
  attendees: number;
  invite: { sent: true } | { sent: false; reason: string };
}): string {
  const { meetingId, scheduledAt, location, attendees, invite } = args;
  const booked = `Scheduled reading_group ${meetingId} at ${scheduledAt} at ${location}`;
  return invite.sent
    ? `${booked}; Google accepted invitations for ${attendees} members; recipient delivery unverified`
    : `${booked} — invitations NOT sent to everyone: ${invite.reason}`;
}
