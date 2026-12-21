// analyze-socratic — next-turn Socratic conversation about a paper.
//
// Spec: docs/superpowers/specs/2026-05-17-paper-pal-edge-functions.md §4.3
//
// Gate: same as analyze-hint — attending RSVP for any meeting using this
// paper (operator/admin always pass).
//
// Side effect: append a row to paper_socratic_turns capturing the user's
// response + the AI's next_question + provider/model. RLS blocks direct
// member-context inserts; we use the service-role client.
import { requestDeadline, withDeadline } from "../../../web/lib/paperpal/edge_helpers/request-deadline.ts";
import { handlePreflight } from "../_shared/cors.ts";
import { authClient, serviceClient, extractBearer } from "../_shared/supabase.ts";
import { canRequestHint, currentMemberId } from "../_shared/gate.ts";
import {
  parseSocraticBody,
  socraticTurnRow,
} from "../../../web/lib/paperpal/edge_helpers/socratic_body.ts";
import { errorResponse, jsonResponse } from "../_shared/json.ts";
import {
  nextSocraticTurn,
  resolveProvider,
} from "../../../web/lib/paperpal/providers/index.ts";

Deno.serve(async (req) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  const origin = req.headers.get("origin");
  const deadline = requestDeadline(req);

  if (req.method !== "POST") return errorResponse(origin, 405, "method_not_allowed");

  const jwt = extractBearer(req);
  if (!jwt) return errorResponse(origin, 401, "missing_bearer_token");

  let raw: unknown;
  try {
    raw = await req.json();
  } catch (_e) {
    return errorResponse(origin, 400, "invalid_json");
  }
  const turn = parseSocraticBody(raw);
  if ("error" in turn) return errorResponse(origin, 400, turn.error);
  const { paperId } = turn;

  const sbAuth = authClient(jwt);
  const sbSvc = serviceClient();

  const memberId = await currentMemberId(sbAuth);
  if (memberId == null) return errorResponse(origin, 401, "no_member");

  // See analyze-hint for the throw-vs-false rationale — a DB error here
  // should give the user a "retry later" (502) signal, not a misleading
  // 403 forged from a query failure.
  let allowed: boolean;
  try {
    allowed = await canRequestHint(sbAuth, paperId, memberId);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return errorResponse(origin, 502, "gate_check_failed", { detail: message });
  }
  if (!allowed) return errorResponse(origin, 403, "not_attending_meeting_for_paper");

  const { data: paperRow } = await sbAuth
    .from("papers")
    .select("title")
    .eq("id", paperId)
    .maybeSingle();

  const provider = resolveProvider({
    envDefault: Deno.env.get("PAPER_PAL_PROVIDER"),
    callerIsAdmin: false,
  });

  try {
    return await withDeadline(deadline, req.signal, async (signal) => {
      const result = await nextSocraticTurn(
        {
          paperTitle: paperRow?.title ?? "this paper",
          promptTopic: turn.promptTopic,
          openingQuestion: turn.openingQuestion,
          scriptedProbes: turn.scriptedProbes,
          history: turn.history,
          userResponse: turn.userResponse,
          turnNumber: turn.turnNumber,
        },
        { provider, signal },
      );

      signal.throwIfAborted();
      // Append transcript row via service-role (RLS blocks member inserts).
      const { error: insErr } = await sbSvc
        .from("paper_socratic_turns")
        .insert(socraticTurnRow(turn, memberId, result))
        .abortSignal(signal);
      if (insErr) {
        // Don't fail the user-facing response over a transcript log miss —
        // log to stderr and still return the next question. Pass the full
        // error object (not just .message) so on-call can distinguish a
        // constraint violation (duplicate turn_number) from an RLS deny
        // from a network timeout — only the full object carries `code`,
        // `details`, and `hint`.
        console.error("[analyze-socratic] transcript insert failed:", insErr);
      }

      return jsonResponse(origin, {
        next_question: result.nextQuestion,
        summary: result.summary ?? null,
        provider: result.meta.provider,
        model: result.meta.model,
      });
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[analyze-socratic] failure", message);
    return errorResponse(origin, 502, "provider_failed", { detail: message });
  }
});
