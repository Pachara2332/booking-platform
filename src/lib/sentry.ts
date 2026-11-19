import type { ErrorEvent } from "@sentry/nextjs";

const PHONE = /(?:\+?66|\b0)[689]\d{8}\b/g;

function redact(text: string) {
  return text.replace(PHONE, "[phone]");
}

export function scrubEvent(event: ErrorEvent) {
  delete event.user;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
  }
  if (event.message) event.message = redact(event.message);
  for (const value of event.exception?.values ?? []) {
    if (value.value) value.value = redact(value.value);
  }
  return event;
}

export function sentryOptions(dsn: string) {
  return { dsn, sendDefaultPii: false, maxBreadcrumbs: 0, beforeSend: scrubEvent };
}
