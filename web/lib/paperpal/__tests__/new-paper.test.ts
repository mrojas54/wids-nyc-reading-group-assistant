import { describe, expect, it, vi } from "vitest";
import type { SseFrame } from "@/lib/sse";
import {
  MAX_PDF_BYTES,
  analyzePaperUrl,
  consumeAnalyzeStream,
  pdfFileError,
  responseFailure,
  submittingLabel,
  uploadErrorMessage,
} from "../new-paper";

async function* frames(list: SseFrame[], failAfter?: Error): AsyncGenerator<SseFrame> {
  for (const f of list) yield f;
  if (failAfter) throw failAfter;
}

describe("pdfFileError", () => {
  it("accepts a PDF at the size limit", () => {
    expect(pdfFileError({ type: "application/pdf", size: MAX_PDF_BYTES })).toBeNull();
  });
  it("rejects a PDF one byte over the limit", () => {
    expect(pdfFileError({ type: "application/pdf", size: MAX_PDF_BYTES + 1 })).toMatch(/32 MB/);
  });
  it("rejects a file that is not a PDF, before the size check", () => {
    expect(pdfFileError({ type: "text/plain", size: MAX_PDF_BYTES + 1 })).toBe(
      "Please choose a PDF file.",
    );
  });
});

describe("analyzePaperUrl", () => {
  it("returns null when the Supabase URL is missing or empty", () => {
    expect(analyzePaperUrl(undefined)).toBeNull();
    expect(analyzePaperUrl("")).toBeNull();
  });
  it("removes trailing slashes", () => {
    expect(analyzePaperUrl("https://x.supabase.co///")).toBe(
      "https://x.supabase.co/functions/v1/analyze-paper",
    );
  });
});

describe("uploadErrorMessage", () => {
  it.each([
    "new row violates row-level security policy",
    "Permission denied",
  ])("maps %s to the permission message", (msg) => {
    expect(uploadErrorMessage(msg)).toBe("You don't have permission to synthesize this paper.");
  });
  it("keeps other messages", () => {
    expect(uploadErrorMessage("Payload too large")).toBe("Upload failed: Payload too large");
  });
  it("asks for a retry when there is no message", () => {
    expect(uploadErrorMessage(undefined)).toBe("Upload failed: please retry.");
    expect(uploadErrorMessage("")).toBe("Upload failed: please retry.");
  });
});

describe("responseFailure", () => {
  it("sends 401 to sign-in", () => {
    expect(responseFailure(401, {})).toEqual({ kind: "signin" });
  });
  it("shows the retry time for 429", () => {
    expect(responseFailure(429, { retry_after_seconds: 87 })).toEqual({
      kind: "error",
      message: "Rate-limited — try again in 87s.",
    });
  });
  it("shows a general retry for 429 without a numeric retry time", () => {
    for (const body of [undefined, {}, { retry_after_seconds: "soon" }]) {
      expect(responseFailure(429, body)).toEqual({
        kind: "error",
        message: "Rate-limited — please retry shortly.",
      });
    }
  });
  it("shows the gate message for 403", () => {
    expect(responseFailure(403, undefined)).toEqual({
      kind: "error",
      message: "You can only synthesize papers you own or lead.",
    });
  });
  it("shows a general failure for other statuses", () => {
    expect(responseFailure(500, undefined)).toEqual({
      kind: "error",
      message: "Synthesis failed — please retry.",
    });
  });
});

describe("consumeAnalyzeStream", () => {
  it("reports each stage, then opens the paper from the complete frame", async () => {
    const onStage = vi.fn();
    const out = await consumeAnalyzeStream(
      frames([
        { event: "stage", data: { stage: "parsing_pdf", elapsed_ms: 1 } },
        { event: "stage", data: { stage: "persisting", elapsed_ms: 2 } },
        { event: "complete", data: { paper_id: 7 } },
        { event: "stage", data: { stage: "persisting", elapsed_ms: 3 } },
      ]),
      42,
      onStage,
    );
    expect(out).toEqual({ kind: "done", paperId: 7 });
    expect(onStage.mock.calls).toEqual([["parsing_pdf"], ["persisting"]]);
  });

  it("opens the form's paper when the complete frame has no paper_id", async () => {
    const out = await consumeAnalyzeStream(frames([{ event: "complete", data: {} }]), 42, vi.fn());
    expect(out).toEqual({ kind: "done", paperId: 42 });
  });

  it("shows the error frame's message", async () => {
    const out = await consumeAnalyzeStream(
      frames([{ event: "error", data: { message: "provider failed" } }]),
      42,
      vi.fn(),
    );
    expect(out).toEqual({ kind: "error", message: "provider failed" });
  });

  it("uses the default text when the error frame has no usable message", async () => {
    for (const data of [null, {}, { message: "" }, { message: "  " }, { message: 5 }]) {
      const out = await consumeAnalyzeStream(frames([{ event: "error", data }]), 42, vi.fn());
      expect(out).toEqual({ kind: "error", message: "Synthesis failed." });
    }
  });

  it("ignores unknown events", async () => {
    const out = await consumeAnalyzeStream(
      frames([{ event: "ping", data: null }, { event: "complete", data: { paper_id: 3 } }]),
      42,
      vi.fn(),
    );
    expect(out).toEqual({ kind: "done", paperId: 3 });
  });

  it("reports a stream that fails", async () => {
    const out = await consumeAnalyzeStream(frames([], new Error("reset")), 42, vi.fn());
    expect(out).toEqual({ kind: "error", message: "reset" });
  });

  it("reports a stream that ends without complete", async () => {
    const out = await consumeAnalyzeStream(frames([]), 42, vi.fn());
    expect(out).toEqual({
      kind: "error",
      message: "Synthesis ended unexpectedly. Please retry.",
    });
  });
});

describe("submittingLabel", () => {
  it("shows step 1 before the first stage", () => {
    expect(submittingLabel(null)).toBe("Synthesizing… (step 1 / 4)");
  });
  it("counts the stage position", () => {
    expect(submittingLabel("drafting_assessment")).toBe("Synthesizing… (step 3 / 4)");
    expect(submittingLabel("persisting")).toBe("Synthesizing… (step 4 / 4)");
  });
});
