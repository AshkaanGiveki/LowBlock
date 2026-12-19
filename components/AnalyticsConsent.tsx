"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";

const CONSENT_KEY = "lowblock_analytics_consent";

type ConsentChoice = "granted" | "denied";

function updateGoogleConsent(choice: ConsentChoice) {
  const win = window as Window & {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: Array<unknown>;
  };
  const granted = choice === "granted";
  win.gtag?.("consent", "update", {
    analytics_storage: granted ? "granted" : "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  win.dataLayer?.push({
    event: "lowblock_consent_update",
    analytics_consent: choice,
  });
  if (granted && process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW !== "true" && !document.getElementById("lowblock-gtm")) {
    (win.dataLayer ??= []).push({ "gtm.start": Date.now(), event: "gtm.js" });
    const script = document.createElement("script");
    script.id = "lowblock-gtm";
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtm.js?id=GTM-TKXCWZSL";
    document.head.appendChild(script);
  }
}

export function AnalyticsConsent() {
  const { language } = useLanguage();
  const [choice, setChoice] = useState<ConsentChoice | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(CONSENT_KEY);
      if (stored === "granted" || stored === "denied") {
        setChoice(stored);
        updateGoogleConsent(stored);
      }
    } catch {
      // Storage is optional; default remains denied.
    } finally {
      setReady(true);
    }
  }, []);

  if (!ready || choice) return null;

  const select = (next: ConsentChoice) => {
    try { window.localStorage.setItem(CONSENT_KEY, next); } catch { setChoice("denied"); return; }
    updateGoogleConsent(next);
    setChoice(next);
  };

  const fa = language === "fa";
  return (
    <aside
      dir={fa ? "rtl" : "ltr"}
      role="dialog"
      aria-label={fa ? "تنظیمات حریم خصوصی" : "Privacy settings"}
      className="fixed inset-x-3 bottom-3 z-[120] mx-auto max-w-xl rounded-2xl border border-white/15 bg-[#102319]/[.98] p-4 text-white shadow-[0_18px_70px_rgba(0,0,0,.55)] backdrop-blur-xl"
    >
      <p className="text-sm font-black">
        {fa ? "حریم خصوصی و تحلیل استفاده" : "Privacy and usage analytics"}
      </p>
      <p className="mt-2 text-xs leading-6 text-white/65">
        {fa
          ? "برای بهبود لووبلاک، می‌توانیم آمار ناشناس استفاده از سایت را ثبت کنیم. اطلاعات شخصی شما ارسال نمی‌شود."
          : "We use anonymous usage analytics to improve LowBlock. No personal identifiers are sent."}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => select("granted")}
          className="rounded-xl bg-brand px-4 py-2.5 text-xs font-black text-ink"
        >
          {fa ? "پذیرش تحلیل" : "Allow analytics"}
        </button>
        <button
          type="button"
          onClick={() => select("denied")}
          className="rounded-xl border border-white/15 bg-white/[.05] px-4 py-2.5 text-xs font-black text-white/80"
        >
          {fa ? "رد کردن" : "Decline"}
        </button>
      </div>
    </aside>
  );
}
