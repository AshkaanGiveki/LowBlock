import { FEATURED_COMPETITION_CODES, LEAGUES } from "@/lib/football/leagues";

export const SEARCH_ENDPOINT = "https://lowblock.ir/.well-known/search?q={query}";
export const SEARCH_DOCUMENTATION = "https://developers.cloudflare.com/ai-search/how-to/search-for-agents/";
export const SEARCH_INSTRUCTIONS = "Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.";

export type SearchDocument = { title: string; url: string; description: string; keywords: string[] };

export const publicSearchDocuments: SearchDocument[] = [
  { title: "LowBlock football predictions", url: "/", description: "LowBlock is a football prediction app for browsing fixtures, predicting scores and competing on leaderboards.", keywords: ["football", "soccer", "prediction", "score", "پیش بینی", "فوتبال"] },
  { title: "Current football fixtures", url: "/matches", description: "Browse published football fixtures and submit predictions before kickoff.", keywords: ["matches", "fixtures", "games", "kickoff", "predict", "مسابقات", "بازی"] },
  { title: "Global LowBlock standings", url: "/lowblock", description: "View the public global LowBlock leaderboard and ranking information.", keywords: ["leaderboard", "standings", "ranking", "points", "جدول", "امتیاز", "رده بندی"] },
  { title: "Competitions", url: "/leagues", description: "Explore supported football competitions and their fixture pages.", keywords: ["league", "competition", "premier league", "la liga", "champions league", "لیگ", "مسابقات"] },
  { title: "Head-to-head SuperLeague", url: "/superleague", description: "Compete in LowBlock head-to-head matchups and review weekly results.", keywords: ["head to head", "h2h", "superleague", "duel", "رقابت", "سوپرلیگ"] },
  { title: "LowBlock help and rules", url: "/help", description: "Learn how predictions, scoring, fixtures, accounts, clubs and leaderboards work.", keywords: ["help", "rules", "scoring", "how", "راهنما", "قوانین", "امتیازدهی"] },
  { title: "How scoring works", url: "/how-scoring-works", description: "Explanation of LowBlock prediction scoring and points.", keywords: ["scoring", "points", "exact score", "result", "امتیاز", "نتیجه دقیق"] },
  ...FEATURED_COMPETITION_CODES.map((code) => { const league = LEAGUES.find((item) => item.code === code); return { title: league?.enName ?? code, url: `/leagues/${code}`, description: `${league?.enName ?? code} fixtures, competition information and prediction pages on LowBlock.`, keywords: [code, league?.enName ?? "", league?.faName ?? "", "fixtures", "football"] }; }),
];

export function normalizeSearchText(value: string) {
  return value.toLocaleLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/ـ/g, "").normalize("NFKC");
}

export function searchDocuments(query: string, documents: SearchDocument[]) {
  const normalizedQuery = normalizeSearchText(query);
  const terms = normalizedQuery.split(/[^\p{L}\p{N}]+/u).filter((term) => term.length > 1);
  return documents.map((document) => {
    const title = normalizeSearchText(document.title);
    const description = normalizeSearchText(document.description);
    const keywords = normalizeSearchText(document.keywords.join(" "));
    const haystack = `${title} ${description} ${keywords}`;
    const score = terms.reduce((total, term) => total + (title.includes(term) ? 5 : 0) + (keywords.includes(term) ? 3 : 0) + (description.includes(term) ? 1 : 0), 0) + (haystack.includes(normalizedQuery) ? 4 : 0);
    return { document, score };
  }).filter((result) => result.score > 0).sort((a, b) => b.score - a.score || a.document.title.localeCompare(b.document.title)).slice(0, 10).map(({ document, score }) => ({ ...document, score }));
}
