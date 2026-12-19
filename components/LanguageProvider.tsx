"use client";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { readableFa } from "@/lib/text";
type Language = "fa" | "en";
const LanguageContext = createContext<{
  language: Language;
  setLanguage: (value: Language) => void;
  t: (fa: string, en: string) => string;
}>({ language: "fa", setLanguage: () => {}, t: (fa) => fa });
export function LanguageProvider({ children, initialLanguage = "fa" }: { children: React.ReactNode; initialLanguage?: Language }) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);
  useEffect(() => {
    const local = localStorage.getItem("lowblock_language");
    if (local === "en") setLanguageState("en");
    const load = () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4000);
      fetch("/api/notifications/preferences", { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.language === "fa" || data?.language === "en")
            setLanguageState(data.language);
        })
        .catch(() => undefined)
        .finally(() => window.clearTimeout(timeout));
    };
    const idle = (
      window as Window & {
        requestIdleCallback?: (
          callback: () => void,
          options?: { timeout: number },
        ) => number;
      }
    ).requestIdleCallback;
    if (idle) idle(load, { timeout: 2000 });
    else window.setTimeout(load, 300);
  }, []);
  const setLanguage = (value: Language) => {
    setLanguageState(value);
    void fetch("/api/notifications/preferences", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: value }),
    }).catch(() => undefined);
  };
  useEffect(() => {
    const direction = language === "fa" ? "rtl" : "ltr";
    document.documentElement.lang = language;
    document.documentElement.dir = direction;
    document.body.dir = direction;
    localStorage.setItem("lowblock_language", language);
  }, [language]);
  const value = useMemo(
    () => ({
      language,
      setLanguage,
      t: (fa: string, en: string) => (language === "fa" ? readableFa(fa) : en),
    }),
    [language],
  );
  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}
export function useLanguage() {
  return useContext(LanguageContext);
}
export function T({ fa, en }: { fa: string; en: string }) {
  return <>{useLanguage().t(fa, en)}</>;
}
