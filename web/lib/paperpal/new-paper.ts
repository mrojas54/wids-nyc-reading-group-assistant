// Rules for the /new "Generate companion" form (app/new/NewPaperForm.tsx).
//
// The form uploads a PDF to Storage, POSTs to the analyze-paper Edge
// Function, and reads its SSE stream. These helpers hold the checks and the
// text the person sees, so the component keeps only the order of the steps.

import type { SseFrame } from "@/lib/sse";
import type {
  AnalyzePaperCompleteEvent,
  AnalyzePaperRateLimited,
  AnalyzePaperStage,
  AnalyzePaperStageEvent,
} from "@/lib/paperpal/wire";

export const MAX_PDF_BYTES = 32 * 1024 * 1024;

export const ANALYZE_STAGES: readonly AnalyzePaperStage[] = [
  "parsing_pdf",
  "generating_synthesis",
  "drafting_assessment",
  "persisting",
];

export type AnalyzePhase = AnalyzePaperStage | "complete" | null;

/** How the flow ends: go to sign-in, show an error, or open the paper. */
export type AnalyzeOutcome =
  | { kind: "signin" }
  | { kind: "error"; message: string }
  | { kind: "done"; paperId: number };

export const SIGN_IN_PATH = "/?next=/new";

/** The error for a chosen file, or null when the form can take it. */
export function pdfFileError(file: Pick<File, "type" | "size">): string | null {
  if (file.type !== "application/pdf") return "Please choose a PDF file.";
  if (file.size > MAX_PDF_BYTES) return "File is too large. Maximum is 32 MB.";
  return null;
}

/** The analyze-paper URL, or null when the Supabase URL is not set. */
export function analyzePaperUrl(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/analyze-paper`;
}

/** The text for a failed Storage upload. RLS denials get a plain message. */
export function uploadErrorMessage(message: string | null | undefined): string {
  const msg = message ?? "";
  if (/row-level security|policy|permission/i.test(msg)) {
    return "You don't have permission to synthesize this paper.";
  }
  return `Upload failed: ${msg || "please retry."}`;
}

/**
 * The outcome for a non-2xx analyze-paper response. `body` is the parsed
 * JSON body, or undefined when it did not parse.
 */
export function responseFailure(status: number, body: unknown): AnalyzeOutcome {
  if (status === 401) return { kind: "signin" };
  if (status === 429) {
    const retry = (body as Partial<AnalyzePaperRateLimited> | undefined)
      ?.retry_after_seconds;
    return {
      kind: "error",
      message:
        typeof retry === "number"
          ? `Rate-limited — try again in ${retry}s.`
          : "Rate-limited — please retry shortly.",
    };
  }
  if (status === 403) {
    return { kind: "error", message: "You can only synthesize papers you own or lead." };
  }
  return { kind: "error", message: "Synthesis failed — please retry." };
}

function nonEmptyString(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

/**
 * Read analyze-paper SSE frames to the end. Calls onStage for each stage
 * frame. A `complete` frame without a numeric paper_id opens the paper the
 * form was started for.
 */
export async function consumeAnalyzeStream(
  frames: AsyncIterable<SseFrame>,
  paperId: number,
  onStage: (stage: AnalyzePaperStage) => void,
): Promise<AnalyzeOutcome> {
  try {
    for await (const frame of frames) {
      if (frame.event === "stage") {
        onStage((frame.data as AnalyzePaperStageEvent).stage);
      } else if (frame.event === "complete") {
        const id = (frame.data as Partial<AnalyzePaperCompleteEvent> | null)?.paper_id;
        return { kind: "done", paperId: typeof id === "number" ? id : paperId };
      } else if (frame.event === "error") {
        const message = (frame.data as { message?: unknown } | null)?.message;
        return { kind: "error", message: nonEmptyString(message) ?? "Synthesis failed." };
      }
    }
  } catch (e) {
    return { kind: "error", message: e instanceof Error ? e.message : "Stream failed." };
  }
  return { kind: "error", message: "Synthesis ended unexpectedly. Please retry." };
}

/** The button text while the form runs, such as "step 2 / 4". */
export function submittingLabel(phase: AnalyzePhase): string {
  const idx = phase && phase !== "complete" ? ANALYZE_STAGES.indexOf(phase) + 1 : 0;
  return `Synthesizing… (step ${Math.max(1, idx)} / ${ANALYZE_STAGES.length})`;
}
