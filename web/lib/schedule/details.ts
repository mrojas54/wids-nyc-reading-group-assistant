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
      /** Calendar and Gmail accepted the invitations and their receipts were saved. */
      inviteSent: boolean;
      /** Active members on the roster — who the invite goes (or will go) to. */
      total: number;
    }
  | {
      ok: false;
      message: string;
      /**
       * The one input the message is about, when it is about one: an edit to
       * that field answers it, so the page clears it then. Absent for errors
       * no edit can fix (a failed read, a meeting already booked).
       */
      field?: ScheduleField;
      /**
       * The date was saved (status 'scheduled') but a later step failed. The
       * message is the operator's recovery instructions, and a retry would
       * only hit "already scheduled", so it stays put and the form locks.
       */
      saved?: true;
    };

export type ScheduleField = "day" | "time" | "location";

/**
 * The result to keep after the operator changes one field. A failed
 * booking's message is dropped only when it is about that field and nothing
 * was saved; a success, a partial save or an unrelated error stays.
 */
export function resultAfterEdit(result: ScheduleResult | null, edited: ScheduleField): ScheduleResult | null {
  if (!result || result.ok || result.saved) return result;
  return result.field === edited ? null : result;
}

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
  /** The fields and the booking button are locked: booked, or the date saved before a later step failed. */
  locked: boolean;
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

/**
 * Booked, or the date saved before a later step failed. Either way the
 * meeting is no longer in prep, so the form locks: a retry would only
 * replace the recovery message with "already scheduled".
 */
function isLocked(result: ScheduleResult | null): boolean {
  return result != null && (result.ok || result.saved === true);
}

function footerErrors(result: ScheduleResult | null, draftState: DraftState): string[] {
  const errors: string[] = [];
  if (result && !result.ok) errors.push(result.message);
  if (draftState === "failed") errors.push("Couldn’t save a draft in this browser.");
  return errors;
}

export function detailsView(input: DetailsInput): DetailsView {
  const { meeting, poll, selected, time, location, draftState, result, pending } = input;
  const timeParts = parseTimeLabel(time);
  const readyToBook = meeting.leader_id != null && meeting.paper != null;

  const notes = leaderNotes(meeting, poll, selected);
  if (meeting.testOnly) notes.unshift("Test meeting — only the designated test recipient will be invited.");
  if (!readyToBook) notes.push("Pick a leader and paper first — /wids-pick-leader and /wids-find-paper.");

  const locked = isLocked(result);
  const errors = footerErrors(result, draftState);

  return {
    dateLabel: selected ? formatDayShort(selected.day) : "Pick an evening",
    summary: summaryLine(poll, selected),
    notes,
    timeError: time.trim() && !timeParts ? "Use a time like 7:00 PM." : null,
    scheduled: result?.ok === true ? result : null,
    locked,
    errors,
    saveDraftLabel: draftState === "saved" ? "Draft saved" : "Save draft",
    saveDraftDisabled: pending || locked || draftState === "saved",
    scheduleLabel: pending ? "Scheduling…" : "Schedule and send invite",
    scheduleDisabled: pending || locked || !selected || !timeParts || !location.trim() || !readyToBook,
  };
}

/** The success banner's line when the invite went out. */
export function inviteSentLine(total: number): string {
  if (total === 0) return "There are no active members to invite yet.";
  if (total === 1) return "Google accepted the calendar invitation and RSVP email for the 1 active member. Recipient delivery still needs verification.";
  return `Google accepted the calendar invitations and RSVP emails for all ${total} members. Recipient delivery still needs verification.`;
}
