import "server-only";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { InviteStore } from "./invites";
import type { SchedulingDatabase } from "./schema";

export const createSchedulingServiceClient = () => createSupabaseServiceClient<SchedulingDatabase>();
type Svc = ReturnType<typeof createSchedulingServiceClient>;
const check = (error: unknown) => { if (error) throw new Error("Could not save invitation progress. Check the event log before retrying."); };

export function invitationStore(svc: Svc = createSchedulingServiceClient()): InviteStore {
  return {
    async prepare(meetingId, emails) {
      if (!emails.length) return;
      const { error } = await svc.from("meeting_invitation_deliveries").upsert(
        emails.map((email) => ({ meeting_id: meetingId, recipient_email: email })),
        { onConflict: "meeting_id,recipient_email", ignoreDuplicates: true },
      );
      check(error);
    },
    async saveCalendar(meetingId, event) {
      const { data, error } = await svc.from("meetings").update({ calendar_event_id: event.calendarEventId, calendar_html_link: event.calendarHtmlLink })
        .eq("id", meetingId).eq("status", "scheduled").select("id");
      check(error); if (!data?.length) check(true);
    },
    async claimEmail(meetingId, email) {
      const { data, error } = await svc.from("meeting_invitation_deliveries")
        .update({ status: "sending", updated_at: new Date().toISOString() })
        .eq("meeting_id", meetingId).eq("recipient_email", email).in("status", ["pending", "failed"])
        .select("status");
      check(error);
      if (data?.length) return "claimed";
      const current = await svc.from("meeting_invitation_deliveries").select("status")
        .eq("meeting_id", meetingId).eq("recipient_email", email).maybeSingle();
      check(current.error);
      if (!current.data) check(true);
      return current.data?.status === "sent" ? "sent" : "held";
    },
    async finishEmail(meetingId, email, status, messageId) {
      const { data, error } = await svc.from("meeting_invitation_deliveries")
        .update({ status, gmail_message_id: messageId ?? null, updated_at: new Date().toISOString() })
        .eq("meeting_id", meetingId).eq("recipient_email", email).eq("status", "sending").select("status");
      check(error); if (!data?.length) check(true);
    },
    async finishMeeting(meetingId, status) {
      const { data, error } = await svc.from("meetings").update({ portal_invite_status: status })
        .eq("id", meetingId).eq("status", "scheduled").select("id");
      check(error); if (!data?.length) check(true);
    },
  };
}
