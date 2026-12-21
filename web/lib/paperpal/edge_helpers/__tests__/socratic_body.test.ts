import { describe, expect, it } from "vitest";
import { parseSocraticBody, parseSocraticHistory, socraticTurnRow } from "../socratic_body";

const valid = {
  paper_id: 7,
  prompt_id: "p1",
  prompt_topic: "topic",
  opening_question: "Q?",
  user_response: "A.",
  turn_number: 1,
};

describe("parseSocraticBody", () => {
  it("returns the fields of a valid body, with empty probes and history", () => {
    expect(parseSocraticBody(valid)).toEqual({
      paperId: 7,
      promptId: "p1",
      promptTopic: "topic",
      openingQuestion: "Q?",
      scriptedProbes: [],
      history: [],
      userResponse: "A.",
      turnNumber: 1,
    });
  });

  it.each([null, [], [valid], 42, "text", true])("refuses the body %o as invalid_json", (raw) => {
    expect(parseSocraticBody(raw)).toEqual({ error: "invalid_json" });
  });

  it.each([undefined, "7", 0, -1, 1.5, Number.NaN])("refuses paper_id %o", (paper_id) => {
    expect(parseSocraticBody({ ...valid, paper_id })).toEqual({ error: "paper_id_required" });
  });

  it.each(["prompt_id", "prompt_topic", "opening_question", "user_response"])(
    "refuses an empty or missing %s",
    (key) => {
      expect(parseSocraticBody({ ...valid, [key]: "" })).toEqual({ error: "missing_required_field" });
      expect(parseSocraticBody({ ...valid, [key]: 3 })).toEqual({ error: "missing_required_field" });
    },
  );

  it("checks paper_id before the text fields, and the text fields before turn_number", () => {
    expect(parseSocraticBody({ paper_id: 0 })).toEqual({ error: "paper_id_required" });
    expect(parseSocraticBody({ paper_id: 7, turn_number: 0 })).toEqual({
      error: "missing_required_field",
    });
  });

  it.each([undefined, 0, 2.5, "1"])("refuses turn_number %o", (turn_number) => {
    expect(parseSocraticBody({ ...valid, turn_number })).toEqual({
      error: "turn_number_must_be_positive_int",
    });
  });

  it("keeps only the string probes", () => {
    const r = parseSocraticBody({ ...valid, scripted_probes: ["a", 1, null, "b"] });
    expect(r).toMatchObject({ scriptedProbes: ["a", "b"] });
  });
});

describe("parseSocraticHistory", () => {
  it("returns an empty list for a value that is not an array", () => {
    expect(parseSocraticHistory(undefined)).toEqual([]);
    expect(parseSocraticHistory({ role: "ai", text: "x" })).toEqual([]);
  });

  it("keeps entries with text and makes any role other than ai a user", () => {
    expect(
      parseSocraticHistory([
        { role: "ai", text: "Q" },
        { role: "system", text: "S" },
        { text: "T" },
        { role: "ai", text: "" },
        { role: "ai", text: 5 },
        null,
        "loose",
      ]),
    ).toEqual([
      { role: "ai", text: "Q" },
      { role: "user", text: "S" },
      { role: "user", text: "T" },
    ]);
  });
});

describe("socraticTurnRow", () => {
  const turn = parseSocraticBody(valid);
  if ("error" in turn) throw new Error("fixture must parse");

  it("builds the transcript row", () => {
    expect(
      socraticTurnRow(turn, 9, {
        nextQuestion: "Why?",
        summary: "S",
        meta: { provider: "claude", model: "m" },
      }),
    ).toEqual({
      paper_id: 7,
      member_id: 9,
      prompt_id: "p1",
      turn_number: 1,
      user_response: "A.",
      ai_next_question: "Why?",
      ai_summary: "S",
      provider: "claude",
      model: "m",
    });
  });

  it("stores a null summary when the provider gives none", () => {
    const row = socraticTurnRow(turn, 9, { nextQuestion: "Why?", meta: { provider: "p", model: "m" } });
    expect(row.ai_summary).toBeNull();
  });
});
