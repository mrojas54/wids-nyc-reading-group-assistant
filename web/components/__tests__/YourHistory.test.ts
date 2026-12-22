import { describe, it, expect } from "vitest";
import { historyTitle } from "../YourHistory";

describe("historyTitle", () => {
  it("uses the paper title when the meeting has a paper", () => {
    expect(historyTitle({ type: "reading_group", paper_title: "TimesFM" })).toBe("TimesFM");
  });

  it("gives a vibe session a fun label instead of (no paper)", () => {
    expect(historyTitle({ type: "vibe_session", paper_title: null })).toBe("Vibe session ✨");
  });

  it("names an admin meeting", () => {
    expect(historyTitle({ type: "admin", paper_title: null })).toBe("Admin meeting");
  });

  it("keeps (no paper) for a reading group with no paper", () => {
    expect(historyTitle({ type: "reading_group", paper_title: null })).toBe("(no paper)");
  });
});
