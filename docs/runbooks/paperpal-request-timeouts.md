# Paper Pal request deadlines

Tutor requests and written-hint requests have one client deadline of 30 seconds. The deadline includes three steps:
1. the session lookup
2. the fetch
3. the read of the response body

When the deadline ends, the UI stops its wait and releases the controls. The client also sends a cancel signal. A session lookup, a fetch, or a read of the response body that ignores the signal can stay pending. If a tutor request fails, the tutor uses the existing scripted-probe fallback. If a hint request fails, the user can try again. When the user leaves the component, the component cancels its requests. When the user resets the tutor, the tutor cancels its current call.

The client sends its remaining time minus five seconds to the edge function. The server sets a maximum of 25 seconds on that time. This time includes the gate lookup. The server sends an AbortSignal through the Gemini fetch and the Claude fetch. An expired request does not start a provider call. A late tutor result cannot start a transcript insert. If an insert is already in progress, it gets the same signal.

These limits set a maximum wait. They do not come from a measured production p95. A cancel does not make sure that a provider stops its work or its billing. A cancel also cannot undo a database write that already started.

## Validation and release

The timeout PR has 16 regression tests. They use mock auth, mock AI responses, and mock database clients. The tests cover these cases:
- auth, fetch, and body reads that never settle
- the limits of the timeout
- a new try after a failure
- late results
- provider cancellation
- the real Socratic handler, which discards an expired result before the insert

From `web/`, run:

```sh
npm test -- components/paperpal/assessment/__tests__/request-timeouts.test.tsx lib/paperpal/edge_helpers/__tests__ lib/paperpal/providers/__tests__/cancellation.test.ts
```

A separate storage PR, based on this branch, holds these changes:
- the storage of pending messages
- the state across browser tabs
- the handling of turns that have no reply

This timeout PR keeps the v1 storage format. The local browser checks with two tabs passed. These results apply to the timeout changes and the storage changes together, not to this branch alone.

A merge deploys the web app. It does not deploy the Supabase edge functions. To deploy `analyze-hint` and `analyze-socratic`, you must get a separate production approval. Until then, the old functions can ignore the new header for the time limit.

These items are still open:
- production latency
- billing after a cancel

The `/preview/paperpal` two-tab test page is retired. For its browser results, see PR #230. The validation did not use live AI requests or production writes.
