import { useQuery } from '@tanstack/react-query';
import type { NamedLocation } from '@nordlys/shared';
import { getForecast } from '../api/forecast';
import { forecastQueryKey } from '../api/forecastQuery';
import { ApiError } from '../api/client';
import { posthogLog } from '../lib/posthog';

export function useForecast(location: NamedLocation | null) {
  return useQuery({
    queryKey: forecastQueryKey(location),
    queryFn: () => {
      if (!location) {
        throw new Error('Location is required');
      }

      return getForecast(location)
        .then((forecast) => {
          posthogLog.info('forecast request completed', {
            forecast_source: 'api',
          });
          return forecast;
        })
        .catch((error: unknown) => {
          posthogLog.warn('forecast request failed', {
            status_code: error instanceof ApiError ? error.status : 0,
          });
          throw error;
        });
    },
    enabled: Boolean(location),
    staleTime: 10 * 60_000,
  });
}
