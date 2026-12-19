import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "dynaura/styles-no-font.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { PageTransition } from "@/components/PageTransition";
import { SwipeNavigation } from "@/components/SwipeNavigation";
import { DesktopNavigation } from "@/components/DesktopNavigation";
import { HelpShortcut } from "@/components/HelpShortcut";
import { BrandSwitcher } from "@/components/BrandSwitcher";
import { isH2HEnabled } from "@/lib/domain/h2h";
import { WebMcpTools } from "@/components/WebMcpTools";
import { SEARCH_DOCUMENTATION, SEARCH_ENDPOINT, SEARCH_INSTRUCTIONS } from "@/lib/agentSearch";
import { headers } from "next/headers";

export const metadata: Metadata = {
  metadataBase: new URL("https://lowblock.ir"),
  title: {
    default: "LowBlock | Predict Football Scores & Compete with Fans",
    template: "%s | LowBlock",
  },
  description:
    "LowBlock is a football score prediction game. Predict upcoming matches before kick-off, earn points and compete with football fans. لووبلاک؛ بازی پیش‌بینی نتایج فوتبال و رقابت با هواداران.",
  keywords: [
    "football predictions",
    "soccer predictions",
    "پیش‌بینی فوتبال",
    "LowBlock",
    "Premier League",
    "La Liga",
    "Bundesliga",
    "Serie A",
    "Ligue 1",
  ],
  applicationName: "LowBlock",
  authors: [{ name: "LowBlock" }],
  creator: "LowBlock",
  publisher: "LowBlock",
  robots: {
    index: process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW !== "true",
    follow: process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW !== "true",
    googleBot: {
      index: process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW !== "true",
      follow: process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW !== "true",
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: { icon: "/icon.png", shortcut: "/icon.png", apple: "/icon.png" },
  openGraph: {
    type: "website",
    siteName: "LowBlock",
    title: "LowBlock | Football Predictions",
    description:
      "Predict scores, track fixtures, and compete on the LowBlock leaderboard. پیش‌بینی فوتبال و رقابت در جدول امتیازات.",
    url: "https://lowblock.ir",
    images: [
      {
        url: "/lowblock.png",
        width: 512,
        height: 512,
        alt: "LowBlock football predictions",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "LowBlock | Football Predictions",
    description: "Predict football scores and compete with LowBlock.",
  },
};
export const viewport: Viewport = { themeColor: "#20b879" };
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const requestHeaders = await headers();
  const locale = requestHeaders.get("x-lowblock-locale") === "en" ? "en" : "fa";
  const h2hEnabled = isH2HEnabled();
  const organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "LowBlock",
    url: "https://lowblock.ir",
    logo: "https://lowblock.ir/lowblock.png",
    sameAs: ["https://t.me/lowblockapp"],
  };
  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "LowBlock",
    url: "https://lowblock.ir",
    potentialAction: {
      "@type": "SearchAction",
      target: "https://lowblock.ir/.well-known/search?q={search_term_string}",
      "query-input": "required name=search_term_string",
    },
  };
  const application = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "LowBlock",
    url: "https://lowblock.ir",
    applicationCategory: "SportsApplication",
    operatingSystem: "Web browser",
    description: "A football score prediction game with public fixtures, competitions, and leaderboards.",
  };
  return (
    <html lang={locale} dir={locale === "fa" ? "rtl" : "ltr"}>
      <head>
        {/* Default analytics consent is denied until the visitor chooses Allow analytics. */}
        <script
          dangerouslySetInnerHTML={{
            __html: "window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments)};window.gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',wait_for_update:500});",
          }}
        />
        {/* Tag Manager is installed once in the shared layout, not per route. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-TKXCWZSL');`,
          }}
        />
        <meta name="agent:instructions" content={SEARCH_INSTRUCTIONS} />
        <meta name="agent:endpoint" content={SEARCH_ENDPOINT} />
        <meta name="agent:method" content="GET" />
        <meta name="agent:documentation" content={SEARCH_DOCUMENTATION} />
      </head>
      <body>
        <noscript>
          <iframe
            src="https://www.googletagmanager.com/ns.html?id=GTM-TKXCWZSL"
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
            title="Google Tag Manager"
          />
        </noscript>
        <link rel="api-catalog" href="/.well-known/api-catalog" />
        <link rel="service-desc" href="/.well-known/openapi.json" />
        <link rel="service-doc" href="/help" />
        <link rel="describedby" href="/.well-known/ai-catalog.json" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organization) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(website) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(application) }}
        />
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="afterInteractive"
        />
        <Providers initialLanguage={locale}>
          <WebMcpTools />
          <DesktopNavigation h2hEnabled={h2hEnabled} />
          <Nav h2hEnabled={h2hEnabled} />
          <BrandSwitcher />
          <HelpShortcut />
          <SwipeNavigation />
          <PageTransition>{children}</PageTransition>
        </Providers>
      </body>
    </html>
  );
}
