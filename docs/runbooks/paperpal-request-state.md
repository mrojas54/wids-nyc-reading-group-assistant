# Paper Pal saved assessment state

This storage change uses the separate [request-deadline change](paperpal-request-timeouts.md) as its base. The change does these things:
- It saves the learner message before it clears the composer.
- It keeps the independent updates from other tabs.
- It attaches each reply to its original learner turn.

A late reply keeps the existing summaries. A late reply cannot bring back a conversation that the learner reset. A turn with no reply stays visible with an explanation. That turn does not increase the count of completed turns, and it does not go into the AI history for later turns.

## Storage and rollback

Quiz actions and tutor actions use unique `paperpal:v3:` localStorage keys. Actions, migration baselines, and checkpoints have validated schemas. The code skips records that are not valid or that are obsolete. Relevant storage and change events make the cached snapshots not valid. Because of this, typing does not scan the log again. Before dispatch applies an action, it reads the saved state again.

When the action data gets to 64 records or 64 KiB, a compactor takes a Web Lock. Then it publishes a checkpoint and removes only the records that the checkpoint includes. Readers use the list of covered records, so they do not apply those actions two times during cleanup. If the checkpoint changes while a reader counts records, the reader tries again. A concurrent write stays after cleanup, also when its logical clock is earlier than the checkpoint.

If a browser has no Web Locks, the code keeps the journal and does not compact it. This prevents an unsafe compaction. Conversation text can still grow until a reset, and storage quotas still apply. A failed write stays in memory, and the code tries it again at the next interaction. If the user reloads the page before storage recovers, those unsaved changes can be lost.

The first action imports the v1 progress. The code also copies v1 snapshots for rollback. No other current reader of progress needs those snapshots. Before you use cross-tab behavior, refresh the older tabs.

If an old version writes v1 data after a rollback, a new release needs a new storage version and a new import. If the release uses the existing v3 journal again, it hides those writes. The code does not replay the unreleased v2 format. It imports the latest v1 copy of that format.

## Verification

This PR adds 17 storage regression tests to the 16 tests of the timeout PR. The tests cover:
- exchanges and quiz answers across tabs
- a reload with a pending message
- late replies
- races with a reset and with synthesis
- cached reads
- records that are not valid
- compaction at the same time as a write
- native storage events
- recovery after failed writes

From `web/`, run:

```sh
npm test -- components/paperpal/assessment/__tests__/pending-races.test.tsx components/paperpal/assessment/__tests__/storage-review.test.tsx
```

On November 8, 2026, we ran a local production build in two Chrome tabs with synthetic paper 900007. The two browser sequences that failed before both passed:

- Tab A submitted question 1. Tab B submitted question 2. After full reloads, both tabs kept the correct answers, the disabled submitted options, and a score of 2/2.
- We held the tutor reply of tab A. During this time, tab B completed its exchange and its synthesis. Then we released the reply of tab A. After full reloads, both tabs kept the two exchanges and the summary. Both tabs kept the synthesized state and the disabled Send controls.

No tab logged React #418, a different console error, or a warning. We kept the browser receipts and screenshots locally. The browser run used the combined implementation at `f3baacb`. The split branches have the same application source and edge-function source. The run did not use live AI requests or production data writes.

For the browser results of the deployment, see PR #230. Local fixtures do not show the behavior of the preview or of production.

These items are still open:
- samples of production latency
- provider billing after a cancel
- an approved deployment of the two edge functions

We did not run the optional model-parity test again.
