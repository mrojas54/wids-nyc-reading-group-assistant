import "server-only";
import { randomUUID } from "node:crypto";
import { formatDateNY, formatTimeNY } from "@/lib/time";
import type { CalendarReceipt, InviteRequest } from "./invites";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const base64 = (s: string) => Buffer.from(s).toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";

/** One multipart message per member. No roster in To/Cc/Bcc or auth tokens in links. */
export function renderRsvpEmail(request: InviteRequest, to: string, event: CalendarReceipt, from: string, siteUrl: string): string {
  if ([to, from].some((s) => /[\r\n]/.test(s))) throw new Error("Invalid email header.");
  const when = `${formatDateNY(request.scheduledAt)} at ${formatTimeNY(request.scheduledAt)} ET`;
  const title = request.paperTitle ?? "Our next reading group";
  const rsvp = `${siteUrl}/me/rsvps`;
  const text = `WiDS NYC AI Reading Group\n\n${title}\n${when}\n${request.location}\nLeader: ${request.leaderName ?? "TBD"}\n\nPlease RSVP: ${rsvp}\nSign in with the email address receiving this invitation.\n\nView the Calendar event: ${event.calendarHtmlLink}\n`;
  const html = `<html><body style="margin:0;background:#f6f3ee;color:#252b26;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;padding:32px"><p style="font-family:Georgia,serif;font-size:28px">WiDS NYC</p><p>AI Reading Group</p><h1 style="font-family:Georgia,serif">${escape(title)}</h1><p>${escape(when)}<br>${escape(request.location)}<br>Leader: ${escape(request.leaderName ?? "TBD")}</p><p><a href="${escape(rsvp)}" style="display:inline-block;background:#467560;color:white;padding:14px 24px;border-radius:10px;text-decoration:none">RSVP for the reading group</a></p><p>Sign in with the email address receiving this invitation.</p><p><a href="${escape(event.calendarHtmlLink)}">View the Calendar event</a></p><p>WiDS NYC AI Reading Group</p></div></body></html>`;
  const boundary = `wids-${randomUUID()}`;
  const subject = "WiDS NYC reading group: RSVP";
  const lines = [
    `From: WiDS NYC <${from}>`, `To: ${to}`, `Subject: ${subject}`, "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
    `--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", base64(text),
    `--${boundary}`, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", base64(html), `--${boundary}--`, "",
  ];
  return Buffer.from(lines.join("\r\n")).toString("base64url");
}
