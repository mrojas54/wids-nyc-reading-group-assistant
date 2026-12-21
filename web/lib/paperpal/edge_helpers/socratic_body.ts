// Body checks for the analyze-socratic Edge Function. Like parse_body.ts,
// this file has no Deno or Supabase imports, so the Edge Function (Deno)
// and Vitest (Node) can both import it.

import type { SocraticHistoryEntry } from "../wire.ts";

export type ParsedSocraticBody = {
  paperId: number;
  promptId: string;
  promptTopic: string;
  openingQuestion: string;
  scriptedProbes: string[];
  history: SocraticHistoryEntry[];
  userResponse: string;
  turnNumber: number;
};

/** The 400 error codes. The web client and logs read these, so keep them. */
export type SocraticBodyError =
  | "invalid_json"
  | "paper_id_required"
  | "missing_required_field"
  | "turn_number_must_be_positive_int";

type Fields = Record<string, unknown>;

function isPositiveInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Keep the history entries that have text. A role other than "ai" is "user". */
export function parseSocraticHistory(raw: unknown): SocraticHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Fields => e !== null && typeof e === "object")
    .map((e): SocraticHistoryEntry => ({
      role: e.role === "ai" ? "ai" : "user",
      text: text(e.text),
    }))
    .filter((e) => e.text);
}

/**
 * Check a parsed JSON body. Returns the fields, or the error code for a
 * 400 response. A body that is not a JSON object (null, an array, a number
 * or a string) is "invalid_json".
 */
export function parseSocraticBody(raw: unknown): ParsedSocraticBody | { error: SocraticBodyError } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "invalid_json" };
  }
  const body = raw as Fields;
  if (!isPositiveInt(body.paper_id)) return { error: "paper_id_required" };

  const promptId = text(body.prompt_id);
  const promptTopic = text(body.prompt_topic);
  const openingQuestion = text(body.opening_question);
  const userResponse = text(body.user_response);
  if (!promptId || !promptTopic || !openingQuestion || !userResponse) {
    return { error: "missing_required_field" };
  }
  if (!isPositiveInt(body.turn_number)) return { error: "turn_number_must_be_positive_int" };

  const scriptedProbes = Array.isArray(body.scripted_probes)
    ? body.scripted_probes.filter((s): s is string => typeof s === "string")
    : [];

  return {
    paperId: body.paper_id,
    promptId,
    promptTopic,
    openingQuestion,
    scriptedProbes,
    history: parseSocraticHistory(body.history),
    userResponse,
    turnNumber: body.turn_number,
  };
}

/** The paper_socratic_turns row for one turn. */
export function socraticTurnRow(
  turn: ParsedSocraticBody,
  memberId: number,
  result: { nextQuestion: string; summary?: string | null; meta: { provider: string; model: string } },
) {
  return {
    paper_id: turn.paperId,
    member_id: memberId,
    prompt_id: turn.promptId,
    turn_number: turn.turnNumber,
    user_response: turn.userResponse,
    ai_next_question: result.nextQuestion,
    ai_summary: result.summary ?? null,
    provider: result.meta.provider,
    model: result.meta.model,
  };
}
