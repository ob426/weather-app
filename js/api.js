/**
 * Network layer. Both endpoints are free, keyless and CORS-enabled.
 * Weather data by Open-Meteo.com (CC BY 4.0).
 */

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const TIMEOUT_MS = 12000;

/** An error with a `kind` the UI can turn into a helpful message. */
export class ApiError extends Error {
  /**
   * @param {'offline'|'timeout'|'http'|'network'|'data'} kind
   * @param {string} message
   */
  constructor(kind, message) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
  }
}

async function getJson(url, signal) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError('offline', 'You appear to be offline.');
  }

  // Combine the caller's signal (used to cancel stale searches) with a timeout.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), TIMEOUT_MS);
  const onAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  let response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } catch (err) {
    if (signal?.aborted) throw err; // a deliberate cancel: let the caller ignore it
    if (controller.signal.aborted) throw new ApiError('timeout', 'The weather service took too long to respond.');
    throw new ApiError('network', 'Could not reach the weather service.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = body?.reason ? ` (${body.reason})` : '';
    } catch { /* body was not JSON */ }
    throw new ApiError('http', `The weather service returned an error ${response.status}${detail}.`);
  }

  try {
    return await response.json();
  } catch {
    throw new ApiError('data', 'The weather service sent data I could not read.');
  }
}

/**
 * Search for places by name.
 * @returns {Promise<Array<{id:number,name:string,admin1?:string,country?:string,countryCode?:string,latitude:number,longitude:number}>>}
 */
export async function searchPlaces(query, { signal, count = 6 } = {}) {
  const q = query.trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({ name: q, count: String(count), language: 'en', format: 'json' });
  const data = await getJson(`${GEOCODE_URL}?${params}`, signal);
  return (data.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    admin1: r.admin1,
    country: r.country,
    countryCode: r.country_code,
    latitude: r.latitude,
    longitude: r.longitude,
  }));
}

export const CURRENT_VARS = [
  'temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'is_day',
  'precipitation', 'weather_code', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
];
export const HOURLY_VARS = [
  'temperature_2m', 'apparent_temperature', 'precipitation_probability', 'weather_code',
  'wind_speed_10m', 'wind_gusts_10m', 'uv_index', 'is_day',
];
export const DAILY_VARS = [
  'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max',
  'precipitation_sum', 'wind_speed_10m_max', 'uv_index_max', 'sunrise', 'sunset',
];

/** Build the forecast URL (exported so the tests can check it). */
export function forecastUrl(latitude, longitude) {
  const params = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    current: CURRENT_VARS.join(','),
    hourly: HOURLY_VARS.join(','),
    daily: DAILY_VARS.join(','),
    timezone: 'auto',
    forecast_days: '7',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
  });
  return `${FORECAST_URL}?${params}`;
}

/** Fetch current, hourly and 7-day data in one request (always metric). */
export async function getForecast(latitude, longitude, { signal } = {}) {
  const data = await getJson(forecastUrl(latitude, longitude), signal);
  if (!data?.current || !data?.hourly?.time || !data?.daily?.time) {
    throw new ApiError('data', 'The forecast was missing some data.');
  }
  return data;
}
