import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { invitationStore } from "../invitationStore";
import { loadInvitationBookings } from "../invitationBookings";
import { call, fakeSupabase, has, ok } from "./fakeSupabase";
import type { createSchedulingServiceClient } from "../invitationStore";

type Svc = ReturnType<typeof createSchedulingServiceClient>;
describe("persistent invitation state", () => {
  it("claims only pending/failed recipients with a conditional write, before sending", async () => {
    const db = fakeSupabase(() => ok([{ status: "sending" }]));
    const store = invitationStore(db.client as unknown as Svc);
    expect(await store.claimEmail(44, "maya@example.org")).toBe("claimed");
    expect(call(db.queries[0], "in")).toEqual(["status", ["pending", "failed"]]);
    expect(db.queries[0].calls.filter((c) => c.method === "eq").map((c) => c.args)).toEqual([["meeting_id", 44], ["recipient_email", "maya@example.org"]]);
  });
  it.each(["sending", "unknown", "sent"])("does not acquire an existing %s recipient", async (status) => {
    const db = fakeSupabase((q) => has(q, "update") ? ok([]) : ok({ status }));
    expect(await invitationStore(db.client as unknown as Svc).claimEmail(44, "maya@example.org")).toBe(status === "sent" ? "sent" : "held");
  });
  it("requires a persisted row for Calendar and Gmail receipts", async () => {
    const db = fakeSupabase(() => ok([]));
    const store = invitationStore(db.client as unknown as Svc);
    await expect(store.saveCalendar(44, { calendarEventId: "readinggroup44", calendarHtmlLink: "https://calendar.google.com" })).rejects.toThrow("progress");
    await expect(store.finishEmail(44, "maya@example.org", "sent", "gmail-id")).rejects.toThrow("progress");
  });
  it("reconstructs partial invitation progress from persisted data after reload", async () => {
    const db = fakeSupabase(() => ok([{
      id: 44, scheduled_at: "2030-01-15T00:00:00Z", location: "Think Coffee", calendar_html_link: "https://calendar.google.com/event", portal_invite_status: "needs_action",
      meeting_invitation_deliveries: [{ status: "sent" }, { status: "unknown" }, { status: "pending" }],
    }]));
    expect(await loadInvitationBookings(db.client as unknown as Svc)).toEqual([{
      id: 44, scheduledAt: "2030-01-15T00:00:00Z", location: "Think Coffee", calendarHtmlLink: "https://calendar.google.com/event", status: "needs_action", accepted: 1, total: 3, held: 1,
    }]);
    expect(call(db.queries[0], "not")).toEqual(["portal_invite_status", "is", null]);
  });
});
