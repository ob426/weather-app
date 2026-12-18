/**
 * A tiny in-browser test runner: no dependencies, results rendered to the page.
 */
import * as L from './logic.js';
import { forecastUrl } from './api.js';

const groups = [];
let current = null;

function describe(name, fn) {
  current = { name, results: [] };
  groups.push(current);
  fn();
}

function it(name, fn) {
  try {
    fn();
    current.results.push({ name, ok: true });
  } catch (err) {
    current.results.push({ name, ok: false, detail: err.message });
  }
}

const assert = {
  equal(actual, expected, msg = '') {
    if (!Object.is(actual, expected)) {
      throw new Error(`${msg} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`.trim());
    }
  },
  close(actual, expected, tol = 1e-6, msg = '') {
    if (Math.abs(actual - expected) > tol) throw new Error(`${msg} expected ≈${expected}, got ${actual}`.trim());
  },
  deepEqual(actual, expected, msg = '') {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`.trim());
  },
  ok(value, msg = 'expected a truthy value') {
    if (!value) throw new Error(msg);
  },
};

const hour = (overrides = {}) => ({
  time: '2026-06-01T12:00', temp: 12, feelsLike: 12, wind: 10, precipProb: 10, uv: 2, code: 1, isDay: true, ...overrides,
});
const run = (h, t = {}) => L.scoreHour(h, 'run', t);
const swim = (h, t = {}) => L.scoreHour(h, 'swim', t);

/* ------------------------------------------------------------------ */

describe('Unit conversion', () => {
  it('converts freezing and boiling points to °F', () => {
    assert.equal(L.cToF(0), 32);
    assert.equal(L.cToF(100), 212);
  });
  it('round-trips °C → °F → °C', () => assert.close(L.fToC(L.cToF(17.3)), 17.3));
  it('converts km/h to mph', () => assert.close(L.kmhToMph(100), 62.1371, 1e-4));
  it('round-trips mph → km/h → mph', () => assert.close(L.kmhToMph(L.mphToKmh(12)), 12));
  it('formats temperatures in both units', () => {
    assert.equal(L.formatTemp(21.6, 'C'), '22°C');
    assert.equal(L.formatTemp(20, 'F'), '68°F');
    assert.equal(L.formatTemp(20, 'C', { withUnit: false }), '20°');
  });
  it('never prints "-0"', () => assert.equal(L.formatTemp(-0.3, 'C'), '0°C'));
  it('formats missing values as a dash', () => {
    assert.equal(L.formatTemp(null, 'C'), '–');
    assert.equal(L.formatWind(undefined, 'mph'), '–');
  });
  it('formats wind in both units', () => {
    assert.equal(L.formatWind(16.09344, 'mph'), '10 mph');
    assert.equal(L.formatWind(16, 'kmh'), '16 km/h');
  });
  it('maps bearings to compass points', () => {
    assert.equal(L.compassPoint(0), 'N');
    assert.equal(L.compassPoint(359), 'N');
    assert.equal(L.compassPoint(225), 'SW');
    assert.equal(L.compassPoint(-90), 'W');
  });
  it('groups UV index into WHO categories', () => {
    assert.equal(L.uvCategory(1), 'Low');
    assert.equal(L.uvCategory(5.9), 'Moderate');
    assert.equal(L.uvCategory(7), 'High');
    assert.equal(L.uvCategory(11), 'Extreme');
  });
});

describe('Weather codes', () => {
  it('maps clear sky by day and night', () => {
    assert.equal(L.describeWeather(0, true).label, 'Clear sky');
    assert.equal(L.describeWeather(0, false).icon, '🌙');
  });
  it('maps rain, snow and thunder codes', () => {
    assert.equal(L.describeWeather(63).label, 'Rain');
    assert.equal(L.describeWeather(75).group, 'snow');
    assert.equal(L.describeWeather(95).group, 'storm');
  });
  it('falls back gracefully for unknown codes', () => assert.equal(L.describeWeather(42).label, 'Unknown conditions'));
  it('identifies thunderstorm codes', () => {
    assert.ok(L.isThunderstorm(99));
    assert.ok(!L.isThunderstorm(65));
  });
});

describe('Time helpers', () => {
  const times = ['2026-12-18T13:00', '2026-12-18T14:00', '2026-12-18T15:00'];
  it('finds the slot containing the current time', () => assert.equal(L.currentHourIndex(times, '2026-12-18T14:15'), 1));
  it('matches an exact hour', () => assert.equal(L.currentHourIndex(times, '2026-12-18T15:00'), 2));
  it('falls back to 0 before the first slot', () => assert.equal(L.currentHourIndex(times, '2026-12-18T09:00'), 0));
  it('returns -1 for no data', () => assert.equal(L.currentHourIndex([], 'x'), -1));
  it('labels hours', () => assert.equal(L.hourLabel('2026-12-18T07:00'), '07:00'));
  it('names days independently of the browser time zone', () => {
    assert.equal(L.dayName('2026-12-18'), 'Fri');
    assert.equal(L.dayName('2026-12-20', { long: true }), 'Sunday');
  });
  it('turns column data into rows', () => {
    const rows = L.hourlyRows({
      time: times, temperature_2m: [1, 2, 3], precipitation_probability: [0, 50, 100],
      weather_code: [0, 61, 95], wind_speed_10m: [5, 6, 7], uv_index: [0, 1, 2], is_day: [0, 1, 1],
    }, 1, 5);
    assert.equal(rows.length, 2);
    assert.deepEqual([rows[0].temp, rows[0].precipProb, rows[0].code, rows[0].isDay], [2, 50, 61, true]);
  });
});

describe('Activity scoring: run', () => {
  it('scores a mild, calm, dry hour at 100', () => {
    const r = run(hour());
    assert.equal(r.score, 100);
    assert.equal(r.rating, 'good');
  });
  it('always explains itself, even at 100', () => assert.ok(run(hour()).reasons.length >= 3));
  it('penalises cold by 4 points per degree below the minimum', () => assert.equal(run(hour({ feelsLike: -2 })).score, 72));
  it('caps the cold penalty at 40', () => assert.equal(run(hour({ feelsLike: -30 })).score, 60));
  it('penalises heat by 5 points per degree above the maximum', () => assert.equal(run(hour({ feelsLike: 22 })).score, 80));
  it('uses air temperature when "feels like" is missing', () => assert.equal(run(hour({ feelsLike: null, temp: 3 })).score, 92));
  it('gives a small penalty when wind is near the limit', () => assert.equal(run(hour({ wind: 25 })).score, 90));
  it('gives a bigger penalty above the wind limit', () => assert.equal(run(hour({ wind: 40 })).score, 70));
  it('penalises a high chance of rain', () => assert.equal(run(hour({ precipProb: 70 })).score, 70));
  it('gives a small penalty for possible showers', () => assert.equal(run(hour({ precipProb: 30 })).score, 92));
  it('penalises high UV', () => assert.equal(run(hour({ uv: 8 })).score, 80));
  it('penalises thunderstorms heavily', () => assert.equal(run(hour({ code: 95 })).score, 50));
  it('adds a small note after dark', () => assert.equal(run(hour({ isDay: false })).score, 90));
  it('never goes below zero', () => {
    const r = run(hour({ feelsLike: -20, wind: 80, precipProb: 100, code: 95, isDay: false }));
    assert.equal(r.score, 0);
    assert.equal(r.rating, 'poor');
  });
  it('lists the biggest penalty first', () => {
    const r = run(hour({ wind: 40, precipProb: 30 }));
    assert.equal(r.reasons[0].penalty, 30);
    assert.ok(r.reasons[0].text.includes('Wind'));
  });
  it('respects custom thresholds', () => {
    assert.equal(run(hour({ feelsLike: 2 }), { minTemp: 0 }).score, 100);
    assert.equal(run(hour({ wind: 25 }), { maxWind: 50 }).score, 100);
  });
  it('words reasons in the chosen units', () => {
    const r = L.scoreHour(hour({ wind: 40 }), 'run', {}, { temp: 'F', wind: 'mph' });
    assert.ok(r.reasons.some((x) => x.text.includes('mph')), 'mentions mph');
    assert.ok(r.reasons.some((x) => x.text.includes('°F')), 'mentions °F');
  });
});

describe('Activity scoring: swim', () => {
  it('scores a warm, calm summer afternoon well', () => assert.equal(swim(hour({ feelsLike: 20 })).score, 100));
  it('penalises cold air more steeply than for running', () => assert.equal(swim(hour({ feelsLike: 10 })).score, 80));
  it('treats thunder as a near-certain "no"', () => {
    const r = swim(hour({ feelsLike: 20, code: 95 }));
    assert.equal(r.score, 20);
    assert.equal(r.rating, 'poor');
  });
  it('penalises swimming after dark', () => assert.equal(swim(hour({ feelsLike: 20, isDay: false })).score, 70));
  it('penalises fog for swimmers', () => assert.equal(swim(hour({ feelsLike: 20, code: 45 })).score, 75));
  it('mentions choppy water when it is windy', () => {
    assert.ok(swim(hour({ feelsLike: 20, wind: 30 })).reasons[0].text.includes('choppy'));
  });
});

describe('Ratings and best window', () => {
  it('uses 75 and 50 as the rating boundaries', () => {
    assert.equal(L.ratingFor(75), 'good');
    assert.equal(L.ratingFor(74), 'fair');
    assert.equal(L.ratingFor(50), 'fair');
    assert.equal(L.ratingFor(49), 'poor');
  });
  const scored = [50, 90, 80, 95].map((score) => ({ result: { score } }));
  it('finds the best single hour', () => assert.deepEqual(L.bestWindow(scored, 1), { start: 3, mean: 95 }));
  it('finds the best two-hour window', () => assert.deepEqual(L.bestWindow(scored, 2), { start: 2, mean: 88 }));
  it('prefers the earliest window on a tie', () => {
    const tie = [80, 80].map((score) => ({ result: { score } }));
    assert.equal(L.bestWindow(tie, 1).start, 0);
  });
  it('returns null with too little data', () => assert.equal(L.bestWindow([], 1), null));
});

describe('Threshold validation', () => {
  it('accepts the defaults', () => {
    assert.equal(L.validateThresholds(L.DEFAULT_THRESHOLDS.run).length, 0);
    assert.equal(L.validateThresholds(L.DEFAULT_THRESHOLDS.swim).length, 0);
  });
  it('rejects min ≥ max temperature', () => {
    assert.equal(L.validateThresholds({ ...L.DEFAULT_THRESHOLDS.run, minTemp: 20, maxTemp: 10 }).length, 1);
  });
  it('rejects a rain limit over 100%', () => {
    assert.equal(L.validateThresholds({ ...L.DEFAULT_THRESHOLDS.run, maxRain: 120 }).length, 1);
  });
  it('rejects blanks', () => assert.ok(L.validateThresholds({ ...L.DEFAULT_THRESHOLDS.run, maxUv: NaN }).length > 0));
});

describe('Places and recents', () => {
  const exeter = { name: 'Exeter', admin1: 'England', country: 'United Kingdom', latitude: 50.7236, longitude: -3.5275 };
  const bath = { name: 'Bath', admin1: 'England', country: 'United Kingdom', latitude: 51.38, longitude: -2.36 };
  it('builds a readable label', () => assert.equal(L.placeLabel(exeter), 'Exeter, England, United Kingdom'));
  it('drops duplicated label parts', () => assert.equal(L.placeLabel({ name: 'Singapore', country: 'Singapore' }), 'Singapore'));
  it('adds new places to the front', () => assert.deepEqual(L.addRecent([exeter], bath).map((p) => p.name), ['Bath', 'Exeter']));
  it('moves a repeated place to the front instead of duplicating it', () => {
    assert.deepEqual(L.addRecent([bath, exeter], { ...exeter }).map((p) => p.name), ['Exeter', 'Bath']);
  });
  it('caps the list length', () => {
    let list = [];
    for (let i = 0; i < 8; i += 1) list = L.addRecent(list, { name: `P${i}`, latitude: i, longitude: i }, 5);
    assert.equal(list.length, 5);
    assert.equal(list[0].name, 'P7');
  });
  it('tolerates a corrupted stored list', () => assert.equal(L.addRecent(null, bath).length, 1));
  it('escapes HTML', () => assert.equal(L.escapeHtml('<b>"Tom" & \'Jerry\'</b>'), '&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;'));
});

describe('Chart maths', () => {
  it('rounds axis bounds outwards to the step', () => assert.deepEqual(L.niceRange([3, 12.4], 5), { min: 0, max: 15 }));
  it('handles sub-zero values', () => assert.deepEqual(L.niceRange([-2.5, 7], 5), { min: -5, max: 10 }));
  it('never returns a zero-height range', () => assert.deepEqual(L.niceRange([10, 10], 5), { min: 10, max: 15 }));
  it('ignores missing values', () => assert.deepEqual(L.niceRange([null, 4, undefined], 5), { min: 0, max: 5 }));
  it('maps a linear scale', () => {
    const s = L.linearScale(0, 10, 100, 0);
    assert.equal(s(0), 100);
    assert.equal(s(5), 50);
    assert.equal(s(10), 0);
  });
});

describe('API request format', () => {
  const url = new URL(forecastUrl(50.7236, -3.5275));
  const list = (k) => url.searchParams.get(k).split(',');
  it('targets the Open-Meteo forecast endpoint', () => assert.equal(`${url.origin}${url.pathname}`, 'https://api.open-meteo.com/v1/forecast'));
  it('asks for local times with timezone=auto', () => assert.equal(url.searchParams.get('timezone'), 'auto'));
  it('requests the hourly variables the app needs', () => {
    for (const v of ['temperature_2m', 'precipitation_probability', 'weather_code', 'wind_speed_10m', 'uv_index']) {
      assert.ok(list('hourly').includes(v), `hourly should include ${v}`);
    }
  });
  it('requests daily and current blocks', () => {
    assert.ok(list('daily').includes('temperature_2m_max'));
    assert.ok(list('current').includes('temperature_2m'));
  });
  it('asks for metric units and seven days', () => {
    assert.equal(url.searchParams.get('wind_speed_unit'), 'kmh');
    assert.equal(url.searchParams.get('forecast_days'), '7');
  });
  it('contains no API key', () => assert.ok(!/key|token/i.test(url.search)));
});

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */
const out = document.getElementById('results');
let pass = 0;
let fail = 0;
for (const g of groups) {
  const section = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = g.name;
  const ul = document.createElement('ul');
  for (const r of g.results) {
    const li = document.createElement('li');
    li.className = r.ok ? 'ok' : 'bad';
    li.textContent = r.name;
    if (!r.ok) {
      const d = document.createElement('span');
      d.className = 'detail';
      d.textContent = r.detail;
      li.append(d);
      fail += 1;
      console.error(`FAIL: ${g.name} › ${r.name}: ${r.detail}`);
    } else {
      pass += 1;
    }
    ul.append(li);
  }
  section.append(h, ul);
  out.append(section);
}
const summary = document.getElementById('summary');
summary.textContent = fail === 0 ? `All ${pass} tests passed.` : `${fail} of ${pass + fail} tests failed.`;
summary.className = fail === 0 ? 'pass' : 'fail';
document.title = `${fail === 0 ? '✓' : '✗'} ${document.title}`;
window.__testResults = { pass, fail };
