import { describe, expect, it } from "vitest";

import {
  bookableMeetingFailure,
  bookingLogSummary,
  eveningFailure,
  parseBookingInput,
  type BookableMeeting,
} from "../booking";

const INPUT = { meetingId: 41, day: "2026-10-15", time: "7:00 PM", location: "  Think Coffee  " };

describe("parseBookingInput", () => {
  it("parses the time and trims the venue", () => {
    expect(parseBookingInput(INPUT)).toEqual({
      day: "2026-10-15",
      time: { hour: 19, minute: 0 },
      location: "Think Coffee",
    });
  });

  it.each([
    [{ day: "Oct 15" }, { message: "Pick an evening from the poll first.", field: "day" }],
    [{ day: "" }, { message: "Pick an evening from the poll first.", field: "day" }],
    [{ time: "evening" }, { message: "Enter a start time like 7:00 PM.", field: "time" }],
    [{ location: " \t" }, { message: "Enter a location.", field: "location" }],
  ])("rejects %o naming the field", (patch, expected) => {
    expect(parseBookingInput({ ...INPUT, ...patch })).toEqual({ ok: false, ...expected });
  });

  it("reports the first bad field when several are bad, day first", () => {
    expect(parseBookingInput({ ...INPUT, day: "x", time: "y", location: "" })).toMatchObject({ field: "day" });
    expect(parseBookingInput({ ...INPUT, time: "y", location: "" })).toMatchObject({ field: "time" });
  });
});

describe("bookableMeetingFailure", () => {
  const prep: BookableMeeting = {
    type: "reading_group",
    status: "prep",
    leader_id: 1,
    paper_id: 7,
    planned_by_admin_id: 3,
  };

  it("passes an operator-planned reading group in prep with a leader and paper", () => {
    expect(bookableMeetingFailure(prep)).toBeNull();
  });

  it.each([
    ["an admin meeting", { type: "admin" }],
    ["an already scheduled meeting", { status: "scheduled" }],
    ["a member's proposePaper placeholder", { planned_by_admin_id: null }],
  ])("refuses %s", (_label, patch) => {
    expect(bookableMeetingFailure({ ...prep, ...patch })).toEqual({
      ok: false,
      message: "This meeting isn't waiting to be scheduled.",
    });
  });

  it("asks for a leader and paper before anything else is wrong with them", () => {
    const expected = { ok: false, message: "Pick a leader and paper first." };
    expect(bookableMeetingFailure({ ...prep, leader_id: null })).toEqual(expected);
    expect(bookableMeetingFailure({ ...prep, paper_id: null })).toEqual(expected);
  });

  it("calls a not-in-prep meeting unbookable even without a leader", () => {
    expect(bookableMeetingFailure({ ...prep, status: "done", leader_id: null })).toMatchObject({
      message: "This meeting isn't waiting to be scheduled.",
    });
  });
});

describe("eveningFailure", () => {
  // 6 PM New York on Oct 15 (EDT) is 22:00 UTC; on Oct 16 it is the next day.
  const marked = [{ range_start: "2026-10-15T22:00:00.000Z" }];

  it("passes a marked evening outside every blackout", () => {
    expect(eveningFailure("2026-10-15", marked, [])).toBeNull();
  });

  it("matches on the New York day, not the UTC day", () => {
    // 01:00 UTC on Oct 16 is still 9 PM on Oct 15 in New York.
    expect(eveningFailure("2026-10-15", [{ range_start: "2026-10-16T01:00:00.000Z" }], [])).toBeNull();
    expect(eveningFailure("2026-10-16", [{ range_start: "2026-10-16T01:00:00.000Z" }], [])).toMatchObject({
      message: "That evening isn't in the poll.",
    });
  });

  it("refuses an evening nobody marked", () => {
    expect(eveningFailure("2026-10-16", marked, [])).toEqual({
      ok: false,
      message: "That evening isn't in the poll.",
      field: "day",
    });
    expect(eveningFailure("2026-10-15", [], [])).toMatchObject({ message: "That evening isn't in the poll." });
  });

  it("refuses a marked evening inside a blackout", () => {
    const blackout = [{ range_start: "2026-10-15T21:00:00.000Z", range_end: "2026-10-16T03:00:00.000Z" }];
    expect(eveningFailure("2026-10-15", marked, blackout)).toEqual({
      ok: false,
      message: "That evening falls in a blackout window.",
      field: "day",
    });
  });
});

describe("bookingLogSummary", () => {
  const base = { meetingId: 41, scheduledAt: "2026-10-15T23:00:00.000Z", location: "Think Coffee", attendees: 2 };

  it("names the invitees when the invite went out", () => {
    expect(bookingLogSummary({ ...base, invite: { sent: true } })).toBe(
      "Scheduled reading_group 41 at 2026-10-15T23:00:00.000Z at Think Coffee; Google accepted invitations for 2 members; recipient delivery unverified",
    );
  });

  it("says plainly when the invite did not go out, with the reason", () => {
    expect(bookingLogSummary({ ...base, invite: { sent: false, reason: "stub" } })).toBe(
      "Scheduled reading_group 41 at 2026-10-15T23:00:00.000Z at Think Coffee — invitations NOT sent to everyone: stub",
    );
  });
});
