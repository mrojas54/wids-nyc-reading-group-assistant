import "server-only";
import { renderRsvpEmail } from "./invitationEmail";
import type { CalendarReceipt, InviteRequest, InviteTransport } from "./invites";

export class GoogleInviteError extends Error {
  constructor(message: string, public readonly definitelyUnsent = false) { super(message); }
}
type Config = { clientId: string; clientSecret: string; refreshToken: string; calendarId: string; from: string; siteUrl: string };
type GoogleEvent = {
  id: string; htmlLink: string; status?: string;
  start?: { dateTime?: string }; end?: { dateTime?: string }; location?: string;
  attendees?: { email?: string }[];
  extendedProperties?: { private?: Record<string, string> };
};

export function googleInviteConfig(env: Readonly<Record<string, string | undefined>> = process.env): Config {
  if (env.WIDS_SCHEDULING_ENABLED !== "true") throw new Error("Calendar and RSVP email sending is disabled. Ask the operator to configure the scheduling integration.");
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") throw new Error("Invitation sending is disabled on preview deployments.");
  const keys = ["WIDS_GOOGLE_CLIENT_ID", "WIDS_GOOGLE_CLIENT_SECRET", "WIDS_GOOGLE_REFRESH_TOKEN", "WIDS_CALENDAR_ID", "WIDS_EMAIL_FROM", "NEXT_PUBLIC_SITE_URL"] as const;
  if (keys.some((k) => !env[k]?.trim())) throw new Error("Calendar and RSVP email credentials are not configured.");
  const [clientId, clientSecret, refreshToken, calendarId, from, siteUrl] = keys.map((k) => env[k]!.trim());
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(from)) throw new Error("The invitation sender must be a single email address.");
  const site = new URL(siteUrl);
  if (site.protocol !== "https:" || site.username || site.password || site.pathname !== "/" || site.search || site.hash) throw new Error("The RSVP portal must have an HTTPS origin URL.");
  return { clientId, clientSecret, refreshToken, calendarId, from, siteUrl: site.origin };
}

// Provider response bodies can include credentials or member data. Keep them
// out of logs and UI errors, including on authorization failures.
async function responseJson(response: Response, label: string): Promise<unknown> {
  if (!response.ok) throw new GoogleInviteError(`${label} was refused (HTTP ${response.status}). Check the integration permissions and event log.`, [400, 401, 403, 404, 413, 429].includes(response.status));
  try { return await response.json(); } catch { throw new GoogleInviteError(`${label} returned no usable receipt. Review the provider before retrying.`); }
}

export async function connectGoogleInvites(config = googleInviteConfig(), fetcher: typeof fetch = fetch): Promise<InviteTransport> {
  const tokenResponse = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: config.refreshToken, grant_type: "refresh_token" }),
  });
  const token = await responseJson(tokenResponse, "Google authorization") as { access_token?: string };
  if (!token.access_token) throw new GoogleInviteError("Google authorization returned no access token.");
  const headers = { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json" };
  const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(config.calendarId)}/events`;
  const api = (url: string, init: RequestInit = {}) => fetcher(url, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  function receipt(event: GoogleEvent, request: InviteRequest): CalendarReceipt {
    const start = new Date(request.scheduledAt).getTime();
    if (event.status === "cancelled" || event.extendedProperties?.private?.widsMeetingId !== String(request.meetingId)
      || new Date(event.start?.dateTime ?? "").getTime() !== start
      || new Date(event.end?.dateTime ?? "").getTime() !== start + 90 * 60_000
      || event.location !== request.location
      || request.attendeeEmails.some((email) => !event.attendees?.some((a) => a.email?.toLowerCase() === email))) {
      throw new GoogleInviteError("The existing Calendar event differs from this booking. Review it before sending more invitations.");
    }
    const url = new URL(event.htmlLink);
    if (!event.id || url.protocol !== "https:" || !["www.google.com", "calendar.google.com"].includes(url.hostname)) throw new GoogleInviteError("Calendar returned an invalid event receipt.");
    return { calendarEventId: event.id, calendarHtmlLink: event.htmlLink };
  }
  return {
    async ensureCalendarEvent(request) {
      // Google IDs accept base32hex (0-9, a-v). This stable key recovers an
      // insert whose response was lost, without notifying attendees twice.
      const id = request.calendarEventId ?? `readinggroup${request.meetingId}`;
      const url = `${eventsUrl}/${encodeURIComponent(id)}`;
      const existing = await api(url);
      if (existing.status !== 404) return receipt(await responseJson(existing, "Calendar lookup") as GoogleEvent, request);
      if (request.calendarEventId) throw new GoogleInviteError("The saved Calendar event is missing. Review the booking before recreating it.");
      const start = new Date(request.scheduledAt);
      const created = await api(`${eventsUrl}?sendUpdates=all`, {
        method: "POST",
        body: JSON.stringify({
          id, summary: `WiDS NYC Reading Group — ${request.paperTitle ?? "Reading group"}`,
          description: `Paper: ${request.paperTitle ?? "TBD"}\nLeader: ${request.leaderName ?? "TBD"}\nRSVP: ${config.siteUrl}/me/rsvps`.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
          location: request.location,
          start: { dateTime: start.toISOString(), timeZone: "America/New_York" },
          end: { dateTime: new Date(start.getTime() + 90 * 60_000).toISOString(), timeZone: "America/New_York" },
          attendees: request.attendeeEmails.map((email) => ({ email })),
          guestsCanModify: false, guestsCanInviteOthers: false,
          extendedProperties: { private: { widsMeetingId: String(request.meetingId) } },
        }),
      });
      if (created.status === 409) return receipt(await responseJson(await api(url), "Calendar lookup") as GoogleEvent, request);
      return receipt(await responseJson(created, "Calendar creation") as GoogleEvent, request);
    },
    async sendRsvpEmail(request, email, event) {
      const raw = renderRsvpEmail(request, email, event, config.from, config.siteUrl);
      const result = await responseJson(await api(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(config.from)}/messages/send`, {
        method: "POST", body: JSON.stringify({ raw }),
      }), "RSVP email send") as { id?: string };
      if (!result.id) throw new GoogleInviteError("Gmail returned no message receipt. Review Sent before retrying.");
      return result.id;
    },
  };
}
