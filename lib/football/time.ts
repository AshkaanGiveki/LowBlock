export const APP_TIMEZONE = "UTC";
export const IRAN_TIMEZONE = "Asia/Tehran";

export function formatUtcTime(value: Date | string, locale = "fa-IR") {
  return new Intl.DateTimeFormat(locale, {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
export function formatUtcDate(value: Date | string, locale = "fa-IR") {
  return new Intl.DateTimeFormat(locale, {
    timeZone: APP_TIMEZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(value));
}
export function formatIranTime(value: Date | string, locale = "fa-IR") {
  return new Intl.DateTimeFormat(locale, {
    timeZone: IRAN_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
export function formatIranDate(value: Date | string, locale = "fa-IR") {
  return new Intl.DateTimeFormat(locale, {
    timeZone: IRAN_TIMEZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(value));
}
