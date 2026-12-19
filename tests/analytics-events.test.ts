import { afterEach, describe, expect, it } from "vitest";
import { trackAnalyticsEvent } from "@/lib/analytics/events";

describe("GA4 data layer event contract", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "window");
  });

  it("does nothing when rendering on the server", () => {
    expect(() => trackAnalyticsEvent("prediction_submitted", { match_id: "match-1" })).not.toThrow();
  });

  it("emits only the permitted, non-personal properties", () => {
    const client = { dataLayer: [] as Record<string, string>[], localStorage: { getItem: () => "granted" } };
    Object.defineProperty(globalThis, "window", { value: client, configurable: true });
    trackAnalyticsEvent("first_prediction", {
      match_id: "match-1",
      competition: "GB1",
      language: "en",
      prediction_mode: "registered",
    });
    expect(client.dataLayer).toEqual([{
      event: "first_prediction",
      match_id: "match-1",
      competition: "GB1",
      language: "en",
      prediction_mode: "registered",
    }]);
  });

  it("drops malformed properties instead of passing them to the data layer", () => {
    const client = { dataLayer: [] as Record<string, string>[], localStorage: { getItem: () => "granted" } };
    Object.defineProperty(globalThis, "window", { value: client, configurable: true });
    trackAnalyticsEvent("prediction_submitted", {
      match_id: "",
      competition: null as unknown as string,
      language: "fa",
    });
    expect(client.dataLayer).toEqual([{ event: "prediction_submitted", language: "fa" }]);
  });
});
