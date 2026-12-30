import posthog, { type CaptureResult } from 'posthog-js';

// Share/alert links carry the chosen place as ?lat=&lon=&name=. Those values
// must never reach analytics, so every event is scrubbed before it is sent:
// the parameters are removed from URL properties and redacted anywhere else
// they appear (exception messages, element attributes, referrers).
const SENSITIVE_PARAMS = ['lat', 'lon', 'name', 'latitude', 'longitude'];

function scrubText(value: string): string {
  return value.replace(
    /([?&](?:lat|lon|name|latitude|longitude)=)[^&#\s"'<>]*/gi,
    '$1[redacted]',
  );
}

function scrubUrl(value: string): string {
  try {
    const url = new URL(value);
    let changed = false;
    for (const param of SENSITIVE_PARAMS) {
      if (url.searchParams.has(param)) {
        url.searchParams.delete(param);
        changed = true;
      }
    }
    return changed ? url.toString() : value;
  } catch {
    return scrubText(value);
  }
}

function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map(scrubValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, scrubValue(v)]),
    );
  }
  return value;
}

function scrubProperties(
  properties: Record<string, unknown>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (SENSITIVE_PARAMS.includes(key)) continue;
    clean[key] =
      typeof value === 'string' &&
      (key === '$current_url' || key.endsWith('referrer') || key === '$pathname')
        ? scrubUrl(value)
        : scrubValue(value);
  }
  return clean;
}

function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  return {
    ...event,
    properties: scrubProperties(event.properties ?? {}),
    ...(event.$set ? { $set: scrubProperties(event.$set) } : {}),
    ...(event.$set_once ? { $set_once: scrubProperties(event.$set_once) } : {}),
  };
}

const posthogKey = import.meta.env.VITE_POSTHOG_KEY;
const posthogHost = import.meta.env.VITE_POSTHOG_HOST;

function requirePostHogEnvironment(variableName: string): void {
  if (import.meta.env.DEV) {
    throw new Error(
      `${variableName} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variableName} is configured`,
    );
  }
}

if (!posthogKey) {
  requirePostHogEnvironment('VITE_POSTHOG_KEY');
} else if (!posthogHost) {
  requirePostHogEnvironment('VITE_POSTHOG_HOST');
} else {
  posthog.init(posthogKey, {
    api_host: posthogHost,
    // api_host is the yes.salnikov.no reverse proxy; ui_host is the real EU app.
    ui_host: 'https://eu.posthog.com',
    // Pin the defaults snapshot: from 2025-05-24 capture_pageview defaults to
    // 'history_change', so in-app (SPA) navigations count, not only full loads.
    defaults: '2025-05-24',
    capture_pageview: 'history_change',
    capture_pageleave: true,
    // Explicit product events only: no autocapture (it can record link hrefs,
    // including ?lat=&lon=&name= share links) and no session recording.
    autocapture: false,
    disable_session_recording: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    before_send: beforeSend,
    // No cookies or device storage, so no consent banner is needed (see docs/analytics.md).
    // Requires cookieless tracking to be enabled in the PostHog project settings.
    cookieless_mode: 'always',
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
    logs: {
      serviceName: 'nordlys-web',
      environment: import.meta.env.MODE,
    },
  });
}

export const isPostHogConfigured = Boolean(posthogKey && posthogHost);

/** Sends only log records purpose-written for PostHog observability. */
export const posthogLog = {
  info(message: string, attributes: Record<string, string | number | boolean>) {
    if (isPostHogConfigured) {
      try {
        posthog.logger.info(message, attributes);
      } catch {
        // Logging must not affect the forecast request.
      }
    }
  },
  warn(message: string, attributes: Record<string, string | number | boolean>) {
    if (isPostHogConfigured) {
      try {
        posthog.logger.warn(message, attributes);
      } catch {
        // Logging must not affect the forecast request.
      }
    }
  },
};

export default posthog;
