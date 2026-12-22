import { describe, expect, it } from "vitest";

import { detailsView, inviteSentLine, resultAfterEdit, type DetailsInput, type ScheduleResult } from "../details";
import type { ScheduleMeeting } from "../loadPoll";
import { buildPoll, findCandidate } from "../poll";
import { LEADER_ID, MEMBERS, OCT, RESPONSES } from "./fixture";

const meeting: ScheduleMeeting = {
  id: 41,
  created_at: "2026-09-27T14:00:00.000Z",
  leader_id: LEADER_ID,
  leader_name: "Maya",
  paper: { id: 7, title: "Paper", authors: [], year: 2017, url: null, hasPaperPal: false },
};
const poll = buildPoll({ members: MEMBERS, responses: RESPONSES, leaderId: LEADER_ID });

function input(overrides: Partial<DetailsInput> = {}): DetailsInput {
  return {
    meeting,
    poll,
    selected: findCandidate(poll, OCT(15)),
    time: "7:00 PM",
    location: "Library",
    draftState: "idle",
    result: null,
    pending: false,
    ...overrides,
  };
}

describe("detailsView", () => {
  it("is ready to book a good evening with no notes", () => {
    const v = detailsView(input());
    expect(v.dateLabel).toBe("Thu, Oct 15");
    expect(v.summary).toBe("7 of 8 free · 2 haven’t answered");
    expect(v.notes).toEqual([]);
    expect(v.timeError).toBeNull();
    expect(v.errors).toEqual([]);
    expect(v.scheduled).toBeNull();
    expect(v.scheduleDisabled).toBe(false);
    expect(v.scheduleLabel).toBe("Schedule and send invite");
    expect(v.saveDraftLabel).toBe("Save draft");
    expect(v.saveDraftDisabled).toBe(false);
  });

  it("drops the unanswered clause once everyone answered", () => {
    const all = buildPoll({ members: MEMBERS.slice(0, 8), responses: RESPONSES, leaderId: LEADER_ID });
    expect(detailsView(input({ poll: all, selected: findCandidate(all, OCT(15)) })).summary).toBe("7 of 8 free");
  });

  it("explains the empty date for a poll with and without candidates", () => {
    expect(detailsView(input({ selected: null })).summary).toBe("Tap an evening on the calendar.");
    const empty = buildPoll({ members: MEMBERS, responses: [], leaderId: LEADER_ID });
    const v = detailsView(input({ poll: empty, selected: null }));
    expect(v.dateLabel).toBe("Pick an evening");
    expect(v.summary).toBe("No one has answered the poll yet.");
    expect(v.scheduleDisabled).toBe(true);
  });

  it("orders the notes leader-busy, leader-unanswered, not-ready", () => {
    expect(detailsView(input({ selected: findCandidate(poll, OCT(6)) })).notes).toEqual([
      "Heads up — Maya, who leads this paper, isn’t free that evening.",
    ]);
    const noLeaderAnswer = buildPoll({
      members: MEMBERS,
      responses: RESPONSES.filter((r) => r.member_id !== LEADER_ID),
      leaderId: LEADER_ID,
    });
    const v = detailsView(
      input({ poll: noLeaderAnswer, selected: noLeaderAnswer.candidates[0], meeting: { ...meeting, paper: null } }),
    );
    expect(v.notes).toEqual([
      "Maya, who leads this paper, hasn’t answered the poll yet.",
      "Pick a leader and paper first — /wids-pick-leader and /wids-find-paper.",
    ]);
    expect(v.scheduleDisabled).toBe(true);
  });

  it("raises no leader note while no leader is picked", () => {
    const leaderless = buildPoll({ members: MEMBERS, responses: RESPONSES, leaderId: null });
    const v = detailsView(
      input({ poll: leaderless, selected: findCandidate(leaderless, OCT(6)), meeting: { ...meeting, leader_id: null, leader_name: null } }),
    );
    expect(v.notes).toEqual(["Pick a leader and paper first — /wids-pick-leader and /wids-find-paper."]);
  });

  it.each([
    ["no evening", { selected: null }],
    ["a bad time", { time: "nineish" }],
    ["an empty time", { time: "  " }],
    ["a blank venue", { location: " \t" }],
    ["a pending booking", { pending: true }],
    ["no paper", { meeting: { ...meeting, paper: null } }],
    ["no leader", { meeting: { ...meeting, leader_id: null } }],
  ] as const)("blocks scheduling with %s", (_label, overrides) => {
    expect(detailsView(input(overrides)).scheduleDisabled).toBe(true);
  });

  it("only calls a non-blank time malformed", () => {
    expect(detailsView(input({ time: "nineish" })).timeError).toBe("Use a time like 7:00 PM.");
    expect(detailsView(input({ time: "  " })).timeError).toBeNull();
  });

  it("collects footer errors and draft state", () => {
    const v = detailsView(input({ result: { ok: false, message: "Nope." }, draftState: "failed" }));
    expect(v.errors).toEqual(["Nope.", "Couldn’t save a draft in this browser."]);
    expect(v.scheduled).toBeNull();
    const saved = detailsView(input({ draftState: "saved" }));
    expect(saved.saveDraftLabel).toBe("Draft saved");
    expect(saved.saveDraftDisabled).toBe(true);
    const pending = detailsView(input({ pending: true }));
    expect(pending.scheduleLabel).toBe("Scheduling…");
    expect(pending.saveDraftDisabled).toBe(true);
  });

  it("hands back the booking once it went through, and locks the form", () => {
    const booking = { ok: true as const, scheduledAt: "2026-10-15T23:00:00.000Z", inviteSent: true, total: 3 };
    const v = detailsView(input({ result: booking }));
    expect(v.scheduled).toBe(booking);
    expect(v.locked).toBe(true);
  });

  it("locks the form after a partial save but keeps its message in the footer", () => {
    const v = detailsView(
      input({ result: { ok: false, message: "Saved the date, but couldn't open RSVPs — check the event log.", saved: true } }),
    );
    expect(v.scheduled).toBeNull();
    expect(v.locked).toBe(true);
    expect(v.errors).toEqual(["Saved the date, but couldn't open RSVPs — check the event log."]);
    expect(v.scheduleDisabled).toBe(true);
    expect(v.saveDraftDisabled).toBe(true);
  });

  it("leaves the form open after an ordinary failure", () => {
    expect(detailsView(input({ result: { ok: false, message: "Nope." } })).locked).toBe(false);
  });
});

describe("inviteSentLine", () => {
  it("reads right for none, one and many members", () => {
    expect(inviteSentLine(0)).toBe("There are no active members to invite yet.");
    expect(inviteSentLine(1)).toContain("for the 1 active member. Recipient delivery still needs verification.");
    expect(inviteSentLine(10)).toContain("for all 10 members. Recipient delivery still needs verification.");
  });
});

describe("resultAfterEdit", () => {
  const timeError: ScheduleResult = { ok: false, message: "Enter a start time like 7:00 PM.", field: "time" };
  const venueError: ScheduleResult = { ok: false, message: "Enter a location.", field: "location" };
  const blackout: ScheduleResult = { ok: false, message: "That evening falls in a blackout window.", field: "day" };
  const readFailed: ScheduleResult = { ok: false, message: "We couldn't read the poll — try again." };
  const partial: ScheduleResult = { ok: false, message: "Saved the date, but couldn't read the roster for the invite.", saved: true };
  const booked: ScheduleResult = { ok: true, scheduledAt: "2026-10-15T23:00:00.000Z", inviteSent: false, total: 10 };

  it("clears an error only when the edit is to the field it names", () => {
    expect(resultAfterEdit(timeError, "time")).toBeNull();
    expect(resultAfterEdit(timeError, "location")).toBe(timeError);
    expect(resultAfterEdit(venueError, "location")).toBeNull();
    expect(resultAfterEdit(venueError, "time")).toBe(venueError);
  });

  it("keeps a blackout warning through time and venue edits", () => {
    expect(resultAfterEdit(blackout, "time")).toBe(blackout);
    expect(resultAfterEdit(blackout, "location")).toBe(blackout);
    expect(resultAfterEdit(blackout, "day")).toBeNull();
  });

  it("keeps errors no edit can fix, partial saves and successes", () => {
    expect(resultAfterEdit(readFailed, "time")).toBe(readFailed);
    for (const field of ["day", "time", "location"] as const) {
      expect(resultAfterEdit(partial, field)).toBe(partial);
      expect(resultAfterEdit(booked, field)).toBe(booked);
    }
    expect(resultAfterEdit(null, "time")).toBeNull();
  });
});
