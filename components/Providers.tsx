"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "react-redux";
import { useState } from "react";
import { makeStore } from "@/store/store";
import { LanguageProvider } from "@/components/LanguageProvider";
import { ToastProvider } from "@/components/ToastProvider";
import { AwardReveal } from "@/components/AwardReveal";
import { PlatformBootstrap } from "@/components/PlatformBootstrap";
import { AnalyticsConsent } from "@/components/AnalyticsConsent";

export function Providers({ children, initialLanguage = "fa" }: { children: React.ReactNode; initialLanguage?: "fa" | "en" }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false },
        },
      }),
  );
  const [store] = useState(makeStore);
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider initialLanguage={initialLanguage}>
          <ToastProvider>
            <PlatformBootstrap />
            {children}
            <AnalyticsConsent />
            <AwardReveal />
          </ToastProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </Provider>
  );
}
