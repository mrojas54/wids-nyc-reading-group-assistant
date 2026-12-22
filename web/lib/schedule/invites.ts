import "server-only";
import { connectGoogleInvites, GoogleInviteError } from "./google";
import { invitationStore } from "./invitationStore";
export type InviteRequest = {
  meetingId: number;
  /** ISO TIMESTAMPTZ of the start. */
  scheduledAt: string;
  location: string;
  paperTitle: string | null;
  leaderName: string | null;
  attendeeEmails: string[];
  calendarEventId?: string | null;
};
export type CalendarReceipt = { calendarEventId: string; calendarHtmlLink: string };
/** `sent` means provider acceptance with saved receipts, never inbox delivery. */
export type InviteResult = ({ sent: true } & CalendarReceipt) | { sent: false; reason: string };
export type EmailStatus = "pending" | "sending" | "sent" | "failed" | "unknown";
export interface InviteStore {
  prepare(id: number, emails: string[]): Promise<void>;
  saveCalendar(id: number, event: CalendarReceipt): Promise<void>;
  claimEmail(id: number, email: string): Promise<"claimed" | "sent" | "held">;
  finishEmail(id: number, email: string, status: "sent" | "failed" | "unknown", messageId?: string): Promise<void>;
  finishMeeting(id: number, status: "accepted" | "needs_action"): Promise<void>;
}
export interface InviteTransport {
  ensureCalendarEvent(request: InviteRequest): Promise<CalendarReceipt>;
  sendRsvpEmail(request: InviteRequest, email: string, event: CalendarReceipt): Promise<string>;
}
type Dependencies = { store: InviteStore; connect: () => Promise<InviteTransport> };

export function normalizedEmails(emails: string[]): string[] {
  const result = [...new Set(emails.map((s) => s.trim().toLowerCase()))];
  if (result.some((s) => !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(s))) {
    throw new Error("The active roster contains an invalid email address. Fix it before sending invitations.");
  }
  return result;
}

export async function createCalendarEventAndSendInvites(
  input: InviteRequest,
  dependencies?: Dependencies,
): Promise<InviteResult> {
  let store: InviteStore | undefined;
  try {
    const request = { ...input, attendeeEmails: normalizedEmails(input.attendeeEmails) };
    const deps = dependencies ?? { store: invitationStore(), connect: connectGoogleInvites };
    store = deps.store;
    await store.prepare(request.meetingId, request.attendeeEmails);
    const transport = await deps.connect();
    const event = await transport.ensureCalendarEvent(request);
    await store.saveCalendar(request.meetingId, event);
    let held = false;
    for (const email of request.attendeeEmails) {
      const claim = await store.claimEmail(request.meetingId, email);
      if (claim === "sent") continue;
      if (claim === "held") { held = true; continue; }
      let messageId: string;
      try {
        messageId = await transport.sendRsvpEmail(request, email, event);
      } catch (error) {
        const status = error instanceof GoogleInviteError && error.definitelyUnsent ? "failed" : "unknown";
        await store.finishEmail(request.meetingId, email, status);
        throw error;
      }
      // A failed receipt write leaves the 'sending' claim held. Do not resend.
      await store.finishEmail(request.meetingId, email, "sent", messageId);
    }
    if (held) throw new Error("Some invitation attempts need review before they can be sent again. Check the event log and the sender's Sent folder.");
    await store.finishMeeting(request.meetingId, "accepted");
    return { sent: true, ...event };
  } catch (error) {
    if (store) {
      try { await store.finishMeeting(input.meetingId, "needs_action"); } catch { /* The pending row still records unfinished work. */ }
    }
    return { sent: false, reason: error instanceof Error ? error.message : "Invitations could not be completed. Check the event log." };
  }
}
