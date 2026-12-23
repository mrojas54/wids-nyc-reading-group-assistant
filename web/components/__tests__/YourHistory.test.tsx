/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import { YourHistory } from "../YourHistory";

afterEach(cleanup);

describe("YourHistory", () => {
  it.each([
    { type: "reading_group", paper_title: "TimesFM", expected: "TimesFM" },
    { type: "vibe_session", paper_title: null, expected: "Vibe session ✨" },
    { type: "admin", paper_title: null, expected: "Admin meeting" },
    { type: "reading_group", paper_title: null, expected: "Meetup" },
  ] as const)('shows "$expected" in the history row', ({ type, paper_title, expected }) => {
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
});
