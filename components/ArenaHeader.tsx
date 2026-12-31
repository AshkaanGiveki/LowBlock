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
  return (
    <div className="arena-header" role="banner">
      <div className="arena-header-inner">
        <Link href="/" className="arena-wordmark" aria-label="LowBlock">
          <span>LB</span>
          <b>LOWBLOCK</b>
        </Link>
        <nav aria-label={t("ناوبری اصلی", "Primary navigation")}>
          <Link href="/" aria-current={pathname === "/" ? "page" : undefined}>
            {t("خانه", "Home")}
          </Link>
          <Link href="/matches" aria-current={pathname.startsWith("/matches") ? "page" : undefined}>{t("مسابقات", "Matches")}</Link>
          <Link href="/lowblock">{t("رده‌بندی جهانی", "Global ranking")}</Link>
          <Link href="/club">{t("باشگاه‌ها", "Clubs")}</Link>
          {h2hEnabled && (
            <Link href="/superleague">{t("سوپرلیگ", "SuperLeague")}</Link>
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
          <Link href={profileHref}>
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
