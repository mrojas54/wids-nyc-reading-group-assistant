"use client";

// NewPaperForm — client component for /new.
//
// Owns the upload → POST → SSE consumer flow that replaces the
// /wids-make-companion slash command. See spec §13.2 for the contract
// reason we use fetch() + readSseFrames instead of EventSource (POST
// bodies aren't supported by the EventSource API).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { readSseFrames } from "@/lib/sse";
import type { AnalyzePaperRequest } from "@/lib/paperpal/wire";
import {
  type AnalyzeOutcome,
  type AnalyzePhase,
  SIGN_IN_PATH,
  analyzePaperUrl,
  consumeAnalyzeStream,
  pdfFileError,
  responseFailure,
  submittingLabel,
  uploadErrorMessage,
} from "@/lib/paperpal/new-paper";

export function NewPaperForm({ paperId }: { paperId: number }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<AnalyzePhase>(null);
  const [submitting, setSubmitting] = useState(false);

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    const problem = f ? pdfFileError(f) : null;
    setError(problem);
    setFile(problem ? null : f);
  }

  function finish(outcome: AnalyzeOutcome) {
    if (outcome.kind === "done") {
      setPhase("complete");
      router.push(`/papers/${outcome.paperId}`);
      return;
    }
    setSubmitting(false);
    setPhase(null);
    if (outcome.kind === "signin") router.push(SIGN_IN_PATH);
    else setError(outcome.message);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || submitting) return;
    setError(null);
    setSubmitting(true);
    finish(await runAnalysis(file));
  }

  // The steps in order. Config and session are checked before the
  // (non-transactional) Storage upload, so neither can orphan a PDF object,
  // and a signed-out person goes to sign-in instead of an RLS denial.
  // The session is read again after the upload: a long upload can outlast
  // the first token, and Supabase may have refreshed it meanwhile.
  async function runAnalysis(pdf: File): Promise<AnalyzeOutcome> {
    const fnUrl = analyzePaperUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (!fnUrl) {
      return { kind: "error", message: "Configuration error: Supabase URL is not set." };
    }

    const sb = createSupabaseBrowserClient();
    const currentToken = async () =>
      (await sb.auth.getSession()).data?.session?.access_token ?? null;
    if (!(await currentToken())) return { kind: "signin" };

    const path = `${paperId}/${crypto.randomUUID()}.pdf`;
    const upload = await sb.storage.from("papers-pdfs").upload(path, pdf);
    if (upload.error) {
      return { kind: "error", message: uploadErrorMessage(upload.error.message) };
    }

    const token = await currentToken();
    if (!token) return { kind: "signin" };

    const body: AnalyzePaperRequest = { paper_id: paperId, pdf_storage_path: path };
    let res: Response;
    try {
      res = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
    }

    if (!res.ok) {
      // Only a 429 has a body the form uses. For other statuses, do not
      // wait for a body that can stall.
      const data: unknown =
        res.status === 429 ? await res.json().catch(() => undefined) : undefined;
      return responseFailure(res.status, data);
    }
    return consumeAnalyzeStream(readSseFrames(res), paperId, setPhase);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <label
          htmlFor="paper-pdf"
          className="block text-sm font-medium"
          style={{ color: "var(--color-paper-700)" }}
        >
          Paper PDF (max 32 MB)
        </label>
        <input
          id="paper-pdf"
          type="file"
          accept="application/pdf"
          onChange={onFileChange}
          disabled={submitting}
          className="block w-full text-sm"
        />
      </div>

      <button
        type="submit"
        disabled={!file || submitting}
        className="pp-btn pp-btn-primary"
      >
        {submitting ? submittingLabel(phase) : "Generate companion"}
      </button>

      {error && (
        <p
          role="alert"
          className="rounded-md border p-3 text-sm"
          style={{
            background: "var(--bg-surface-sunken)",
            borderColor: "var(--border-1)",
            color: "var(--color-magenta-700, #a13)",
          }}
        >
          {error}
        </p>
      )}
    </form>
  );
}
