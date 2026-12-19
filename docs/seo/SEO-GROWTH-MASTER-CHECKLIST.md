# LowBlock SEO, Analytics & Organic Acquisition Master Checklist

Updated: 2026-12-19. Scope: lowblock.ir. Owner review required before merge/deployment.

## Objectives and measurement rules

- Brand: compete for top position for **LowBlock** and **Low Block**; separately track navigational queries (e.g., "LowBlock football predictions") and generic tactical searches. Rankings are not guaranteed.
- Fixture demand: win relevant **Team A vs Team B prediction** searches while prediction is still open. Localize only languages actually supported by meaningful public content.
- Discovery: measure the percentage of eligible high-priority fixtures **indexed before kickoff**, not just indexed eventually.
- Engagement: grow non-branded organic clicks, signups, first submitted predictions, and repeat active players.
- Quality: do not submit excluded, unsupported, empty, duplicate, postponed, or incorrect fixtures merely to increase sitemap counts.
- Compare equivalent country/device/query-position cohorts when evaluating CTR; impressions alone are not success.
- Do not add invented odds, venue details, reviews, scores, lineups, analytics events, or unsupported rich-result claims.

Legend: [x] implemented in the **draft branch** but not shipped; [ ] outstanding. Mark an item done only after its acceptance criteria are validated.

## P0 | Measurement and deployment safety

- [x] Add GTM container **GTM-TKXCWZSL** in shared Next.js root layout using the standard GTM head bootstrap and noscript fallback. **Draft branch only**.
- [ ] Confirm GTM container belongs to the intended account and is published, and configure the Google tag/GA4 destination for the correct **G-...** measurement ID. Don't add a second gtag installation in parallel.
- [ ] Test Tag Assistant and GA4 Realtime/DebugView for exactly one page_view per full load and correct client-side navigation tracking; check both desktop and mobile.
- [ ] Define and implement GA4 events: sign_up, login, prediction_started, prediction_submitted (success only), first_prediction, match_page_view, registration_funnel_step; mark key events as GA4 conversions.
- [ ] Include only non-sensitive aggregate attributes (locale, match public ID, competition, fixture lead time). **Never send email, phone, user names or other PII to GA4**.
- [ ] Verify appropriate analytics consent/privacy disclosures, especially for global audiences, and avoid firing tags before any legally required consent.
- [ ] Link GA4 to OpenSEO if supported, confirm Search Console connection, align timezone and attribution definitions.
- [ ] Set up baseline dashboard for organic impressions, clicks, CTR by rank band, indexed fixture lead time, sign-up conversion, predictions from organic search, and repeat active players.
- [ ] Run lint, test, build, inspect actual rendered head/scripts, review affected routes and performance, then seek approval before merge/deploy.
- [ ] Verify the deployed commit and check live production behavior after approval and deployment.

## P0 | Match discovery before kickoff

- [x] Separate the upcoming scheduled fixture query in the match sitemap so the existing 500-row mixed-feed cap does not crowd future games out. **Draft PR only**.
- [x] Link team fixture cards and tomorrow's fixture list directly to canonical public match paths. **Draft PR only**.
- [x] Use the canonical match URL in match JSON-LD and Open Graph references. **Draft PR only**.
- [ ] Inspect production sitemap index + sub-sitemaps for HTTP 200, XML correctness, gzip behavior, stale cache/CDN responses, canonical URL validity, accurate lastmod, and updates during schedule changes.
- [ ] Audit upcoming fixtures over the next 14 days: database match IDs, eligibility, existence in sitemap, live canonical response, indexing status, last crawl and hours until kickoff.
- [ ] Confirm fixture records are imported early enough; monitor API source timing and scheduled sync coverage with minimal paid API usage.
- [ ] Prioritize high-demand fixtures with discoverable pre-kickoff links from homepage, competition hubs, team pages and dedicated next-7-days pages.
- [ ] Handle postponed, canceled, duplicate, missing-team and unsupported fixtures deliberately (appropriate redirect/index policy).
- [ ] Verify 301/308 redirects, canonical consistency, slug stability, internal links and sitemap URLs across legacy numeric and descriptive match paths.
- [ ] Remove noindex/canonical mistakes only where warranted; do not force indexation of low-value pages.
- [ ] Build an indexing lifecycle report: created_at, first in sitemap, first Google observation, last crawl, indexed-before-kickoff, and time-to-index for priority fixtures.
- [ ] Check production crawl/server logs, HTTP errors, bots blocked by CDN, 5xx/429, response times and robots rules.
- [ ] Submit clean sitemaps to Search Console; note Google does not promise crawl or indexing deadlines and IndexNow does not submit URLs to Google.

## P0 | Brand search and sitewide technical SEO

- [x] Clarify homepage default title and description to identify LowBlock as a football score prediction game. **Draft PR only**.
- [ ] Test the live Google results for LowBlock, Low Block, LowBlock football predictions, and spelling variants by country/language/device. Track named competitors and generic tactical results separately.
- [ ] Audit root layout canonical defaults and every page type to ensure explicit self-canonicals for indexable URLs and correct alternate language URLs; no accidental sitewide homepage canonical.
- [ ] Correct localized root/home title, description and H1 while keeping app mobile UI unchanged.
- [ ] Audit robots.txt, noindex, redirect chains, trailing slashes, www/apex/https normalization, sitemap references, and soft-404s.
- [ ] Audit Google-selected vs user-declared canonicals and Search Console exclusion categories, especially Discovered – currently not indexed, Crawled – currently not indexed, Duplicate, Redirect and Not found.
- [ ] Improve brand identity across Organization/WebSite/WebApplication structured data with truthful logo and verified official profiles (sameAs).
- [ ] Build legitimate branded mentions and partnerships through football communities and relevant directories. No paid/manipulative link schemes.
- [ ] Improve CWV/mobile rendering performance (LCP, INP, CLS), pre-rendered metadata, server fetch reliability and Googlebot access.

## P1 | Match relevance, CTR and page content

- [x] Differentiate upcoming match metadata from completed match review metadata, including the kickoff date in upcoming descriptions. **Draft PR only**.
- [ ] Diagnose the specific **AC Milan vs Como** fixture's actual public URL, sitemap timeline, index decision, canonical and rank for branded + unbranded query combinations.
- [ ] Give each scheduled match a unique SSR H1, league, teams, date/time with time zone, clear prediction action, and accurate match status, available publicly without login for discovery.
- [ ] Add useful and factual match context (recent form, verified standings, head-to-head, competition, prior results) rather than repetitive template text.
- [ ] Expose non-sensitive real aggregate community predictions only when data exists and meets privacy thresholds; explain this is a prediction game, not an outcome guarantee.
- [ ] Present accurate completed-match result and prediction review after kickoff without changing a canonical URL.
- [ ] Improve page titles/descriptions based on real queries, test mobile truncation, and do not promise Google will display the written snippet verbatim.
- [ ] Segment CTR by query intent, rank 1–3/4–10/11–20/20+, page type, device, country, and language. Exclude misleading comparisons where ranking mix changes.
- [ ] Prioritize 20–50 flagship fixtures and iterate with Search Console query → page results; expand only after outcomes improve.
- [ ] Create content on high-intent match/competition hub pages and contextual links to upcoming fixtures.

## P1 | Team and league pages

- [ ] Audit representative team URLs for index status, real content, Google-selected canonical, crawl frequency and search queries.
- [ ] Resolve ambiguous duplicate team identities and aliases using stable team IDs (e.g., AC Milan vs Milan variants), consistent slugs and redirects.
- [ ] Make team profiles useful: verified badges/crests, league, upcoming fixtures, recent results, form, competition, links to relevant predictions.
- [ ] Improve team-page titles and meta snippets for actual user intent, not just broad team-name searches.
- [ ] Improve team ↔ match ↔ competition navigation, URL structures and internal link depth.
- [ ] Audit competition profiles and standings pages for relevance, thin content and canonical correctness.

## P1 | Multilingual rollout

- [ ] Establish locale strategy for English, Persian, Arabic, Turkish and Indonesian; inventory existing supported localized interfaces first.
- [ ] Implement meaningful SSR translated titles, descriptions, headings, team aliases, competition and match status for supported languages.
- [ ] Assign stable localized URLs and correct hreflang clusters with self-canonicals and x-default as appropriate; avoid sending all locales to one canonical.
- [ ] Localize date/time formats, RTL/LTR handling, language switcher links and fallback when data is missing.
- [ ] Translate unique, useful page text rather than mass-producing near-identical machine-translated empty pages.
- [ ] Create quality checks for sample searches such as 'Inter Juventus prediction' and equivalent Persian, Arabic, Turkish and Indonesian phrases.
- [ ] Track language-country rankings and organic player conversions independently.

## P1 | Structured data and Google rich-result eligibility

- [ ] Validate current MatchPage SportsEvent, BreadcrumbList, Organization, WebSite and WebApplication JSON-LD against Google's Rich Results Test and Schema.org; inspect on rendered HTML, not just source templates.
- [ ] Fix breadcrumb item paths to use canonical match slugs. Verify visible breadcrumb hierarchy corresponds to markup.
- [ ] Add verified venue, stadium city/country, accurate address/location only when known; never invent data to silence Google warnings.
- [ ] Add trustworthy SportsTeam, SportsOrganization and competition relationships when supported by real records.
- [ ] Supply truthful event status, date/time, reschedules and verified images; don't add fictitious ticket offers or attendance claims. Understand Google Event rich display eligibility is limited and not guaranteed.
- [ ] Add Article/NewsArticle only to real original written pre-match analysis with byline, publication/modified dates and image, rather than plain prediction input pages.
- [ ] Audit site identity with suitable Organization and WebApplication data; do not assume schema automatically produces rich results.
- [ ] Store reliable metadata for canonical_public_id, published_at, updated_at, kickoff timezone, venue source, team aliases and content update history.
- [ ] Monitor Rich Results enhancement reports and regressions after deploying.
- [ ] Do not fabricate FAQ, review stars, ratings, scores or other rich-result bait.

## P2 | Operating cadence

- [ ] Daily: sitemap freshness and upcoming flagship-fixture indexability/404/canonical monitoring, failed scheduled imports, and organic conversion checks.
- [ ] Weekly: review impressions/clicks by page type and query, CTR by position, ranking movement, Google coverage changes, and first-prediction acquisition.
- [ ] Every 2–4 weeks: compare equal-size pre/post periods after sufficient finalized Search Console data; account for holidays, match popularity, publication timing and seasonality.
- [ ] Prioritize fixes by expected added **active players**, effort and risk. Do not optimize for raw sitemap URL count or impressions alone.

## Validation notes and evidence, December 2026

- Google Search Console domain property `sc-domain:lowblock.ir` is connected to OpenSEO, but GA4 was not connected to OpenSEO on last inspection.
- December 13 onward showed new impressions across many team pages, mostly low-ranking. Higher impressions had not yet produced proportional clicks.
- Sample home/team pages were indexed, while one legacy numeric match URL was classified as a redirect to a descriptive match URL.
- Some inspected match SportsEvent JSON-LD lacked an accepted `location` field, and one page had rich-result errors.
- OpenSEO US English SERP searches did not find lowblock.ir among the top 20 organic results for the tested LowBlock brand phrases and AC Milan vs Como prediction phrase. These do not represent every country/device.
- Google alone decides whether and when to crawl, index, rank, and display a rich result.

## References

- OpenSEO project: https://app.openseo.so/p/391951ba-08fa-461e-af5d-569863c43eb0
- Draft PR: https://github.com/AshkaanGiveki/LowBlock/pull/149
- Google GTM data layer installation: https://developers.google.com/tag-platform/tag-manager/datalayer
- Google Analytics via GTM: https://support.google.com/tagmanager/answer/9442095
- Google Search Central rich results: https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data
