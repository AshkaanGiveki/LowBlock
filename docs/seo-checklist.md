# LowBlock SEO checklist

This checklist tracks implementation, not ranking promises. Search visibility still depends on crawl timing, competition, useful content, and external authority.

## P0 technical foundation

- [x] Root canonical and `fa`/`en`/`x-default` alternate links are declared in `app/layout.tsx`.
- [x] The document `lang` and `dir` are selected from the localized URL by middleware instead of hardcoded for every page.
- [x] `/matches` has page-specific title, description, canonical, and Open Graph metadata.
- [x] The homepage server-renders links to current, eligible fixtures before interactive hydration.
- [x] The homepage publishes `WebSite` `SearchAction` and an `ItemList` for current fixtures.
- [x] Match pages publish crawlable team, competition, kickoff, status, and navigation text.
- [x] Match `SportsEvent` JSON-LD no longer invents a league as a physical venue.
- [x] Match and help pages publish `BreadcrumbList` and `FAQPage` JSON-LD respectively.
- [x] Static sitemap entries no longer claim a fake “last modified” timestamp; match entries use `updatedAt` when available and otherwise their kickoff timestamp.
- [x] Robots Content Signals, sitemap, agent search metadata, and the existing discovery documents are present in source.

## P1 indexable search surfaces

- [x] `/football-predictions` is a dedicated evergreen football-predictions landing page.
- [x] `/football-predictions/today` is a current-data landing page with server-rendered fixture links.
- [x] `/football-predictions/tomorrow` is a current-data landing page with server-rendered fixture links.
- [x] Major competition routes exist and are linked from the evergreen landing page.
- [x] `/teams/[slug]` pages expose stable canonical team URLs and current public fixtures when the team registry has data.
- [ ] Add public result/preview sections to match pages, including form and final scores when the data is authoritative.
- [x] Add stable human-readable match URL support in the form `/home-vs-away-YYYY-MM-DD-publicId`; legacy provider-ID URLs remain compatible and redirect after public IDs are backfilled.
- [x] Competition pages include server-rendered links to current fixtures and unique introductory copy.

## P2 crawl quality and structured data

- [x] Split the sitemap into static, competition, team, and match sitemaps and publish a sitemap index.
- [ ] Store and expose a reliable database `updatedAt` for every match record; sitemap consumes it when present and falls back safely otherwise.
- [ ] Run `npm run migrate:public-match-ids` once against the production database, then verify canonical redirects and new fixture links.
- [x] Add truthful `WebApplication` structured data with the public product name, browser platform, category, and description.
- [ ] Validate JSON-LD with Google’s Rich Results Test and Schema Markup Validator.
- [ ] Review all noindex/private/account routes and keep authenticated UI out of the index.
- [ ] Submit the sitemap and inspect representative URLs in Google Search Console and Bing Webmaster Tools.

## P3 content and authority

- [ ] Publish genuinely useful Persian and English guides on scoring, correct-score predictions, and competition context.
- [ ] Publish match previews/results only when they contain original, current information and clear editorial ownership.
- [ ] Build relevant links from official LowBlock social posts and football communities to canonical public pages.
- [ ] Measure impressions, indexed pages, query groups, crawl errors, and click-through rate weekly.
