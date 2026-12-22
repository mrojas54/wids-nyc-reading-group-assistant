import "server-only";
import { createSchedulingServiceClient } from "./invitationStore";

export type InvitationBooking = {
  id: number; scheduledAt: string; location: string; calendarHtmlLink: string | null;
  status: string; accepted: number; total: number; held: number;
};
export async function loadInvitationBookings(svc = createSchedulingServiceClient()): Promise<InvitationBooking[]> {
  const { data, error } = await svc.from("meetings")
    .select("id, scheduled_at, location, calendar_html_link, portal_invite_status, meeting_invitation_deliveries(status)")
    .eq("type", "reading_group").eq("status", "scheduled").not("portal_invite_status", "is", null)
    .order("scheduled_at", { ascending: true });
  if (error) throw new Error("Could not read invitation progress.");
  return (data ?? []).map((m) => ({
    id: m.id, scheduledAt: m.scheduled_at!, location: m.location ?? "", calendarHtmlLink: m.calendar_html_link,
    status: m.portal_invite_status!, total: m.meeting_invitation_deliveries.length,
    accepted: m.meeting_invitation_deliveries.filter((d) => d.status === "sent").length,
    held: m.meeting_invitation_deliveries.filter((d) => d.status === "sending" || d.status === "unknown").length,
  }));
}
