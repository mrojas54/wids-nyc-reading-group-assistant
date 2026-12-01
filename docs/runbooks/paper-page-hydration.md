# Paper page hydration

## Symptom and cause

When the browser had saved quiz progress, a full load of `/papers/40` could log React error #418. The server rendered questions with no answers. In its first render, the browser added the saved feedback and disabled the answers. The HTML was not the same, so React replaced that part of the page.

The shared `useLocalState` hook read localStorage in its state initializer. Its `typeof window` guard let the server render run safely. But the guard did not make the server and the browser make the same first markup. These items had the same problem:
- saved difficulty lenses
- tutor conversations
- `useHintFlags` markers

Now `useHydrated` uses the React server snapshot during the server render and during the first hydration render. The hooks show their default values during that phase. After that phase, they show the saved values. The hooks do not save until hydration is complete. The Socratic opener uses a functional update. Because of this, an empty hydration placeholder cannot write over a saved conversation.

See [React's server-rendering guidance for useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore#adding-support-for-server-rendering).

## Regression check

From `web/`:

```sh
npm test -- components/paperpal/__tests__/hydration.test.tsx
```

The tests render the real assessment and terminology components on the server without `window`. Then they hydrate that HTML with saved browser state. The tests make sure that:

- React reports no recoverable hydration errors and keeps the server DOM.
- The page shows the saved answers, preferences, hint markers, and tutor messages again.
- Hydration does not write default answers or a new opener over the saved progress.
- The quiz still works when storage is empty, malformed, or not available.

## Verification on November 6, 2026

This bug was present before [PR #227](https://github.com/mrojas54/wids-nyc-reading-group-assistant/pull/227). We ran the same eight tests on the base commit of that PR, `39ed0da851660b2ab831fd01f3d72bfa62857a43`, with the same locked dependencies. The results were:
- All five saved-state cases failed with hydration mismatches.
- The three storage fallback cases passed.

With this fix, all eight tests pass.

These final local checks passed:
- 521 web tests (one optional parity test skipped)
- 576 Python tests
- ESLint and TypeScript
- Ruff and ty
- the production build
- the dependency audit gate

The build used placeholder Supabase settings. It did not connect to the live database.

A temporary local Next.js page rendered the real dashboard, lens dropdown, and assessment with synthetic paper-40 data. On the localhost origin, we saved three items:
- a submitted answer
- the Expert lens
- one hint marker

After a full reload, the page showed all three again. The browser recorded no errors or warnings for that check. We removed the temporary route before the final build. It is not part of the PR.

This check verifies the hydration fix locally only. After the fix is merged and deployed, do a separate read-only check in production. This work did not change production data or the production deployment.
