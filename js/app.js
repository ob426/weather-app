/**
 * UI controller: state, rendering and event wiring.
 * Pure logic lives in logic.js and network calls in api.js.
 */
import {
  describeWeather, formatTemp, formatWind, compassPoint, uvCategory, currentHourIndex,
  hourlyRows, hourLabel, dayName, scoreHours, bestWindow, DEFAULT_THRESHOLDS, ACTIVITIES,
  RATING_LABELS, validateThresholds, toDisplayTemp, fromDisplayTemp, toDisplayWind,
  fromDisplayWind, roundClean, placeLabel, samePlace, addRecent, escapeHtml,
} from './logic.js';
import { searchPlaces, getForecast } from './api.js';
import { renderHourlyChart } from './chart.js';

/* ------------------------------------------------------------------ */
/* Storage (fails quietly if localStorage is blocked)                  */
/* ------------------------------------------------------------------ */
const STORE_KEY = 'weather-app:v1';
function loadStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) ?? {}; } catch { return {}; }
}
function saveStore() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      units: state.units, range: state.range, activity: state.activity,
      thresholds: state.thresholds, recents: state.recents,
    }));
  } catch { /* private mode or storage full: not critical */ }
}

const EXETER = {
  name: 'Exeter', admin1: 'England', country: 'United Kingdom', countryCode: 'GB',
  latitude: 50.7236, longitude: -3.5275,
};

const stored = loadStore();
const state = {
  place: null,
  data: null,
  units: { temp: stored.units?.temp === 'F' ? 'F' : 'C', wind: stored.units?.wind === 'kmh' ? 'kmh' : 'mph' },
  range: stored.range === 48 ? 48 : 24,
  activity: stored.activity === 'swim' ? 'swim' : 'run',
  thresholds: {
    run: { ...DEFAULT_THRESHOLDS.run, ...stored.thresholds?.run },
    swim: { ...DEFAULT_THRESHOLDS.swim, ...stored.thresholds?.swim },
  },
  recents: Array.isArray(stored.recents) ? stored.recents.filter((p) => Number.isFinite(p?.latitude)) : [],
  pendingPlace: null,
  requestId: 0,
};

/* ------------------------------------------------------------------ */
/* DOM                                                                 */
/* ------------------------------------------------------------------ */
const $ = (sel) => document.querySelector(sel);
const dom = {
  form: $('#search-form'),
  input: $('#search-input'),
  results: $('#search-results'),
  searchStatus: $('#search-status'),
  locateBtn: $('#locate-btn'),
  locateMsg: $('#locate-message'),
  recent: $('#recent'),
  recentList: $('#recent-list'),
  offline: $('#offline-banner'),
  live: $('#live-region'),
  loading: $('#loading'),
  error: $('#error'),
  errorTitle: $('#error-title'),
  errorMsg: $('#error-message'),
  retry: $('#retry-btn'),
  forecast: $('#forecast'),
  placeName: $('#place-name'),
  placeMeta: $('#place-meta'),
  nowIcon: $('#now-icon'),
  nowTemp: $('#now-temp'),
  nowLabel: $('#now-label'),
  nowDetails: $('#now-details'),
  chart: $('#chart'),
  tableBody: $('#hourly-table tbody'),
  plannerSummary: $('#planner-summary'),
  plannerList: $('#planner-list'),
  thresholdForm: $('#threshold-form'),
  thresholdErrors: $('#threshold-errors'),
  thresholdReset: $('#threshold-reset'),
  dailyList: $('#daily-list'),
};

function announce(msg) {
  // Clear first so identical consecutive messages are still read out.
  dom.live.textContent = '';
  setTimeout(() => { dom.live.textContent = msg; }, 50);
}

function show(view) {
  dom.loading.hidden = view !== 'loading';
  dom.error.hidden = view !== 'error' && view !== 'error+forecast';
  dom.forecast.hidden = view !== 'forecast' && view !== 'error+forecast';
  document.querySelector('main').setAttribute('aria-busy', String(view === 'loading'));
}

/* ------------------------------------------------------------------ */
/* Loading a place                                                     */
/* ------------------------------------------------------------------ */
function errorText(err) {
  switch (err?.kind) {
    case 'offline': return 'You appear to be offline. Check your connection and try again.';
    case 'timeout': return 'The weather service is taking too long to respond. Please try again in a moment.';
    case 'http': return `${err.message} This is usually temporary.`;
    case 'network': return 'I could not reach the weather service. Check your connection, or try again shortly.';
    case 'data': return err.message;
    default: return 'Something unexpected went wrong. Please try again.';
  }
}

async function loadPlace(place) {
  const id = ++state.requestId;
  state.pendingPlace = place;
  const hadData = Boolean(state.data);
  if (!hadData) show('loading');
  else dom.forecast.setAttribute('aria-busy', 'true');
  announce(`Loading the forecast for ${placeLabel(place)}…`);

  try {
    const data = await getForecast(place.latitude, place.longitude);
    if (id !== state.requestId) return; // a newer request has started
    state.place = place;
    state.data = data;
    state.pendingPlace = null;
    state.recents = addRecent(state.recents, place);
    saveStore();
    renderAll();
    show('forecast');
    const now = describeWeather(data.current.weather_code, data.current.is_day === 1);
    announce(`Forecast for ${place.name} loaded. Now ${formatTemp(data.current.temperature_2m, state.units.temp)}, ${now.label.toLowerCase()}.`);
  } catch (err) {
    if (id !== state.requestId) return;
    console.warn('Forecast request failed:', err);
    dom.errorTitle.textContent = `Couldn't load the forecast for ${place.name}`;
    dom.errorMsg.textContent = errorText(err) + (hadData && state.place ? ` Still showing ${state.place.name}.` : '');
    show(hadData ? 'error+forecast' : 'error');
    announce(`Couldn't load the forecast for ${place.name}.`);
  } finally {
    if (id === state.requestId) dom.forecast.removeAttribute('aria-busy');
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */
function renderAll() {
  if (!state.data) return;
  renderUnitButtons();
  renderCurrent();
  renderHourly();
  renderPlanner();
  renderDaily();
  renderRecents();
  fillThresholdForm();
}

function nowIndex() {
  const { hourly, current } = state.data;
  return currentHourIndex(hourly.time, current.time);
}

function renderCurrent() {
  const { current, hourly, daily } = state.data;
  const { units } = state;
  const p = state.place;
  const desc = describeWeather(current.weather_code, current.is_day === 1);
  const i = nowIndex();

  dom.placeName.textContent = p.isGeo ? 'Your location' : p.name;
  const where = p.isGeo
    ? `${Math.abs(p.latitude).toFixed(2)}°${p.latitude >= 0 ? 'N' : 'S'}, ${Math.abs(p.longitude).toFixed(2)}°${p.longitude >= 0 ? 'E' : 'W'}`
    : [p.admin1, p.country].filter((v, idx, a) => v && a.indexOf(v) === idx && v !== p.name).join(', ');
  dom.placeMeta.textContent = [where, `Local time ${hourLabel(current.time)}`].filter(Boolean).join(' · ');
  dom.nowIcon.textContent = desc.icon;
  dom.nowTemp.textContent = formatTemp(current.temperature_2m, units.temp);
  dom.nowLabel.textContent = desc.label;

  const uvNow = hourly.uv_index?.[i];
  const stats = [
    ['Feels like', formatTemp(current.apparent_temperature, units.temp)],
    ['Wind', `${formatWind(current.wind_speed_10m, units.wind)} ${compassPoint(current.wind_direction_10m)}`],
    ['Gusts', formatWind(current.wind_gusts_10m, units.wind)],
    ['Humidity', `${Math.round(current.relative_humidity_2m)}%`],
    ['Rain chance', `${Math.round(hourly.precipitation_probability?.[i] ?? 0)}%`],
    ['UV index', uvNow == null ? '–' : `${roundClean(uvNow)} · ${uvCategory(uvNow)}`],
    ['Sunrise', hourLabel(daily.sunrise?.[0])],
    ['Sunset', hourLabel(daily.sunset?.[0])],
  ];
  dom.nowDetails.innerHTML = stats
    .map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`)
    .join('');
}

function renderHourly() {
  const rows = hourlyRows(state.data.hourly, nowIndex(), state.range);
  renderHourlyChart(dom.chart, rows, state.units);
  dom.tableBody.innerHTML = rows.map((h, idx) => {
    const d = describeWeather(h.code, h.isDay);
    return `<tr>
      <th scope="row">${idx === 0 ? 'Now' : `${dayName(h.time)} ${hourLabel(h.time)}`}</th>
      <td><span aria-hidden="true">${d.icon}</span> ${escapeHtml(d.label)}</td>
      <td>${formatTemp(h.temp, state.units.temp)}</td>
      <td>${Math.round(h.precipProb ?? 0)}%</td>
      <td>${formatWind(h.wind, state.units.wind)}</td>
      <td>${h.uv == null ? '–' : roundClean(h.uv)}</td>
    </tr>`;
  }).join('');
  document.querySelectorAll('[data-range]').forEach((b) => {
    b.setAttribute('aria-pressed', String(Number(b.dataset.range) === state.range));
  });
}

function renderPlanner() {
  const { activity, units } = state;
  const rows = hourlyRows(state.data.hourly, nowIndex(), 12);
  const scored = scoreHours(rows, activity, state.thresholds[activity], units);
  const label = ACTIVITIES[activity].label.toLowerCase();

  document.querySelectorAll('[data-activity]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.activity === activity));
  });

  const best = bestWindow(scored, 1);
  if (!best) {
    dom.plannerSummary.textContent = 'Not enough forecast data to score the next few hours.';
  } else {
    const h = scored[best.start];
    const when = best.start === 0 ? 'right now' : `at ${hourLabel(h.time)}`;
    const goodCount = scored.filter((s) => s.result.rating === 'good').length;
    dom.plannerSummary.innerHTML = h.result.rating === 'poor'
      ? `No hour in the next 12 looks good for an ${escapeHtml(label)} with your limits. The least bad is <strong>${when}</strong> (${h.result.score}/100).`
      : `Best time for an ${escapeHtml(label)}: <strong>${when}</strong>, scoring ${h.result.score}/100. ${goodCount === 0 ? 'None of the next 12 hours rate “Good”, so treat it as a compromise.' : `${goodCount} of the next 12 hours rate “Good”.`}`;
  }

  dom.plannerList.innerHTML = scored.map((h, idx) => {
    const { score, rating, reasons } = h.result;
    const d = describeWeather(h.code, h.isDay);
    const time = idx === 0 ? 'Now' : hourLabel(h.time);
    const penalties = reasons.filter((r) => r.penalty > 0);
    const items = reasons.map((r) => (r.penalty > 0
      ? `<li><span class="pen">−${r.penalty}</span> ${escapeHtml(r.text)}</li>`
      : `<li><span class="ok" aria-label="No penalty">✓</span> ${escapeHtml(r.text)}</li>`)).join('');
    const sum = penalties.reduce((s, r) => s + r.penalty, 0);
    return `<li class="rating-${rating}">
      <details>
        <summary aria-label="${escapeHtml(`${time}: ${RATING_LABELS[rating]}, ${score} out of 100, ${d.label}. Show why.`)}">
          <span class="time">${time}</span>
          <span aria-hidden="true">${d.icon}</span>
          <span class="score-bar" aria-hidden="true"><span style="width:${score}%"></span></span>
          <span class="badge" aria-hidden="true">${score}</span>
        </summary>
        <ul class="reasons">${items}</ul>
        <p class="reasons-total">100 − ${sum} = ${score} → ${RATING_LABELS[rating]}${sum > 100 ? ' (floored at 0)' : ''}</p>
      </details>
    </li>`;
  }).join('');
}

function renderDaily() {
  const { daily } = state.data;
  const { units } = state;
  const lows = daily.temperature_2m_min;
  const highs = daily.temperature_2m_max;
  const weekMin = Math.min(...lows);
  const weekMax = Math.max(...highs);
  const span = weekMax - weekMin || 1;

  dom.dailyList.innerHTML = daily.time.map((date, i) => {
    const d = describeWeather(daily.weather_code[i], true);
    const left = ((lows[i] - weekMin) / span) * 100;
    const width = ((highs[i] - lows[i]) / span) * 100;
    const rain = Math.round(daily.precipitation_probability_max?.[i] ?? 0);
    const name = i === 0 ? 'Today' : dayName(date);
    const longName = i === 0 ? 'Today' : dayName(date, { long: true });
    return `<li aria-label="${escapeHtml(`${longName}: ${d.label}, high ${formatTemp(highs[i], units.temp)}, low ${formatTemp(lows[i], units.temp)}, ${rain}% chance of rain, wind up to ${formatWind(daily.wind_speed_10m_max?.[i], units.wind)}`)}">
      <span class="day" aria-hidden="true">${name}</span>
      <span class="icon" aria-hidden="true">${d.icon}</span>
      <span class="desc" aria-hidden="true">${escapeHtml(d.label)}<br><span class="rain">${rain}% rain</span> · ${formatWind(daily.wind_speed_10m_max?.[i], units.wind)}</span>
      <span class="range" aria-hidden="true">
        <span class="lo">${formatTemp(lows[i], units.temp, { withUnit: false })}</span>
        <span class="range-bar"><span style="left:${left.toFixed(1)}%;width:${Math.max(4, width).toFixed(1)}%"></span></span>
        <span class="hi">${formatTemp(highs[i], units.temp, { withUnit: false })}</span>
      </span>
    </li>`;
  }).join('');
}

function renderRecents() {
  if (!state.recents.length) { dom.recent.hidden = true; return; }
  dom.recent.hidden = false;
  dom.recentList.innerHTML = state.recents.map((p, i) => {
    const current = state.place && samePlace(p, state.place);
    const name = p.isGeo ? 'My location' : p.name;
    return `<li><button type="button" class="chip" data-recent="${i}" ${current ? 'aria-current="true"' : ''}
      title="${escapeHtml(placeLabel(p))}">${escapeHtml(name)}</button></li>`;
  }).join('') + '<li><button type="button" class="clear-recent" data-clear-recent>Clear</button></li>';
}

function renderUnitButtons() {
  document.querySelectorAll('[data-unit-temp]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unitTemp === state.units.temp)));
  document.querySelectorAll('[data-unit-wind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unitWind === state.units.wind)));
  document.querySelectorAll('[data-unit-label="temp"]').forEach((s) => { s.textContent = `(°${state.units.temp})`; });
  document.querySelectorAll('[data-unit-label="wind"]').forEach((s) => { s.textContent = `(${state.units.wind === 'mph' ? 'mph' : 'km/h'})`; });
}

/* ------------------------------------------------------------------ */
/* Thresholds form                                                     */
/* ------------------------------------------------------------------ */
function displayValue(key, metric) {
  if (key === 'minTemp' || key === 'maxTemp') return roundClean(toDisplayTemp(metric, state.units.temp));
  if (key === 'maxWind') return roundClean(toDisplayWind(metric, state.units.wind));
  return metric;
}

function fillThresholdForm() {
  const t = state.thresholds[state.activity];
  for (const input of dom.thresholdForm.querySelectorAll('input')) {
    input.value = displayValue(input.name, t[input.name]);
    input.removeAttribute('aria-invalid');
  }
  dom.thresholdErrors.textContent = '';
}

function readThresholdForm() {
  const current = state.thresholds[state.activity];
  const next = {};
  for (const input of dom.thresholdForm.querySelectorAll('input')) {
    const key = input.name;
    const raw = input.value.trim() === '' ? NaN : Number(input.value);
    // If the shown (rounded) value is untouched, keep the exact stored value
    // so switching units never makes the limits drift.
    if (raw === displayValue(key, current[key])) { next[key] = current[key]; continue; }
    if (key === 'minTemp' || key === 'maxTemp') next[key] = fromDisplayTemp(raw, state.units.temp);
    else if (key === 'maxWind') next[key] = fromDisplayWind(raw, state.units.wind);
    else next[key] = raw;
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* Autocomplete (ARIA 1.2 combobox pattern)                            */
/* ------------------------------------------------------------------ */
const combo = { options: [], active: -1, controller: null, timer: null, lastQuery: '' };

function openList() {
  dom.results.hidden = false;
  dom.input.setAttribute('aria-expanded', 'true');
}
function closeList() {
  dom.results.hidden = true;
  dom.input.setAttribute('aria-expanded', 'false');
  dom.input.removeAttribute('aria-activedescendant');
  combo.active = -1;
}

function renderOptions(message) {
  if (message) {
    dom.results.innerHTML = `<li class="empty" role="option" aria-disabled="true">${escapeHtml(message)}</li>`;
    openList();
    return;
  }
  dom.results.innerHTML = combo.options.map((p, i) => {
    const sub = [p.admin1, p.country].filter(Boolean).join(', ');
    return `<li id="opt-${i}" role="option" aria-selected="${i === combo.active}" data-index="${i}">
      <span>${escapeHtml(p.name)}</span><span class="sub">${escapeHtml(sub)}</span></li>`;
  }).join('');
  if (combo.active >= 0) dom.input.setAttribute('aria-activedescendant', `opt-${combo.active}`);
  else dom.input.removeAttribute('aria-activedescendant');
  openList();
}

function setActive(i) {
  combo.active = i;
  renderOptions();
  document.getElementById(`opt-${i}`)?.scrollIntoView({ block: 'nearest' });
}

async function runSearch(query) {
  combo.controller?.abort();
  const controller = new AbortController();
  combo.controller = controller;
  combo.lastQuery = query;
  try {
    const results = await searchPlaces(query, { signal: controller.signal });
    if (controller.signal.aborted) return null;
    combo.options = results;
    combo.active = -1;
    if (results.length) {
      renderOptions();
      dom.searchStatus.textContent = `${results.length} place${results.length === 1 ? '' : 's'} found. Use the up and down arrows to choose.`;
    } else {
      renderOptions(`No places match “${query}”. Check the spelling or try a nearby town.`);
      dom.searchStatus.textContent = 'No places found.';
    }
    return results;
  } catch (err) {
    if (controller.signal.aborted || err?.name === 'AbortError') return null;
    combo.options = [];
    renderOptions(err?.kind === 'offline' ? 'You are offline, so search is unavailable.' : 'Search is unavailable right now. Please try again.');
    dom.searchStatus.textContent = 'Search failed.';
    return null;
  }
}

function choose(place) {
  closeList();
  dom.input.value = '';
  combo.options = [];
  dom.locateMsg.textContent = '';
  loadPlace(place);
  dom.input.blur();
}

/* ------------------------------------------------------------------ */
/* Geolocation                                                         */
/* ------------------------------------------------------------------ */
function locate() {
  dom.locateMsg.textContent = '';
  if (!('geolocation' in navigator)) {
    dom.locateMsg.textContent = 'Your browser does not support location. Please search for a place instead.';
    return;
  }
  dom.locateBtn.disabled = true;
  const original = dom.locateBtn.innerHTML;
  dom.locateBtn.textContent = 'Locating…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      dom.locateBtn.disabled = false;
      dom.locateBtn.innerHTML = original;
      const { latitude, longitude } = pos.coords;
      loadPlace({
        name: 'My location', isGeo: true,
        latitude: Math.round(latitude * 1000) / 1000,
        longitude: Math.round(longitude * 1000) / 1000,
      });
    },
    (err) => {
      dom.locateBtn.disabled = false;
      dom.locateBtn.innerHTML = original;
      const messages = {
        1: 'Location access was declined, which is fine: search for a place instead.',
        2: 'Your location is unavailable right now. Please search for a place instead.',
        3: 'Finding your location took too long. Please try again or search instead.',
      };
      dom.locateMsg.textContent = messages[err.code] ?? 'Could not get your location. Please search instead.';
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 },
  );
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */
function wire() {
  dom.input.addEventListener('input', () => {
    clearTimeout(combo.timer);
    const q = dom.input.value.trim();
    if (q.length < 2) {
      combo.controller?.abort();
      combo.options = [];
      closeList();
      return;
    }
    combo.timer = setTimeout(() => runSearch(q), 250);
  });

  dom.input.addEventListener('keydown', (e) => {
    const n = combo.options.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (n) setActive(combo.active < n - 1 ? combo.active + 1 : 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) setActive(combo.active > 0 ? combo.active - 1 : n - 1);
    } else if (e.key === 'Escape') {
      if (!dom.results.hidden) { e.preventDefault(); closeList(); } else { dom.input.value = ''; }
    } else if (e.key === 'Home' || e.key === 'End') {
      if (!dom.results.hidden && n) { e.preventDefault(); setActive(e.key === 'Home' ? 0 : n - 1); }
    }
  });

  dom.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = dom.input.value.trim();
    if (combo.options.length && combo.lastQuery === q) {
      choose(combo.options[Math.max(0, combo.active)]);
      return;
    }
    if (q.length < 2) return;
    clearTimeout(combo.timer);
    const results = await runSearch(q);
    if (results?.length) choose(results[0]);
  });

  // mousedown keeps focus in the input so the list doesn't close first.
  dom.results.addEventListener('mousedown', (e) => e.preventDefault());
  dom.results.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-index]');
    if (li) choose(combo.options[Number(li.dataset.index)]);
  });
  dom.input.addEventListener('blur', () => setTimeout(closeList, 150));
  dom.input.addEventListener('focus', () => { if (combo.options.length) renderOptions(); });

  dom.locateBtn.addEventListener('click', locate);
  dom.retry.addEventListener('click', () => loadPlace(state.pendingPlace ?? state.place ?? EXETER));

  dom.recentList.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-clear-recent')) {
      state.recents = state.place ? [state.place] : [];
      saveStore();
      renderRecents();
      announce('Recent places cleared.');
      return;
    }
    const place = state.recents[Number(btn.dataset.recent)];
    if (place) loadPlace(place);
  });

  document.querySelectorAll('[data-unit-temp]').forEach((b) => b.addEventListener('click', () => {
    state.units.temp = b.dataset.unitTemp;
    saveStore();
    renderUnitButtons();
    renderAll();
    announce(`Temperatures now in degrees ${state.units.temp === 'C' ? 'Celsius' : 'Fahrenheit'}.`);
  }));
  document.querySelectorAll('[data-unit-wind]').forEach((b) => b.addEventListener('click', () => {
    state.units.wind = b.dataset.unitWind;
    saveStore();
    renderUnitButtons();
    renderAll();
    announce(`Wind speeds now in ${state.units.wind === 'mph' ? 'miles per hour' : 'kilometres per hour'}.`);
  }));
  document.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => {
    state.range = Number(b.dataset.range);
    saveStore();
    if (state.data) renderHourly();
  }));
  document.querySelectorAll('[data-activity]').forEach((b) => b.addEventListener('click', () => {
    state.activity = b.dataset.activity;
    saveStore();
    if (state.data) { renderPlanner(); fillThresholdForm(); }
    announce(`Showing scores for ${ACTIVITIES[state.activity].label.toLowerCase()}.`);
  }));

  dom.thresholdForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = readThresholdForm();
    const errors = validateThresholds(next);
    dom.thresholdForm.querySelectorAll('input').forEach((input) => {
      if (Number.isNaN(next[input.name])) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    });
    if (errors.length) {
      dom.thresholdErrors.textContent = errors.join(' ');
      return;
    }
    state.thresholds[state.activity] = next;
    saveStore();
    renderPlanner();
    fillThresholdForm();
    announce('Limits updated. Scores recalculated.');
  });
  dom.thresholdReset.addEventListener('click', () => {
    state.thresholds[state.activity] = { ...DEFAULT_THRESHOLDS[state.activity] };
    saveStore();
    fillThresholdForm();
    if (state.data) renderPlanner();
    announce('Limits reset to the defaults.');
  });

  const updateOnline = () => {
    dom.offline.hidden = navigator.onLine;
    if (navigator.onLine && (state.pendingPlace || !dom.error.hidden)) {
      loadPlace(state.pendingPlace ?? state.place ?? EXETER);
    }
  };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  dom.offline.hidden = navigator.onLine;
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */
wire();
renderUnitButtons();
renderRecents();
fillThresholdForm();
loadPlace(state.recents[0] ?? EXETER);
