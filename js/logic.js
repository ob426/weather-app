/**
 * Pure logic for the weather app.
 *
 * Nothing in this file touches the DOM, the network or storage, which keeps it
 * easy to test (see tests.html). All internal values are metric: temperatures
 * in °C and wind speeds in km/h. Conversion happens only at the display edge.
 */

/* ------------------------------------------------------------------ */
/* Unit conversion                                                     */
/* ------------------------------------------------------------------ */

export const cToF = (c) => (c * 9) / 5 + 32;
export const fToC = (f) => ((f - 32) * 5) / 9;
export const kmhToMph = (kmh) => kmh / 1.609344;
export const mphToKmh = (mph) => mph * 1.609344;

/** Convert a °C value into the chosen display unit ('C' or 'F'). */
export function toDisplayTemp(c, unit) {
  return unit === 'F' ? cToF(c) : c;
}

/** Convert a value typed in the display unit back to °C. */
export function fromDisplayTemp(value, unit) {
  return unit === 'F' ? fToC(value) : value;
}

/** Convert a km/h value into the chosen display unit ('kmh' or 'mph'). */
export function toDisplayWind(kmh, unit) {
  return unit === 'mph' ? kmhToMph(kmh) : kmh;
}

export function fromDisplayWind(value, unit) {
  return unit === 'mph' ? mphToKmh(value) : value;
}

/** Round, and turn -0 into 0 so we never print "-0°". */
export function roundClean(n) {
  const r = Math.round(n);
  return Object.is(r, -0) ? 0 : r;
}

export function formatTemp(c, unit, { withUnit = true } = {}) {
  if (c == null || Number.isNaN(c)) return '–';
  const v = roundClean(toDisplayTemp(c, unit));
  return withUnit ? `${v}°${unit}` : `${v}°`;
}

export function formatWind(kmh, unit) {
  if (kmh == null || Number.isNaN(kmh)) return '–';
  const v = roundClean(toDisplayWind(kmh, unit));
  return `${v} ${unit === 'mph' ? 'mph' : 'km/h'}`;
}

/** 0–360° bearing to a 16-point compass label. */
export function compassPoint(deg) {
  if (deg == null || Number.isNaN(deg)) return '';
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const i = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return points[i];
}

/** UV index to the WHO exposure category. */
export function uvCategory(uv) {
  if (uv == null || Number.isNaN(uv)) return '–';
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}

/* ------------------------------------------------------------------ */
/* Weather codes (WMO 4677 subset used by Open-Meteo)                  */
/* ------------------------------------------------------------------ */

const WEATHER_CODES = {
  0: { label: 'Clear sky', day: '☀️', night: '🌙', group: 'clear' },
  1: { label: 'Mainly clear', day: '🌤️', night: '🌙', group: 'clear' },
  2: { label: 'Partly cloudy', day: '⛅', night: '☁️', group: 'cloud' },
  3: { label: 'Overcast', day: '☁️', night: '☁️', group: 'cloud' },
  45: { label: 'Fog', day: '🌫️', night: '🌫️', group: 'fog' },
  48: { label: 'Freezing fog', day: '🌫️', night: '🌫️', group: 'fog' },
  51: { label: 'Light drizzle', day: '🌦️', night: '🌧️', group: 'rain' },
  53: { label: 'Drizzle', day: '🌦️', night: '🌧️', group: 'rain' },
  55: { label: 'Heavy drizzle', day: '🌧️', night: '🌧️', group: 'rain' },
  56: { label: 'Light freezing drizzle', day: '🌧️', night: '🌧️', group: 'ice' },
  57: { label: 'Freezing drizzle', day: '🌧️', night: '🌧️', group: 'ice' },
  61: { label: 'Light rain', day: '🌦️', night: '🌧️', group: 'rain' },
  63: { label: 'Rain', day: '🌧️', night: '🌧️', group: 'rain' },
  65: { label: 'Heavy rain', day: '🌧️', night: '🌧️', group: 'rain' },
  66: { label: 'Light freezing rain', day: '🌧️', night: '🌧️', group: 'ice' },
  67: { label: 'Freezing rain', day: '🌧️', night: '🌧️', group: 'ice' },
  71: { label: 'Light snow', day: '🌨️', night: '🌨️', group: 'snow' },
  73: { label: 'Snow', day: '🌨️', night: '🌨️', group: 'snow' },
  75: { label: 'Heavy snow', day: '❄️', night: '❄️', group: 'snow' },
  77: { label: 'Snow grains', day: '🌨️', night: '🌨️', group: 'snow' },
  80: { label: 'Light showers', day: '🌦️', night: '🌧️', group: 'rain' },
  81: { label: 'Showers', day: '🌧️', night: '🌧️', group: 'rain' },
  82: { label: 'Violent showers', day: '⛈️', night: '⛈️', group: 'rain' },
  85: { label: 'Light snow showers', day: '🌨️', night: '🌨️', group: 'snow' },
  86: { label: 'Snow showers', day: '❄️', night: '❄️', group: 'snow' },
  95: { label: 'Thunderstorm', day: '⛈️', night: '⛈️', group: 'storm' },
  96: { label: 'Thunderstorm with hail', day: '⛈️', night: '⛈️', group: 'storm' },
  99: { label: 'Thunderstorm with heavy hail', day: '⛈️', night: '⛈️', group: 'storm' },
};

/**
 * Map a WMO weather code to a readable label, an emoji icon and a group.
 * Unknown codes return a neutral fallback rather than throwing.
 */
export function describeWeather(code, isDay = true) {
  const entry = WEATHER_CODES[code];
  if (!entry) return { label: 'Unknown conditions', icon: '🌡️', group: 'unknown' };
  return { label: entry.label, icon: isDay ? entry.day : entry.night, group: entry.group };
}

export const isThunderstorm = (code) => code === 95 || code === 96 || code === 99;

/* ------------------------------------------------------------------ */
/* Time helpers                                                        */
/* ------------------------------------------------------------------ */
/*
 * Open-Meteo is called with timezone=auto, so every time string is already in
 * the location's local time ("2026-12-18T14:00", no offset). Working with the
 * strings directly avoids the browser's own time zone leaking in: a user in
 * London looking at Sydney sees Sydney hours.
 */

/** Index of the hourly slot that contains `currentTime` (string compare). */
export function currentHourIndex(times, currentTime) {
  if (!Array.isArray(times) || times.length === 0) return -1;
  let idx = 0;
  for (let i = 0; i < times.length; i += 1) {
    if (times[i] <= currentTime) idx = i;
    else break;
  }
  return idx;
}

/** "2026-12-18T14:00" -> "14:00" */
export const hourLabel = (iso) => (typeof iso === 'string' ? iso.slice(11, 16) : '');

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "2026-12-18" -> "Fri" (computed in UTC so the browser zone cannot shift it). */
export function dayName(isoDate, { long = false } = {}) {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (long ? DAY_NAMES_LONG : DAY_NAMES)[dow];
}

/**
 * Turn Open-Meteo's column-oriented `hourly` block into an array of row
 * objects, starting at `start` and taking `count` rows.
 */
export function hourlyRows(hourly, start, count) {
  if (!hourly || !Array.isArray(hourly.time)) return [];
  const rows = [];
  const end = Math.min(hourly.time.length, start + count);
  for (let i = Math.max(0, start); i < end; i += 1) {
    rows.push({
      time: hourly.time[i],
      temp: hourly.temperature_2m?.[i],
      feelsLike: hourly.apparent_temperature?.[i],
      precipProb: hourly.precipitation_probability?.[i],
      code: hourly.weather_code?.[i],
      wind: hourly.wind_speed_10m?.[i],
      gusts: hourly.wind_gusts_10m?.[i],
      uv: hourly.uv_index?.[i],
      isDay: hourly.is_day?.[i] !== 0,
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Activity scoring                                                    */
/* ------------------------------------------------------------------ */
/*
 * Each hour starts at 100 and loses points for each rule it breaks. Every
 * deduction carries a plain-English reason, so the UI can always show *why*
 * an hour got its score. Thresholds are metric and user-editable.
 */

export const DEFAULT_THRESHOLDS = Object.freeze({
  run: Object.freeze({
    minTemp: 5, // °C: below this it starts to feel cold
    maxTemp: 18, // °C: above this heat starts to cost you
    maxWind: 30, // km/h sustained
    maxRain: 40, // % chance of precipitation
    maxUv: 6, // UV index
  }),
  swim: Object.freeze({
    minTemp: 14, // °C air temperature
    maxTemp: 30,
    maxWind: 20, // km/h: wind makes chop and wind-chill on exit
    maxRain: 50,
    maxUv: 6,
  }),
});

export const ACTIVITIES = Object.freeze({
  run: { label: 'Outdoor run', icon: '🏃' },
  swim: { label: 'Open-water swim', icon: '🏊' },
});

export function ratingFor(score) {
  if (score >= 75) return 'good';
  if (score >= 50) return 'fair';
  return 'poor';
}

export const RATING_LABELS = { good: 'Good', fair: 'Fair', poor: 'Poor' };

const fmtT = (c, u) => formatTemp(c, u);
const fmtW = (k, u) => formatWind(k, u);

/**
 * Score one hour for an activity.
 *
 * @param {object} hour       row from hourlyRows()
 * @param {'run'|'swim'} activity
 * @param {object} thresholds metric thresholds for that activity
 * @param {{temp:'C'|'F', wind:'kmh'|'mph'}} units  only used for the wording
 * @returns {{score:number, rating:string, reasons:Array<{text:string, penalty:number}>}}
 */
export function scoreHour(hour, activity, thresholds, units = { temp: 'C', wind: 'kmh' }) {
  const t = { ...DEFAULT_THRESHOLDS[activity], ...thresholds };
  const reasons = [];
  const add = (penalty, text) => reasons.push({ penalty: Math.round(penalty), text });
  const swim = activity === 'swim';

  // Temperature (use "feels like" if we have it: it is what the body notices).
  const temp = hour.feelsLike ?? hour.temp;
  if (temp == null) {
    add(0, 'No temperature data for this hour.');
  } else if (temp < t.minTemp) {
    const gap = t.minTemp - temp;
    add(Math.min(swim ? 50 : 40, gap * (swim ? 5 : 4)),
      `Feels like ${fmtT(temp, units.temp)}, below your ${fmtT(t.minTemp, units.temp)} minimum.`);
  } else if (temp > t.maxTemp) {
    const gap = temp - t.maxTemp;
    add(Math.min(50, gap * 5),
      `Feels like ${fmtT(temp, units.temp)}, above your ${fmtT(t.maxTemp, units.temp)} maximum.`);
  } else {
    add(0, `Feels like ${fmtT(temp, units.temp)}, inside your preferred range.`);
  }

  // Wind.
  const wind = hour.wind;
  if (wind != null) {
    if (wind > t.maxWind) {
      add(Math.min(40, 20 + (wind - t.maxWind)), `Wind ${fmtW(wind, units.wind)}, above your ${fmtW(t.maxWind, units.wind)} limit${swim ? ' (choppy water likely)' : ''}.`);
    } else if (wind > t.maxWind * 0.7) {
      add(10, `Breezy: wind ${fmtW(wind, units.wind)}, close to your limit.`);
    } else {
      add(0, `Wind ${fmtW(wind, units.wind)}, comfortably light.`);
    }
  }

  // Rain.
  const rain = hour.precipProb;
  if (rain != null) {
    if (rain > t.maxRain) {
      add(Math.min(35, 20 + (rain - t.maxRain) / 3), `${Math.round(rain)}% chance of rain, above your ${t.maxRain}% limit.`);
    } else if (rain > t.maxRain / 2) {
      add(8, `${Math.round(rain)}% chance of rain: possible showers.`);
    } else {
      add(0, `${Math.round(rain)}% chance of rain.`);
    }
  }

  // UV (only matters in daylight; Open-Meteo reports 0 at night anyway).
  const uv = hour.uv;
  if (uv != null && uv > t.maxUv) {
    add(Math.min(25, 10 + (uv - t.maxUv) * 5), `UV index ${uv.toFixed(1)} (${uvCategory(uv)}), above your limit of ${t.maxUv}: cover up and use sun cream.`);
  }

  // Thunder is a hard stop for swimming and a strong warning for running.
  if (isThunderstorm(hour.code)) {
    add(swim ? 80 : 50, swim ? 'Thunderstorm forecast: do not be in the water.' : 'Thunderstorm forecast: avoid exposed routes.');
  } else if (describeWeather(hour.code).group === 'ice') {
    add(30, 'Freezing rain or drizzle forecast: slippery and very cold.');
  } else if (swim && describeWeather(hour.code).group === 'fog') {
    add(25, 'Fog forecast: low visibility for you and for boats.');
  }

  // Darkness: a cost for swimming (visibility), a mild note for running.
  if (hour.isDay === false) {
    add(swim ? 30 : 10, swim ? 'After dark: hard for others to see you in the water.' : 'After dark: wear lights or reflective kit.');
  }

  const total = reasons.reduce((s, r) => s + r.penalty, 0);
  const score = Math.max(0, Math.min(100, 100 - total));
  // Show penalties first, biggest first, so the main reason leads.
  reasons.sort((a, b) => b.penalty - a.penalty);
  return { score, rating: ratingFor(score), reasons };
}

/** Score a list of hours. Returns the rows with a `result` attached. */
export function scoreHours(hours, activity, thresholds, units) {
  return hours.map((hour) => ({ ...hour, result: scoreHour(hour, activity, thresholds, units) }));
}

/**
 * Find the best consecutive window of `length` hours (highest mean score).
 * Ties go to the earliest window. Returns null if there are too few hours.
 */
export function bestWindow(scored, length = 1) {
  if (!Array.isArray(scored) || scored.length < length || length < 1) return null;
  let best = null;
  for (let i = 0; i + length <= scored.length; i += 1) {
    const slice = scored.slice(i, i + length);
    const mean = slice.reduce((s, h) => s + h.result.score, 0) / length;
    if (!best || mean > best.mean) best = { start: i, mean: Math.round(mean) };
  }
  return best;
}

/** Validate user-entered thresholds (metric). Returns a list of messages. */
export function validateThresholds(t) {
  const errors = [];
  const nums = ['minTemp', 'maxTemp', 'maxWind', 'maxRain', 'maxUv'];
  for (const key of nums) {
    if (typeof t[key] !== 'number' || Number.isNaN(t[key])) errors.push(`${key} must be a number.`);
  }
  if (errors.length) return errors;
  if (t.minTemp >= t.maxTemp) errors.push('The minimum temperature must be below the maximum.');
  if (t.maxWind < 0) errors.push('The wind limit cannot be negative.');
  if (t.maxRain < 0 || t.maxRain > 100) errors.push('The rain limit must be between 0 and 100%.');
  if (t.maxUv < 0 || t.maxUv > 15) errors.push('The UV limit must be between 0 and 15.');
  return errors;
}

/* ------------------------------------------------------------------ */
/* Places                                                              */
/* ------------------------------------------------------------------ */

/** "Exeter, England, United Kingdom" without duplicated parts. */
export function placeLabel(place) {
  if (!place) return '';
  const parts = [place.name, place.admin1, place.country].filter(Boolean);
  return parts.filter((p, i) => parts.indexOf(p) === i).join(', ');
}

/** Same place if coordinates match to ~100 m. */
export function samePlace(a, b) {
  return Math.abs(a.latitude - b.latitude) < 0.001 && Math.abs(a.longitude - b.longitude) < 0.001;
}

/** Add a place to the front of the recents list, de-duplicated and capped. */
export function addRecent(list, place, max = 5) {
  const rest = (Array.isArray(list) ? list : []).filter((p) => !samePlace(p, place));
  return [place, ...rest].slice(0, max);
}

/** Escape text for safe insertion into HTML. */
export function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/* ------------------------------------------------------------------ */
/* Chart maths                                                         */
/* ------------------------------------------------------------------ */

/** "Nice" axis bounds that bracket the data with a little headroom. */
export function niceRange(values, step = 5) {
  const finite = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (finite.length === 0) return { min: 0, max: step };
  let min = Math.floor(Math.min(...finite) / step) * step;
  let max = Math.ceil(Math.max(...finite) / step) * step;
  if (min === max) max = min + step;
  return { min, max };
}

/** Linear scale factory: maps [d0,d1] onto [r0,r1]. */
export function linearScale(d0, d1, r0, r1) {
  const span = d1 - d0 || 1;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}
