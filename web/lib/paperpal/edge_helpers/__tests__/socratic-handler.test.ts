// Behavior tests for the analyze-socratic Edge Function handler. They load
// the real Deno entrypoint with Deno.serve stubbed, as socratic-deadline
// does, and check each POST response and its error code. They do not cover
// the OPTIONS preflight (handlePreflight in _shared/cors.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";

const mocks = vi.hoisted(() => ({
  provider: vi.fn(),
  insert: vi.fn(),
  insertResult: vi.fn(),
  memberId: vi.fn(),
  gate: vi.fn(),
  bearer: vi.fn(),
  title: vi.fn(),
}));
vi.mock("../../../../../supabase/functions/_shared/supabase.ts", () => ({
  extractBearer: mocks.bearer,
  authClient: () => ({ from: () => ({ select: () => ({ eq: () => ({
    maybeSingle: async () => ({ data: mocks.title() }),
  }) }) }) }),
  serviceClient: () => ({ from: () => ({ insert: mocks.insert }) }),
}));
vi.mock("../../../../../supabase/functions/_shared/gate.ts", () => ({
  currentMemberId: mocks.memberId,
  canRequestHint: mocks.gate,
}));
vi.mock("@/lib/paperpal/providers/index.ts", () => ({
  nextSocraticTurn: mocks.provider,
  resolveProvider: () => "gemini",
}));

let handler: (request: Request) => Promise<Response>;
beforeEach(async () => {
  vi.stubGlobal("Deno", {
    serve: (callback: typeof handler) => { handler = callback; },
    env: { get: () => undefined },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.bearer.mockReturnValue("fixture-token");
  mocks.memberId.mockResolvedValue(7);
  mocks.gate.mockResolvedValue(true);
  mocks.title.mockReturnValue({ title: "Fixture paper" });
  mocks.insertResult.mockResolvedValue({ error: null });
  mocks.insert.mockReturnValue({ abortSignal: mocks.insertResult });
  mocks.provider.mockResolvedValue({
    nextQuestion: "Why?",
    summary: "So far",
    meta: { provider: "gemini", model: "fixture" },
  });
  vi.resetModules();
  await import(resolve(process.cwd(), "../supabase/functions/analyze-socratic/index.ts"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const valid = {
  paper_id: 7,
  prompt_id: "p1",
  prompt_topic: "topic",
  opening_question: "Q?",
  user_response: "A.",
  turn_number: 2,
};

function post(body: unknown, init: RequestInit = {}): Request {
  return new Request("https://fixture.test", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
}

async function call(req: Request): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await handler(req);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("analyze-socratic — request checks", () => {
  it("refuses a method other than POST", async () => {
    const res = await call(new Request("https://fixture.test", { method: "GET" }));
    expect(res).toEqual({ status: 405, body: { error: "method_not_allowed" } });
  });

  it("refuses a request without a bearer token", async () => {
    mocks.bearer.mockReturnValue(null);
    expect(await call(post(valid))).toEqual({ status: 401, body: { error: "missing_bearer_token" } });
  });

  it("refuses a body that is not JSON", async () => {
    expect(await call(post("{nope"))).toEqual({ status: 400, body: { error: "invalid_json" } });
  });

  it.each(["null", "[]", "42", '"text"'])("refuses the JSON value %s as the body", async (raw) => {
    expect(await call(post(raw))).toEqual({ status: 400, body: { error: "invalid_json" } });
  });

  it("sends CORS headers with the 400 for a null body, so the browser can read it", async () => {
    const origin = "https://preview.example.vercel.app";
    const res = await handler(post("null", { headers: { Origin: origin } }));
    expect(res.status).toBe(400);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(await res.json()).toEqual({ error: "invalid_json" });
  });

  it.each([
    [{ paper_id: "7" }, "paper_id_required"],
    [{ paper_id: 0 }, "paper_id_required"],
    [{ paper_id: 1.5 }, "paper_id_required"],
    [{ prompt_id: "" }, "missing_required_field"],
    [{ prompt_topic: 5 }, "missing_required_field"],
    [{ opening_question: undefined }, "missing_required_field"],
    [{ user_response: "" }, "missing_required_field"],
    [{ turn_number: 0 }, "turn_number_must_be_positive_int"],
    [{ turn_number: "2" }, "turn_number_must_be_positive_int"],
  ])("refuses %o with %s", async (change, code) => {
    expect(await call(post({ ...valid, ...change }))).toEqual({ status: 400, body: { error: code } });
    expect(mocks.provider).not.toHaveBeenCalled();
  });
});

describe("analyze-socratic — gate", () => {
  it("refuses a caller with no member row", async () => {
    mocks.memberId.mockResolvedValue(null);
    expect(await call(post(valid))).toEqual({ status: 401, body: { error: "no_member" } });
  });

  it("gives 502 when the gate query fails", async () => {
    mocks.gate.mockRejectedValue(new Error("db down"));
    expect(await call(post(valid))).toEqual({
      status: 502,
      body: { error: "gate_check_failed", detail: "db down" },
    });
  });

  it("refuses a member who is not attending", async () => {
    mocks.gate.mockResolvedValue(false);
    expect(await call(post(valid))).toEqual({
      status: 403,
      body: { error: "not_attending_meeting_for_paper" },
    });
    expect(mocks.provider).not.toHaveBeenCalled();
  });
});

describe("analyze-socratic — turn", () => {
  it("sends the cleaned input to the provider and returns its question", async () => {
    const res = await call(post({
      ...valid,
      scripted_probes: ["probe", 3, null],
      history: [
        { role: "ai", text: "Q?" },
        { role: "bot", text: "kept as user" },
        { role: "user", text: "" },
        { role: "user" },
        null,
        "loose",
      ],
    }));
    expect(res).toEqual({
      status: 200,
      body: { next_question: "Why?", summary: "So far", provider: "gemini", model: "fixture" },
    });
    expect(mocks.provider.mock.calls[0][0]).toEqual({
      paperTitle: "Fixture paper",
      promptTopic: "topic",
      openingQuestion: "Q?",
      scriptedProbes: ["probe"],
      history: [
        { role: "ai", text: "Q?" },
        { role: "user", text: "kept as user" },
      ],
      userResponse: "A.",
      turnNumber: 2,
    });
  });

  it("uses empty probes and history when they are not arrays", async () => {
    await call(post({ ...valid, scripted_probes: "x", history: { role: "ai" } }));
    expect(mocks.provider.mock.calls[0][0]).toMatchObject({ scriptedProbes: [], history: [] });
  });

  it("uses a stand-in title when the paper row is missing", async () => {
    mocks.title.mockReturnValue(null);
    await call(post(valid));
    expect(mocks.provider.mock.calls[0][0].paperTitle).toBe("this paper");
  });

  it("records the turn with the member and the provider result", async () => {
    mocks.memberId.mockResolvedValue(42);
    await call(post(valid));
    expect(mocks.insert).toHaveBeenCalledWith({
      paper_id: 7,
      member_id: 42,
      prompt_id: "p1",
      turn_number: 2,
      user_response: "A.",
      ai_next_question: "Why?",
      ai_summary: "So far",
      provider: "gemini",
      model: "fixture",
    });
  });

  it("returns a null summary when the provider gives none", async () => {
    mocks.provider.mockResolvedValue({ nextQuestion: "Why?", meta: { provider: "gemini", model: "m" } });
    const res = await call(post(valid));
    expect(res.body.summary).toBeNull();
    expect(mocks.insert.mock.calls[0][0].ai_summary).toBeNull();
  });

  it("still returns the question when the transcript insert fails", async () => {
    mocks.insertResult.mockResolvedValue({ error: { message: "duplicate", code: "23505" } });
    const res = await call(post(valid));
    expect(res.status).toBe(200);
    expect(console.error).toHaveBeenCalledWith(
      "[analyze-socratic] transcript insert failed:",
      { message: "duplicate", code: "23505" },
    );
  });

  it("gives 502 when the provider fails", async () => {
    mocks.provider.mockRejectedValue(new Error("upstream 500"));
    expect(await call(post(valid))).toEqual({
      status: 502,
      body: { error: "provider_failed", detail: "upstream 500" },
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
