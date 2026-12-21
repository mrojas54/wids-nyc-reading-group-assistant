/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import { DetailsCard } from "../DetailsCard";
import { buildPoll, findCandidate } from "@/lib/schedule/poll";
import type { ScheduleMeeting } from "@/lib/schedule/loadPoll";
import { LEADER_ID, MEMBERS, OCT, RESPONSES } from "@/lib/schedule/__tests__/fixture";

afterEach(cleanup);

const meeting: ScheduleMeeting = {
  id: 41,
  created_at: "2026-09-27T14:00:00.000Z",
  leader_id: LEADER_ID,
  leader_name: "Maya",
  paper: {
    id: 7,
    title: "Attention Is All You Need",
    authors: ["Ashish Vaswani"],
    year: 2017,
    url: "https://arxiv.org/abs/1706.03762",
    hasPaperPal: false,
  },
};

const poll = buildPoll({ members: MEMBERS, responses: RESPONSES, leaderId: LEADER_ID });

function renderCard(overrides: Partial<Parameters<typeof DetailsCard>[0]> = {}) {
  const props: Parameters<typeof DetailsCard>[0] = {
    meeting,
    poll,
    selected: findCandidate(poll, OCT(15)),
    time: "7:00 PM",
    location: "Brooklyn Public Library",
    draftState: "idle",
    result: null,
    pending: false,
    onTimeChange: vi.fn(),
    onLocationChange: vi.fn(),
    onSaveDraft: vi.fn(),
    onSchedule: vi.fn(),
    ...overrides,
  };
  render(<DetailsCard {...props} />);
  return props;
}

const scheduleButton = () => screen.getByRole("button", { name: /Schedule and send invite|Scheduling…/ });

describe("DetailsCard", () => {
  it("shows the picked evening, its counts and who is free", () => {
    renderCard();
    expect(screen.getByText("Thu, Oct 15")).toBeInTheDocument();
    expect(screen.getByText("7 of 8 free · 2 haven’t answered")).toBeInTheDocument();
    expect(screen.getByText("Free (7)")).toBeInTheDocument();
    expect(screen.getByText("Not free (1)")).toBeInTheDocument();
    expect(screen.getByText("No answer (2)")).toBeInTheDocument();
    expect(screen.getByText("Kim, Lin")).toBeInTheDocument();
    expect(scheduleButton()).toBeEnabled();
    expect(screen.queryByText(/Heads up/)).toBeNull();
  });

  it("says one person hasn’t answered in the singular", () => {
    const one = buildPoll({
      members: MEMBERS.slice(0, 9),
      responses: RESPONSES,
      leaderId: LEADER_ID,
    });
    renderCard({ poll: one, selected: findCandidate(one, OCT(15)) });
    expect(screen.getByText("7 of 8 free · 1 hasn’t answered")).toBeInTheDocument();
  });

  it("asks for an evening when none is picked, and blocks scheduling", () => {
    renderCard({ selected: null });
    expect(screen.getByText("Pick an evening")).toBeInTheDocument();
    expect(screen.getByText("Tap an evening on the calendar.")).toBeInTheDocument();
    expect(screen.getByText("No one yet")).toBeInTheDocument();
    expect(scheduleButton()).toBeDisabled();
  });

  it("says no one has answered when the poll has no candidates", () => {
    const empty = buildPoll({ members: MEMBERS, responses: [], leaderId: LEADER_ID });
    renderCard({ poll: empty, selected: null });
    expect(screen.getByText("No one has answered the poll yet.")).toBeInTheDocument();
    expect(screen.getByText(/Maya, who leads this paper, hasn’t answered the poll yet/)).toBeInTheDocument();
  });

  it("warns when the leader is busy on the picked evening", () => {
    renderCard({ selected: findCandidate(poll, OCT(6)) });
    expect(screen.getByText(/Heads up — Maya, who leads this paper, isn’t free that evening/)).toBeInTheDocument();
    // A warning, not a block.
    expect(scheduleButton()).toBeEnabled();
  });

  it("blocks scheduling until a leader and paper are picked", () => {
    renderCard({ meeting: { ...meeting, paper: null } });
    expect(screen.getByText(/Pick a leader and paper first/)).toBeInTheDocument();
    expect(scheduleButton()).toBeDisabled();
  });

  it("flags an unparseable time and a blank venue", () => {
    renderCard({ time: "seven-ish" });
    expect(screen.getByText("Use a time like 7:00 PM.")).toBeInTheDocument();
    expect(scheduleButton()).toBeDisabled();
    cleanup();
    renderCard({ location: "   " });
    expect(screen.queryByText("Use a time like 7:00 PM.")).toBeNull();
    expect(scheduleButton()).toBeDisabled();
  });

  it("does not flag an empty time field as malformed", () => {
    renderCard({ time: "" });
    expect(screen.queryByText("Use a time like 7:00 PM.")).toBeNull();
    expect(scheduleButton()).toBeDisabled();
  });

  it("disables both actions while pending", () => {
    renderCard({ pending: true });
    expect(screen.getByRole("button", { name: "Scheduling…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
  });

  it("reports the draft state on the save button and the footer", () => {
    renderCard({ draftState: "saved" });
    expect(screen.getByRole("button", { name: "Draft saved" })).toBeDisabled();
    cleanup();
    const props = renderCard({ draftState: "failed" });
    expect(screen.getByText("Couldn’t save a draft in this browser.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(props.onSaveDraft).toHaveBeenCalledOnce();
  });

  it("shows a failed booking's message above the actions", () => {
    renderCard({ result: { ok: false, message: "That evening isn't in the poll." } });
    expect(screen.getByText("That evening isn't in the poll.")).toBeInTheDocument();
    expect(scheduleButton()).toBeEnabled();
  });

  it("passes edits and the schedule click to the page", () => {
    const props = renderCard();
    fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "7:30 PM" } });
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Think Coffee" } });
    fireEvent.click(scheduleButton());
    expect(props.onTimeChange).toHaveBeenCalledWith("7:30 PM");
    expect(props.onLocationChange).toHaveBeenCalledWith("Think Coffee");
    expect(props.onSchedule).toHaveBeenCalledOnce();
  });

  it("locks the fields and shows the booking once scheduled", () => {
    renderCard({
      result: { ok: true, scheduledAt: "2026-10-15T23:30:00.000Z", inviteSent: true, total: 10 },
    });
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText(/Thu, Oct 15 · 7:30 PM/)).toBeInTheDocument();
    expect(screen.getByText(/Google accepted the calendar invitations and RSVP emails for all 10 members/)).toBeInTheDocument();
    expect(screen.getByLabelText("Start time")).toBeDisabled();
    expect(screen.getByLabelText("Location")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Schedule and send invite/ })).toBeNull();
  });

  it("says the invite went to one member in the singular", () => {
    renderCard({
      result: { ok: true, scheduledAt: "2026-10-15T23:30:00.000Z", inviteSent: true, total: 1 },
    });
    expect(screen.getByText(/Google accepted the calendar invitation and RSVP email for the 1 active member\./)).toBeInTheDocument();
  });

  it("points at the event log when the invite did not go out", () => {
    renderCard({
      result: { ok: true, scheduledAt: "2026-10-15T23:30:00.000Z", inviteSent: false, total: 10 },
    });
    expect(screen.getByText(/Some invitations need attention/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "event log" })).toHaveAttribute("href", "/admin/logs");
  });
});
