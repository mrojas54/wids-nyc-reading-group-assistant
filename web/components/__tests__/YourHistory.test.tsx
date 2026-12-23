/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import type { HistoryItem } from "@/lib/queries";
import { YourHistory } from "../YourHistory";

afterEach(cleanup);

describe("YourHistory", () => {
  it.each([
    { type: "reading_group", paper_title: "TimesFM", expected: "TimesFM" },
    { type: "vibe_session", paper_title: null, expected: "Vibe session ✨" },
    { type: "admin", paper_title: null, expected: "Admin meeting" },
    { type: "reading_group", paper_title: null, expected: "Meetup" },
  ] as const)('shows "$expected" without a companion link', ({ type, paper_title, expected }) => {
    const item = {
      meeting_id: 5,
      type,
      paper_title,
      date: "2026-09-26T22:00:00Z",
      companion_url: null,
    };
    render(<YourHistory items={[item]} />);

    const row = within(screen.getByRole("listitem"));
    expect(row.getByText(expected)).toBeVisible();
    expect(row.queryByRole("link")).toBeNull();
  });

  it("shows the Paper Pal link only on the TimesFM row", () => {
    const timesFM: HistoryItem = {
      meeting_id: 5,
      type: "reading_group",
      paper_title: "TimesFM",
      date: "2026-09-26T22:00:00Z",
      companion_url: "/papers/17",
    };
    const vibeSession: HistoryItem = {
      meeting_id: 6,
      type: "vibe_session",
      paper_title: null,
      date: "2026-09-19T22:00:00Z",
      companion_url: null,
    };
    render(<YourHistory items={[timesFM, vibeSession]} />);

    const paperRow = within(screen.getByText("TimesFM").closest("li")!);
    const vibeRow = within(screen.getByText("Vibe session ✨").closest("li")!);
    const link = paperRow.getByRole("link", { name: /Paper Pal/ });
    expect(link).toHaveAttribute("href", "/papers/17");
    expect(vibeRow.queryByRole("link")).toBeNull();
  });
});
