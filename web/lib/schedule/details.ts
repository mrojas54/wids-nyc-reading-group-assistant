// What the schedule page's "Meeting details" card says and allows, as a pure
// function of the same props the card gets. The card only lays this out, so
// every rule (which warnings show, when the booking button unlocks, how the
// counts read) is unit-tested here without rendering.
import { formatDayShort, parseTimeLabel } from "./format";
import type { ScheduleMeeting } from "./loadPoll";
import type { CandidateDay, Poll } from "./poll";

export type DraftState = "idle" | "saved" | "failed";

/** What scheduleMeeting (app/admin/schedule/actions.ts) hands back. */
export type ScheduleResult =
  | {
      ok: true;
      scheduledAt: string;
      /** False while createCalendarEventAndSendInvites is a stub. */
      inviteSent: boolean;
      /** Active members on the roster — who the invite goes (or will go) to. */
      total: number;
    }
  | { ok: false; message: string };

export type ScheduledBooking = Extract<ScheduleResult, { ok: true }>;

export type DetailsInput = {
  meeting: ScheduleMeeting;
  poll: Poll;
  selected: CandidateDay | null;
  time: string;
  location: string;
  draftState: DraftState;
  result: ScheduleResult | null;
  pending: boolean;
};

export type DetailsView = {
  dateLabel: string;
  summary: string;
  /** Wheat notes above the fields, in display order. */
  notes: string[];
  timeError: string | null;
  /** Set once the booking went through: the fields lock and the footer shows it. */
  scheduled: ScheduledBooking | null;
  /** Footer error lines, shown only while not yet scheduled. */
  errors: string[];
  saveDraftLabel: string;
  saveDraftDisabled: boolean;
  scheduleLabel: string;
  scheduleDisabled: boolean;
};

function hasnt(count: number): string {
  return `${count} ${count === 1 ? "hasn’t" : "haven’t"} answered`;
}

function summaryLine(poll: Poll, selected: CandidateDay | null): string {
  if (!selected) {
    return poll.candidates.length > 0
      ? "Tap an evening on the calendar."
      : "No one has answered the poll yet.";
  }
  const unanswered = poll.unansweredNames.length;
  const free = `${selected.freeCount} of ${poll.answered} free`;
  return unanswered > 0 ? `${free} · ${hasnt(unanswered)}` : free;
}

function leaderNotes(meeting: ScheduleMeeting, poll: Poll, selected: CandidateDay | null): string[] {
  const notes: string[] = [];
  if (selected?.leader === "busy" && poll.leaderName) {
    notes.push(`Heads up — ${poll.leaderName}, who leads this paper, isn’t free that evening.`);
  }
  if (meeting.leader_id != null && !poll.leaderAnswered && meeting.leader_name) {
    notes.push(`${meeting.leader_name}, who leads this paper, hasn’t answered the poll yet.`);
  }
  return notes;
}

export function detailsView(input: DetailsInput): DetailsView {
  const { meeting, poll, selected, time, location, draftState, result, pending } = input;
  const timeParts = parseTimeLabel(time);
  const readyToBook = meeting.leader_id != null && meeting.paper != null;

  const notes = leaderNotes(meeting, poll, selected);
  if (!readyToBook) notes.push("Pick a leader and paper first — /wids-pick-leader and /wids-find-paper.");

  const errors: string[] = [];
  if (result && !result.ok) errors.push(result.message);
  if (draftState === "failed") errors.push("Couldn’t save a draft in this browser.");

  return {
    dateLabel: selected ? formatDayShort(selected.day) : "Pick an evening",
    summary: summaryLine(poll, selected),
    notes,
    timeError: time.trim() && !timeParts ? "Use a time like 7:00 PM." : null,
    scheduled: result?.ok === true ? result : null,
    errors,
    saveDraftLabel: draftState === "saved" ? "Draft saved" : "Save draft",
    saveDraftDisabled: pending || draftState === "saved",
    scheduleLabel: pending ? "Scheduling…" : "Schedule and send invite",
    scheduleDisabled: pending || !selected || !timeParts || !location.trim() || !readyToBook,
  };
}

/** The success banner's line when the invite went out. */
export function inviteSentLine(total: number): string {
  if (total === 0) return "There are no active members to invite yet.";
  if (total === 1) return "The invite is on its way to the 1 active member.";
  return `The invite is on its way to all ${total} members.`;
}
