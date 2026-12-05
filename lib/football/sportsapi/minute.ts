export function validMatchMinute(value: unknown): number | null {
  const minute = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof minute === "number" && Number.isInteger(minute) && minute >= 0 && minute <= 150 ? minute : null;
}

export function readSportsApiMinute(payload: unknown): number | null {
  const raw = payload as { event?: unknown } | null | undefined;
  const event = (raw?.event ?? raw) as {
    time?: { minute?: unknown; elapsed?: unknown };
    "time.minute"?: unknown;
    "time.elapsed"?: unknown;
    minute?: unknown;
    elapsed?: unknown;
  } | null | undefined;
  for (const value of [event?.time?.minute, event?.time?.elapsed, event?.["time.minute"], event?.["time.elapsed"], event?.minute, event?.elapsed]) {
    const minute = validMatchMinute(value);
    if (minute !== null) return minute;
  }
  return null;
}

export function sportsApiPeriod(event: { status?: { code?: unknown; description?: unknown }; statusDescription?: unknown }): string | undefined {
  const code = String(event.status?.code ?? "");
  const label = String(event.status?.description ?? event.statusDescription ?? "").toUpperCase();
  if (code === "6" || /^(1ST|FIRST) HALF$/.test(label)) return "first-half";
  if (code === "7" || /^(2ND|SECOND) HALF$/.test(label)) return "second-half";
  if (code === "31" || /^HALF[ -]?TIME$/.test(label)) return "halftime";
  if (["32", "41", "42", "43", "50"].includes(code)) return code;
  if (/EXTRA TIME|SHOOTOUT|^PENALTIES$/.test(label)) return label;
}

type MatchMinuteRecord = {
  provider?: string;
  status?: string;
  elapsed?: number | null;
  providerMinute?: number | null;
  rawApiResponse?: unknown;
};

/** Older SportsAPI records may contain elapsed values estimated from kickoff. */
export function matchElapsed(match: MatchMinuteRecord, snapshot?: MatchMinuteRecord | null): number | null {
  if (match.provider !== "sportsapi" || (match.status !== "LIVE" && snapshot?.status !== "LIVE")) return validMatchMinute(match.elapsed);
  if (match.providerMinute !== undefined) return validMatchMinute(match.providerMinute);
  if (snapshot?.status === "LIVE" && snapshot.providerMinute !== undefined) return validMatchMinute(snapshot.providerMinute);
  return readSportsApiMinute(match.rawApiResponse);
}
