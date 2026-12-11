import posthog from 'posthog-js';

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
