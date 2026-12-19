## 2026-12-19 follow-up hardening

- The application is self-hosted; Vercel status is informational. Production release gates are GitHub TypeScript validation, unit/regression tests, Next.js production build, SSR/SEO validation and server smoke checks.
- Previously failing Super League tests were out of sync with the existing `scoreH2HFixture` contract: two teams lacking coefficients are intentionally ineligible. Only test expectations were changed; no live scoring logic was touched.
- The homepage now requests a wider cached initial fixture window and publishes the earliest **upcoming scheduled** matches instead of filling the eight homepage slots from yesterday's fixtures. The DOM/layout remains unchanged.
- Unit coverage for the analytics dataLayer event helper is added. These tests do not verify GTM publishing or GA4 event ingestion.
- Continue to review data query cost, SEO sitemap eligibility and canonical link behavior during self-hosted staging smoke tests.

# SSR, crawlability and analytics verification (December 19, 2026)

## Source-code findings

| Route | Server-rendered initial content | Limitations |
|---|---|---|
| `/` | Async server component; `getMatches({limit:8})` populates initial fixture links. | Live dashboard widgets may load client-side, and the feed silently falls back to an empty array on server error. |
| `/matches` | Async server `MatchesData` uses `getMatchesPage` with Suspense streaming. | The response may initially contain a streamed loading shell; bots must be allowed to complete the response. Advanced interactive data is client-fetched. |
| `/matches/[matchId]` | Async server component fetches a match; `generateMetadata` generates match-specific canonical/title/description; initial team, kickoff, league and structured data are handed to a pre-rendered Client Component. | `MatchAnalysisContent` fetches analytics and intelligence via client-side `useEffect`; bots may not see this enhanced data. Language provider previously started in Persian regardless of server locale. |
| `/teams/[slug]` | Async server component loads MongoDB team and initial fixture list and emits SportsTeam schema. | If `getMatches` fails or lacks records, the public team page can be thin or list zero fixtures. |
| `/football-predictions/tomorrow` | Async server component loads upcoming fixtures and renders public links. | Uses a limited 14-day cached feed; production freshness must be verified. |
| `/fa`, `/en`, localized editorial pages | Server-generated localized HTML and metadata. | Persistent client language preferences can subsequently change app UI; SEO locale and browser UI must be tested. |

**Conclusion:** the public app is *not* a pure client-side SPA. Next.js server-rendered HTML is used, but SSR does not ensure all match intelligence is in the initial HTML. Also, server errors, CDN rules, or streaming may change what a real crawler sees. Do not claim full verified SSR until production bot-HTML snapshots are collected.

## Corrections on the draft branch

- [x] Pass server-resolved locale to `Providers` and `LanguageProvider` so initial SSR language matches `html lang` before hydration.
- [x] Remove the global homepage canonical from root layout and specify it on the homepage only. Other pages should own their own canonical.
- [x] Keep canonical match path links in team and tomorrow lists, and use canonical event/breadcrumb links.
- [x] Add scheduled-future-fixure sitemap query. **Review DB load and filtering before merge.**
- [x] Add GTM container initialization and emit `prediction_submitted` and `first_prediction` when confirmed by API responses.
- [ ] Implement and verify `sign_up` event; not yet instrumented.
- [ ] Validate all changes with CI, production-like HTML snapshots and live Tag Assistant after approval.

## Live verification: blocked from this environment

Requests to lowblock.ir via the available HTTP clients did not establish a connection. Do *not* extrapolate an indexability verdict from that failure; previous Google Search Console inspections show multiple pages were crawled and indexed.

### Production verification commands

For each target `/`, `/en`, `/fa`, `/matches`, `/football-predictions/tomorrow`, one scheduled `/matches/{canonical}`, and one `/teams/{slug}`:

1. Request as both generic and Googlebot user agents, following redirects.
2. Save the **entire** initial HTML response and capture HTTP status, redirect chain, cache status, canonical, robots, title, meta description, H1, team names and kickoff time, JSON-LD and internal match links.
3. Compare rendered source from a browser (JavaScript off vs on).
4. Validate JSON-LD with Google's Rich Results Test and inspect authoritative Google-selected canonicals using Search Console.
5. Ensure useful match identifiers, kickoff, and prediction description exist **without** client-side API calls.
6. Check that any indexing-exclusion decisions are intentional and avoid thin/empty match pages.
7. Check stream/redirect/Googlebot behavior through CDN and server access logs.

## Verified connected GA4 property (December 19, 2026)

- OpenSEO now has an authenticated GA4 connection, reading Google Analytics property `properties/570963103` (property label: **Personal Business**, account: Ashkan Giveki).
- Its web data stream is **LowBlock**, measurement ID **G-2E4XSBRL1K**, stream URL `https://www.lowblock.ir`. Verify whether `www` redirects to canonical `https://lowblock.ir`; the stream URL field itself does not imply hits are dropped for the apex domain.
- Enhanced measurement is enabled for the stream.
- GA4 currently lists key events `purchase`, `close_convert_lead`, and `qualify_lead`. **None** of `sign_up`, `first_prediction`, or `prediction_submitted` has been configured as a GA4 key event.
- Read access through OpenSEO does **not** include GA4 Admin mutations. OpenSEO cannot create the missing key events or publish GTM event tags with the tools currently available.
- Current GA4 key event report returned zero rows for the historical range; the new stream was created today, so validate with realtime after application deployment.
- Install a GA4 Google tag targeting `G-2E4XSBRL1K` in GTM container `GTM-TKXCWZSL`, using only one GA4 destination. Configure the `prediction_submitted` and `first_prediction` custom-event triggers, then publish and test. The code currently only pushes events to the data layer; it does not send to GA4 by itself.
- `sign_up` web event instrumentation remains incomplete.

## GA4/GTM event contract

Site-wide GTM container: `GTM-TKXCWZSL` (branch only; not deployed).

Emitted dataLayer events:
- `prediction_submitted`: successful response from prediction endpoint, including updates and guest submissions.
- `first_prediction`: first-ever saved registered-user prediction, detected using server-side database count after successful insert.
- `sign_up`: **not yet wired**; no sign-up conversion should be claimed.

Safe event parameters: `match_id`, `competition`, `language`, `prediction_mode`. Do not transmit usernames, email, phone numbers, passwords, tokens, or user IDs.

GTM requirements (requires GTM admin access):
1. Verify GA4 property and measurement ID **G-...**. Create/publish Google tag to send page views to the correct destination with appropriate consent rules.
2. Create custom-event triggers for `prediction_submitted` and `first_prediction`; map each to a GA4 Event tag with same event name, plus permitted data layer variables.
3. When `sign_up` is implemented, add its trigger and event tag.
4. In GA4 Admin > Events/Key events, mark **sign_up**, **first_prediction**, **prediction_submitted** as key events as appropriate. Note that `prediction_submitted` includes repeated activity and may be better as an engagement metric than a unique acquisition conversion.
5. Validate real events once with Tag Assistant Preview and GA4 DebugView; inspect potential duplicate page views on Next.js client navigation.
6. Link GA4 to OpenSEO. As of last check, its Google Analytics account list for LowBlock was empty, so there is no authorized GA4 admin integration via this connection.

## Change/release gates

- Keep pull request draft and don't deploy unverified code.
- Run `npm run lint`, `npm test`, and `npm run build`; capture results and fix regressions.
- Validate sitemap result counts and DB query explain plans to prevent unbounded scans.
- Ensure analytics consent and privacy requirements are met before enabling data collection in regions that require them.
