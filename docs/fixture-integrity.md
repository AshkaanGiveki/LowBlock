# Fixture lifecycle and result integrity

Fixture identity, kickoff and terminal results are imported through SportsAPI REST into `matches`. WebSocket observations are stored in `matchDetails` and enrich live display through our HTTP APIs. They never update canonical lifecycle fields or start scoring. Viewer routes only read stored data.

REST final results carry `resultSource`, `resultVerifiedAt`, `resultFingerprint` and their original payload. Prediction scoring requires that verification. A fingerprint outbox and revision-checked acknowledgement make settlement retryable after a crash or a result correction. Replayed snapshots use their fetch timestamp and cannot replace a newer result. Non-final snapshots cannot reopen a verified final.

The worker reconciles overdue fixtures independently of WebSocket health every five minutes. It requests the competition's recent REST results, falling back to the exact match endpoint when needed. Failed rows retry with cooldown; no historical age cutoff removes unresolved work. A later REST audit checks the initial final result again. All requests use the atomic shared daily quota cap (60, retaining 40 of the provider's free 100). Optional data yields quota to discovery and results.

The production host times out on schedule aggregation but can read match/tournament results. `SPORTSAPI_DISCOVERY_MODE=hosted` uses GitHub-hosted REST schedule fetching. A production planning job reserves quota before the hosted fetch; a durable artifact returns successful pages for import and refunds unused allowance transactionally. The schedule importer walks all advertised pages, checkpoints accepted pages, retains existing fixtures and records incomplete coverage. Provider errors and warm-up partial responses never count as complete. Hourly workflow retries resume gaps. This avoids the old two-page cap and the permanent failed-nightly-run lockout.

Operations:

- `tsx scripts/hosted-fixture-sync.ts plan DIR`: prepare and reserve a bounded hosted fetch.
- `node scripts/fetch-fixture-schedules.mjs DIR`: fetch that plan on a hosted runner with its provider secret.
- `tsx scripts/hosted-fixture-sync.ts import DIR`: import accepted pages and finalize quota accounting.
- `tsx scripts/hosted-fixture-sync.ts migrate`: verify legacy finals from their retained original REST bodies.
- `npm run worker`: perform result reconciliation, durable scoring and normal worker duties.

Inspect `sportsApiDailyFixtures` for `data.complete`, `nextPage` and `totalPages`; `syncRuns` for partial discovery; canonical rows for `restLastError` and `restNextCheckAt`; `liveFinishedScoringQueue` for pending settlement. A provider outage or exhausted daily allowance can delay verification, but must never delete a stored fixture or turn an unverified score into a settled result.
