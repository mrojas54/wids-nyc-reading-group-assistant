import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCalendarEventAndSendInvites } from "../invites";

vi.mock("server-only", () => ({}));

const request = {
  meetingId: 44,
  scheduledAt: "2030-01-15T00:00:00.000Z",
  location: "Think Coffee",
  paperTitle: "Auditing models",
  leaderName: "Maya",
  attendeeEmails: ["maya@example.org", "priya@example.org"],
};
const event = { calendarEventId: "readinggroup44", calendarHtmlLink: "https://www.google.com/calendar/event?eid=44" };

// A durable-store fixture: claims remain held after a process/receipt failure.
// This exercises the orchestration contract rather than a canned sent=true.
function fixture() {
  const states = new Map<string, { status: string; messageId?: string }>();
  const store = {
    prepare: vi.fn(async (_id: number, emails: string[]) => {
      for (const email of emails) if (!states.has(email)) states.set(email, { status: "pending" });
    }),
    saveCalendar: vi.fn(async () => {}),
    claimEmail: vi.fn(async (_id: number, email: string) => {
      const row = states.get(email)!;
      if (row.status === "sent") return "sent" as const;
      if (row.status !== "pending" && row.status !== "failed") return "held" as const;
      row.status = "sending";
      return "claimed" as const;
    }),
    finishEmail: vi.fn(async (_id: number, email: string, status: string, messageId?: string) => {
      states.set(email, { status, messageId });
    }),
    finishMeeting: vi.fn(async () => {}),
  };
  const transport = {
    ensureCalendarEvent: vi.fn(async () => event),
    sendRsvpEmail: vi.fn(async (_r: unknown, email: string) => `gmail-${email}`),
  };
  const connect = vi.fn(async () => transport);
  return { states, store, transport, connect };
}

let f: ReturnType<typeof fixture>;
beforeEach(() => { f = fixture(); });

describe("Calendar and RSVP invitation orchestration", () => {
  it("persists the Calendar receipt before sending each private RSVP email", async () => {
    const result = await createCalendarEventAndSendInvites(request, f);
    expect(result).toEqual({ sent: true, ...event });
    expect(f.store.prepare).toHaveBeenCalledWith(44, request.attendeeEmails);
    expect(f.store.saveCalendar).toHaveBeenCalledWith(44, event);
    expect(f.store.saveCalendar.mock.invocationCallOrder[0]).toBeLessThan(f.transport.sendRsvpEmail.mock.invocationCallOrder[0]);
    expect(f.transport.sendRsvpEmail.mock.calls.map((c) => c[1])).toEqual(request.attendeeEmails);
    expect(f.states.get("maya@example.org")).toEqual({ status: "sent", messageId: "gmail-maya@example.org" });
    expect(f.store.finishMeeting).toHaveBeenLastCalledWith(44, "accepted");
  });

  it("deduplicates normalized addresses before creating the event or emails", async () => {
    await createCalendarEventAndSendInvites({ ...request, attendeeEmails: [" Maya@Example.org ", "maya@example.org"] }, f);
    expect(f.transport.ensureCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({ attendeeEmails: ["maya@example.org"] }));
    expect(f.transport.sendRsvpEmail).toHaveBeenCalledTimes(1);
  });

  it("rejects header injection before any external operation", async () => {
    const r = await createCalendarEventAndSendInvites({ ...request, attendeeEmails: ["maya@example.org\r\nBcc: attacker@example.org"] }, f);
    expect(r.sent).toBe(false);
    expect(f.connect).not.toHaveBeenCalled();
    expect(f.store.prepare).not.toHaveBeenCalled();
  });

  it("leaves pending recipients visible when configuration or Calendar creation fails", async () => {
    f.connect.mockRejectedValue(new Error("Calendar credentials are not configured."));
    const r = await createCalendarEventAndSendInvites(request, f);
    expect(r).toMatchObject({ sent: false, reason: "Calendar credentials are not configured." });
    expect([...f.states.values()].map((s) => s.status)).toEqual(["pending", "pending"]);
    expect(f.store.finishMeeting).toHaveBeenLastCalledWith(44, "needs_action");
  });

  it("does not send email if the Calendar receipt cannot be saved", async () => {
    f.store.saveCalendar.mockRejectedValue(new Error("Database unavailable."));
    const r = await createCalendarEventAndSendInvites(request, f);
    expect(r.sent).toBe(false);
    expect(f.transport.sendRsvpEmail).not.toHaveBeenCalled();
  });

  it("skips sent recipients on a later attempt", async () => {
    f.states.set("maya@example.org", { status: "sent", messageId: "already-sent" });
    const r = await createCalendarEventAndSendInvites(request, f);
    expect(r.sent).toBe(true);
    expect(f.transport.sendRsvpEmail.mock.calls.map((c) => c[1])).toEqual(["priya@example.org"]);
  });

  it("never automatically retries an uncertain Gmail attempt", async () => {
    f.transport.sendRsvpEmail.mockRejectedValueOnce(new Error("Connection lost."));
    expect((await createCalendarEventAndSendInvites(request, f)).sent).toBe(false);
    expect(f.states.get("maya@example.org")?.status).toBe("unknown");
    expect(f.states.get("priya@example.org")?.status).toBe("pending");
    // A later explicit attempt skips the unknown recipient, but can send the
    // one that was never attempted. It still cannot report total success.
    expect((await createCalendarEventAndSendInvites(request, f)).sent).toBe(false);
    expect(f.transport.sendRsvpEmail.mock.calls.map((c) => c[1])).toEqual(["maya@example.org", "priya@example.org"]);
  });

  it("holds an in-flight claim left by a concurrent request or process crash", async () => {
    f.states.set("maya@example.org", { status: "sending" });
    expect((await createCalendarEventAndSendInvites(request, f)).sent).toBe(false);
    expect(f.transport.sendRsvpEmail.mock.calls.map((c) => c[1])).toEqual(["priya@example.org"]);
  });

  it("holds the claim if Gmail accepted the message but saving its receipt fails", async () => {
    f.store.finishEmail.mockRejectedValue(new Error("Receipt write failed."));
    expect((await createCalendarEventAndSendInvites(request, f)).sent).toBe(false);
    expect(f.states.get("maya@example.org")?.status).toBe("sending");
    expect(f.transport.sendRsvpEmail).toHaveBeenCalledTimes(1);
  });
});
