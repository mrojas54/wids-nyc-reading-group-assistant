import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { connectGoogleInvites, googleInviteConfig, GoogleInviteError } from "../google";

const config = { clientId: "client", clientSecret: "secret", refreshToken: "refresh", calendarId: "group@example.org", from: "operator@example.org", siteUrl: "https://portal.example.org" };
const request = { meetingId: 44, scheduledAt: "2030-01-15T00:00:00.000Z", location: "Think <Coffee>", paperTitle: "Models & audits", leaderName: "Maya", attendeeEmails: ["maya@example.org", "priya@example.org"] };
const event = { id: "readinggroup44", htmlLink: "https://www.google.com/calendar/event?eid=44", start: { dateTime: request.scheduledAt }, end: { dateTime: "2030-01-15T01:30:00.000Z" }, location: request.location, attendees: request.attendeeEmails.map((email) => ({ email })), extendedProperties: { private: { widsMeetingId: "44" } } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function mockFetch(...responses: Response[]) {
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValueOnce(json({ access_token: "access" }));
  for (const r of responses) fetcher.mockResolvedValueOnce(r);
  return fetcher;
}

describe("Google invitation transport", () => {
  it("fails closed without explicit enablement and on Vercel previews", () => {
    expect(() => googleInviteConfig({})).toThrow("disabled");
    expect(() => googleInviteConfig({ WIDS_SCHEDULING_ENABLED: "true", VERCEL_ENV: "preview" })).toThrow("preview");
    expect(() => googleInviteConfig({ WIDS_SCHEDULING_ENABLED: "true" })).toThrow("not configured");
  });

  it("creates one 90-minute Calendar event and asks Google to notify all guests", async () => {
    const fetcher = mockFetch(json({}, 404), json(event, 201));
    const transport = await connectGoogleInvites(config, fetcher);
    expect(await transport.ensureCalendarEvent(request)).toEqual({ calendarEventId: event.id, calendarHtmlLink: event.htmlLink });
    const [url, init] = fetcher.mock.calls[2];
    expect(url).toContain("group%40example.org/events?sendUpdates=all");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toMatchObject({ id: "readinggroup44", start: { dateTime: request.scheduledAt }, end: { dateTime: "2030-01-15T01:30:00.000Z" }, attendees: event.attendees });
    expect(fetcher.mock.calls[0][1]?.body).toBeInstanceOf(URLSearchParams);
  });

  it("recovers an existing event without sending new Calendar updates", async () => {
    const fetcher = mockFetch(json(event));
    await (await connectGoogleInvites(config, fetcher)).ensureCalendarEvent(request);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][1]?.method).toBeUndefined();
  });

  it("reads the winning event after a concurrent insert conflict", async () => {
    const fetcher = mockFetch(json({}, 404), json({}, 409), json(event));
    expect((await (await connectGoogleInvites(config, fetcher)).ensureCalendarEvent(request)).calendarEventId).toBe(event.id);
    expect(fetcher.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(2); // OAuth + one insert
  });

  it("does not reuse a cancelled, moved or unrelated event", async () => {
    for (const patch of [{ status: "cancelled" }, { location: "Elsewhere" }, { extendedProperties: {} }]) {
      const fetcher = mockFetch(json({ ...event, ...patch }));
      await expect((await connectGoogleInvites(config, fetcher)).ensureCalendarEvent(request)).rejects.toThrow("differs");
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });

  it("does not recreate a deleted saved Calendar event", async () => {
    const fetcher = mockFetch(json({}, 404));
    await expect((await connectGoogleInvites(config, fetcher)).ensureCalendarEvent({ ...request, calendarEventId: event.id })).rejects.toThrow("missing");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("sends private UTF-8 multipart mail with the sign-in RSVP destination and Calendar link", async () => {
    const fetcher = mockFetch(json({ id: "gmail-receipt" }));
    const transport = await connectGoogleInvites(config, fetcher);
    expect(await transport.sendRsvpEmail(request, "maya@example.org", { calendarEventId: event.id, calendarHtmlLink: event.htmlLink })).toBe("gmail-receipt");
    const mime = Buffer.from(JSON.parse(fetcher.mock.calls[1][1]!.body as string).raw, "base64url").toString();
    expect(mime).toContain("To: maya@example.org\r\n");
    expect(mime).not.toContain("priya@example.org");
    expect(mime).not.toMatch(/\r\n(?:Cc|Bcc):/i);
    const parts = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/g)].map((m) => Buffer.from(m[1], "base64").toString());
    expect(parts).toHaveLength(2);
    expect(parts[0]).toContain("https://portal.example.org/me/rsvps");
    expect(parts[0]).toContain(event.htmlLink);
    expect(parts[1]).toContain("Think &lt;Coffee&gt;");
    expect(parts[1]).not.toContain("<!--");
    expect(parts[1]).not.toMatch(/\{\{|__CTA|__WORDMARK/);
  });

  it.each([[403, true], [429, true], [500, false]])("classifies HTTP %i without exposing the provider body", async (status, definitelyUnsent) => {
    const fetcher = mockFetch(json({ error: "SECRET member data" }, status));
    const transport = await connectGoogleInvites(config, fetcher);
    try {
      await transport.sendRsvpEmail(request, "maya@example.org", { calendarEventId: event.id, calendarHtmlLink: event.htmlLink });
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(GoogleInviteError);
      expect((error as GoogleInviteError).definitelyUnsent).toBe(definitelyUnsent);
      expect((error as Error).message).not.toContain("SECRET");
    }
    expect(fetcher).toHaveBeenCalledTimes(2); // no send retries
  });
});
