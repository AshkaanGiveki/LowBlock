#!/usr/bin/env node
/**
 * Audit public crawler-facing HTML without running browser JavaScript.
 *
 * Usage:
 *   node scripts/audit-seo-ssr.mjs https://lowblock.ir
 *   LOWBLOCK_AUDIT_MATCH_URL=/matches/verified-public-slug node scripts/audit-seo-ssr.mjs
 *
 * Only fetches public pages; no application API credentials or mutations.
 */
const origin = (process.argv[2] || "https://lowblock.ir").replace(/\/$/, "");
const paths = ["/", "/en", "/fa", "/matches", "/teams/arsenal", "/football-predictions/tomorrow"];
if (process.env.LOWBLOCK_AUDIT_MATCH_URL) paths.push(process.env.LOWBLOCK_AUDIT_MATCH_URL);
let failures = 0;
const output = [];
for (const path of paths) {
  const url = new URL(path, origin);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)", accept: "text/html" },
      signal: AbortSignal.timeout(15000),
    });
    const html = await response.text();
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const canonical = html.match(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*\bhref=["']([^"']+)["'][^>]*>/i)?.[1] ?? "";
    const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() ?? "";
    const indexDenied = /<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html);
    const ok = response.ok && Boolean(title) && Boolean(h1) && !indexDenied;
    if (!ok) failures += 1;
    output.push({
      input: path, status: response.status, finalUrl: response.url, ok,
      title, h1: h1.slice(0, 150), canonical,
      structuredData: (html.match(/application\/ld\+json/g) || []).length,
      matchTextInHtml: /football|فوتبال|predict|پیش‌بینی/i.test(html),
      contentBytes: Buffer.byteLength(html),
    });
  } catch (error) {
    failures += 1;
    output.push({ input: path, ok: false, error: String(error) });
  }
}
process.stdout.write(JSON.stringify({ origin, failures, results: output }, null, 2) + "\n");
process.exitCode = failures ? 1 : 0;
