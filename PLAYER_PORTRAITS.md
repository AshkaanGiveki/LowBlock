# Player portrait storage

Player portraits are keyed by the SportsAPI player ID and stored as validated small WebP files in the existing team-logo volume, under player-portraits/. Never enumerate an ID range or translate IDs between providers. The public route /api/player-image/:id only reads this local cache; no viewer request calls upstream.

The server-deploy media workflow selects unique IDs from eligible recent/upcoming stored match lineups. Hosted runner downloads permitted public source images at bounded rate; validates and decodes rasters, reduces to 128px and transfers a checksummed manifest. Self-hosted importer verifies IDs, hashes, file size and type before atomic writes. A missing image is retried after its backoff; successful photos survive normal releases. An unavailable photo displays an identifying jersey number, not another person's portrait.

Use an image source you are authorized to cache/display. Do not bypass authentication, access denial or rate limits. Photo sync does not call the SportsAPI REST endpoints. Source availability and image rights are distinct from football-data access. Production verification requires actual valid image bytes returned by LowBlock HTTPS, not only passing UI tests.

## Cache misses and browser recovery
The public route is strictly local-file-only: no SportsAPI calls, upstream image proxy, or external fetch on user requests. Missing files return non-cacheable 404 responses. Both lineup UIs retry a missing local portrait after 1, 5, and 15 minutes (bounded per mount), so images can appear after an authorized hosted SofaScore import without reloading the entire page. The scheduled downloader remains the only acquisition path. Upstream denials and rate limits must be respected.
