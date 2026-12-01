# Match Intelligence v2 — integration and release status

This branch is based on LowBlock main at 23233d087960782eeb08d065bc621ae8899730b2. The original develop plan and release-readiness files are retained as historical requirements, not proof of present-day deployment. Production main and develop were not modified.

## Integration work
- [x] Seven bilingual match intelligence sections, match page and analytics drawer; preserve prediction UI.
- [x] Default-off rollout enforced by the match page, drawer response and direct intelligence endpoint. Legacy live polling remains available with the feature disabled.
- [x] Cache-only REST reads and conditional responses, explicit provider identity, canonical final-score priority, visible-tab polling and truthful unavailable-clock behavior.
- [x] Optional Redis cache and Mongo persistence, bounded local history, provider history prioritized before optional detail enrichment; standings gated and verified by strict parser.
- [x] Dedicated socket owner lease with local expiry watchdog, bounded subscriptions, protected fixtures, no odds subscription, worker metrics.
- [x] Shared atomic REST budget; provider history limited to 18 attempts within max 60; hosted reservation script and companion server-deploy branch.
- [x] Durable finished-fixture queue, target only affected matches, reuse main's incremental scoring, leaderboard queue, publications and awards; retry corrections and lease contention.
- [x] Preserve current main's fixture eligibility, pagination, Super League publication and leaderboard fixes. Do not copy unrelated old develop changes to these systems.
- [x] Add unit regressions and isolated synthetic Mongo build/smoke/load CI. No production data or provider keys are needed for this CI.

## Outstanding verification and release gates
- [ ] Latest integration commit: all TypeScript, unit/regression, build, synthetic API/HTML and 50/100 concurrent load CI steps must pass.
- [ ] Verify on the isolated server preview using the exact tested commit, not the old develop image. Check actual browser interaction and responsive UI, HTTPS, 304, memory and DB/Redis load, p95 and 500-viewer test in a safe staging window.
- [ ] Verify real SportsAPI account payload/coverage by competition: status/clock, events, lineups, stats, pregame form, team history, H2H and verified standings. Narrative commentary is not implemented because no verified narrative feed exists; show structured events instead.
- [ ] Verify provider quota globally, including independent/manual consumers and the matching hosted-workflow key. Provider daily cap applies only to consumers using the shared boundary.
- [ ] Verify production Mongo indexes, single worker ownership, lease failover, final result and correction scoring parity, and global/club standings against the current main dataset; confirm any crash between fixture write and queue insert is recovered by the normal bounded reconciliation cycle.
- [ ] Configure production switches off; deploy compatible app/worker first; only then integrate companion server-deploy quota preflight. Do not enable provider history or standings before verification.
- [ ] Review rollback and approve the release; small signed-in cohort first, monitor before increasing. Keep the ability to disable the new UI and optional history work.

## Configuration defaults
`MATCH_INTELLIGENCE_ROLLOUT_PERCENT=0`, `MATCH_INTELLIGENCE_WORKER_ENABLED=false`, `SPORTSAPI_HISTORY_SYNC_ENABLED=false`, `SPORTSAPI_STANDINGS_SYNC_ENABLED=false`. Preview is isolated. Redis remains optional. Existing SportsAPI provider quota must not be increased above 60 attempted requests per provider day.

## Deliberate scope limits
The original develop branch also contains unrelated changes to Super League slate logic, competition mapping, crests and match-list state. Current main already evolved independently in those areas; preserve its current behavior. No historical feed can be made complete by source-code changes alone on a restricted provider plan; disclose partial coverage. The app does not fabricate unsupported fields or use betting odds.

This is a candidate integration, not an authorized production release. Do not merge until the verification gates are evidenced.
