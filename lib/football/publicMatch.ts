import { cleanTeamSlug } from "./teams";

export type PublicMatchIdentity = {
  publicMatchId?: number | string | null;
  providerMatchId: string;
  homeTeam: { name: string };
  awayTeam: { name: string };
  kickoffAt: Date | string;
};

export function matchPublicSlug(match: PublicMatchIdentity) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date(match.kickoffAt));
  const teams = `${cleanTeamSlug(match.homeTeam.name)}-vs-${cleanTeamSlug(match.awayTeam.name)}`;
  return `${teams}-${date}-${String(match.publicMatchId ?? match.providerMatchId)}`;
}

export function matchPublicPath(match: PublicMatchIdentity) {
  return `/matches/${matchPublicSlug(match)}`;
}

export function publicMatchIdFromPath(value: string) {
  const match = value.match(/-(\d+)$/);
  return match?.[1] ?? null;
}
