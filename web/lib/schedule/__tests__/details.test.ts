import { describe, expect, it } from "vitest";

import { detailsView, inviteSentLine, type DetailsInput } from "../details";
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

  it("hands back the booking once it went through", () => {
    const booking = { ok: true as const, scheduledAt: "2026-10-15T23:00:00.000Z", inviteSent: true, total: 3 };
    expect(detailsView(input({ result: booking })).scheduled).toBe(booking);
  });
});

describe("inviteSentLine", () => {
  it("reads right for none, one and many members", () => {
    expect(inviteSentLine(0)).toBe("There are no active members to invite yet.");
    expect(inviteSentLine(1)).toBe("The invite is on its way to the 1 active member.");
    expect(inviteSentLine(10)).toBe("The invite is on its way to all 10 members.");
  });
});
