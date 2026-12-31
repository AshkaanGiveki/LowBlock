"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Globe2 } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { useLanguage } from "@/components/LanguageProvider";

export function ArenaHeader({
  avatar,
  username,
  profileHref,
  h2hEnabled,
}: {
  avatar: string | null;
  username: string | null;
  profileHref: string;
  h2hEnabled: boolean;
}) {
  const { language, setLanguage, t } = useLanguage();
  const pathname = usePathname();
  const homeActive = pathname === "/" || pathname === "/fa" || pathname === "/en";
  const matchesActive = ["/matches", "/leagues", "/results", "/predictions", "/teams", "/football-predictions", "/football-prediction-strategy", "/correct-score-predictions", "/bale-football-predictions", "/telegram-football-predictions"].some((route) => pathname.startsWith(route));
  const rankingActive = pathname.startsWith("/lowblock") || pathname.startsWith("/leaderboard");
  const clubsActive = pathname.startsWith("/club") || pathname.startsWith("/invite");
  return (
    <div className="arena-header" role="banner">
      <div className="arena-header-inner">
        <Link href="/" className="arena-wordmark" aria-label="LowBlock">
          <span>LB</span>
          <b>LOWBLOCK</b>
        </Link>
        <nav aria-label={t("ناوبری اصلی", "Primary navigation")}>
          <Link href="/" aria-current={homeActive ? "page" : undefined}>
            {t("خانه", "Home")}
          </Link>
          <Link href="/matches" aria-current={matchesActive ? "page" : undefined}>{t("مسابقات", "Matches")}</Link>
          <Link href="/lowblock" aria-current={rankingActive ? "page" : undefined}>{t("رده‌بندی جهانی", "Global ranking")}</Link>
          <Link href="/club" aria-current={clubsActive ? "page" : undefined}>{t("باشگاه‌ها", "Clubs")}</Link>
          {h2hEnabled && (
            <Link href="/superleague" aria-current={pathname.startsWith("/superleague") ? "page" : undefined}>{t("سوپرلیگ", "SuperLeague")}</Link>
          )}
        </nav>
        <div className="arena-account">
          <button
            onClick={() => setLanguage(language === "fa" ? "en" : "fa")}
            aria-label={t("Switch to English", "تغییر زبان به فارسی")}
          >
            <Globe2 size={18} />
            {t("فارسی", "English")}
            <ChevronDown size={12} />
          </button>
          <Link href={profileHref} aria-current={pathname === "/profile" || pathname === profileHref ? "page" : undefined}>
            <UserAvatar
              name={username ?? t("مهمان", "Guest")}
              avatarUrl={avatar}
              className="h-8 w-8 text-xs"
            />
            <span>{username ?? t("ورود به حساب", "Sign in")}</span>
            <ChevronDown size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
