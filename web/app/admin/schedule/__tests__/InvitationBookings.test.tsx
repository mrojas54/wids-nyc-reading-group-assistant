/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
const { retry, refresh } = vi.hoisted(() => ({ retry: vi.fn(), refresh: vi.fn() }));
vi.mock("../actions", () => ({ retryMeetingInvitations: retry }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { InvitationBookings } from "../InvitationBookings";
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const booking = { id: 44, scheduledAt: "2030-01-15T00:00:00Z", location: "Think Coffee", calendarHtmlLink: "https://calendar.google.com/event", status: "needs_action", accepted: 1, total: 3, held: 1 };
describe("invitation recovery after reload", () => {
  it("shows persisted partial progress even with no prep meeting or local action state", () => {
    render(<InvitationBookings bookings={[booking]} now="2030-01-01T00:00:00Z" />);
    expect(screen.getByText(/1 of 3 RSVP emails accepted/)).toBeInTheDocument();
    expect(screen.getByText(/1 email attempt needs review/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Calendar event" })).toHaveAttribute("href", booking.calendarHtmlLink);
  });
  it("retries only the saved meeting id and refreshes persisted progress", async () => {
    retry.mockResolvedValue({ ok: true, inviteSent: false });
    render(<InvitationBookings bookings={[booking]} now="2030-01-01T00:00:00Z" />);
    fireEvent.click(screen.getByRole("button", { name: "Retry unsent invitations" }));
    expect(await screen.findByText("Some invitations still need attention. Review the event log before retrying.")).toBeInTheDocument();
    expect(retry).toHaveBeenCalledWith(44);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("never labels provider acceptance as delivery or offers to resend accepted mail", () => {
    render(<InvitationBookings bookings={[{ ...booking, status: "accepted", held: 0, accepted: 3 }]} now="2030-01-01T00:00:00Z" />);
    expect(screen.getByText(/Recipient delivery still needs verification/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
