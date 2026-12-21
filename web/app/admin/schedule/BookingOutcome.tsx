"use client";

// What a booking left behind once the meeting is out of prep: the success
// banner, or the recovery message of a partial save. The schedule page
// refreshes after a booking, and the meeting then leaves the loader, so the
// page keeps this outside the scheduler, which unmounts.
import Link from "next/link";
import { Banner } from "@/components/ui";
import { formatDateNY, formatTimeNY } from "@/lib/time";
import { inviteSentLine, type ScheduledBooking } from "@/lib/schedule/details";

export function BookedBanner({ booking }: { booking: ScheduledBooking }) {
  return (
    <Banner tone="success" title="Scheduled">
      {formatDateNY(booking.scheduledAt)} · {formatTimeNY(booking.scheduledAt)}.{" "}
      {booking.inviteSent ? (
        inviteSentLine(booking.total)
      ) : (
        <>
          Meeting saved. Some invitations need attention. Review invitation progress below and
          the <Link href="/admin/logs">event log</Link> before retrying.
        </>
      )}
    </Banner>
  );
}

export function PartialSaveBanner({ message }: { message: string }) {
  return (
    <Banner tone="warning" title="Saved, but not finished">
      {message}
    </Banner>
  );
}
