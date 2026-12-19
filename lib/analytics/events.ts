/**
 * Client-side analytics contract. No personal identifiers are sent to Google.
 * GTM's Custom Event triggers consume these dataLayer event names.
 */
export type AnalyticsEventName = "sign_up" | "prediction_submitted" | "first_prediction";
export type AnalyticsEventProperties = {
  match_id?: string;
  competition?: string;
  language?: string;
  prediction_mode?: "registered" | "guest";
};
const CONSENT_KEY = "lowblock_analytics_consent";

export function hasAnalyticsConsent() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage?.getItem(CONSENT_KEY) === "granted";
  } catch {
    return false;
  }
}

export function trackAnalyticsEvent(event: AnalyticsEventName, properties: AnalyticsEventProperties = {}) {
  if (typeof window === "undefined" || !hasAnalyticsConsent()) return;
  const dataLayerWindow = window as Window & {
    dataLayer?: Array<Record<string, string>>;
  };
  const safeProperties = Object.fromEntries(
    Object.entries(properties).filter(([, value]) => typeof value === "string" && value.length > 0),
  );
  (dataLayerWindow.dataLayer ??= []).push({ event, ...safeProperties });
}
