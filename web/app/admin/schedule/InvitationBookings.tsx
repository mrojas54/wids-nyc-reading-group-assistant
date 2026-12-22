"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banner, Button } from "@/components/ui";
import type { InvitationBooking } from "@/lib/schedule/invitationBookings";
import { formatDateNY, formatTimeNY } from "@/lib/time";
import { retryMeetingInvitations } from "./actions";

export function InvitationBookings({ bookings, now }: { bookings: InvitationBooking[]; now: string }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();
  function retry(id: number) {
    startTransition(async () => {
      const result = await retryMeetingInvitations(id);
      setMessage(result.ok ? (result.inviteSent ? "Google accepted the invitations. Confirm that members received them." : "Some invitations still need attention. Review the event log before retrying.") : result.message);
      router.refresh();
    });
  }
  return (
    <section aria-label="Invitation progress">
      {bookings.map((b) => (
        <Banner
          key={b.id}
          tone={b.status === "accepted" ? "success" : "warning"}
          title={`Meeting ${b.id} — ${b.status === "accepted" ? "Invitations accepted by Google" : "Invitations need attention"}`}
        >
          <p>{formatDateNY(b.scheduledAt)} · {formatTimeNY(b.scheduledAt)} · {b.location}</p>
          <p>{b.accepted} of {b.total} RSVP emails accepted by Gmail. Recipient delivery still needs verification.</p>
          {b.held > 0 && (
            <p>{b.held} email {b.held === 1 ? "attempt needs" : "attempts need"} review in the sender’s Sent folder before it can be retried.</p>
          )}
          {b.calendarHtmlLink && (
            <p><a href={b.calendarHtmlLink} target="_blank" rel="noopener noreferrer">View Calendar event</a></p>
          )}
          {b.status !== "accepted" && (
            <Button
              variant="secondary"
              disabled={pending || new Date(b.scheduledAt).getTime() <= new Date(now).getTime()}
              onClick={() => retry(b.id)}
            >
              {pending ? "Sending…" : "Retry unsent invitations"}
            </Button>
          )}
        </Banner>
      ))}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
