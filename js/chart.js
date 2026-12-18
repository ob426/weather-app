/**
 * Hand-drawn SVG chart: temperature line over chance-of-rain bars.
 * No libraries; the maths lives in logic.js so it can be tested.
 */
import {
  niceRange, linearScale, toDisplayTemp, roundClean, hourLabel, dayName,
  describeWeather, formatTemp, formatWind,
} from './logic.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * Render the hourly chart into `container`.
 * @param {HTMLElement} container
 * @param {Array} hours   rows from hourlyRows()
 * @param {{temp:'C'|'F', wind:'kmh'|'mph'}} units
 */
export function renderHourlyChart(container, hours, units) {
  container.replaceChildren();
  if (!hours.length) return;

  const W = 900;
  const H = 260;
  const pad = { top: 34, right: 40, bottom: 34, left: 40 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;

  const temps = hours.map((h) => toDisplayTemp(h.temp, units.temp));
  const step = units.temp === 'F' ? 10 : 5;
  const { min, max } = niceRange(temps, step);
  const x = linearScale(0, hours.length - 1, pad.left, pad.left + innerW);
  const yT = linearScale(min, max, pad.top + innerH, pad.top);
  const yR = linearScale(0, 100, pad.top + innerH, pad.top);
  const slot = innerW / Math.max(1, hours.length - 1);

  const hi = Math.max(...temps);
  const lo = Math.min(...temps);
  const maxRain = Math.max(...hours.map((h) => h.precipProb ?? 0));
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': `Hourly chart for the next ${hours.length} hours. Temperature between ${roundClean(lo)}° and ${roundClean(hi)}°${units.temp}; highest chance of rain ${Math.round(maxRain)}%. A full table is available below the chart.`,
  });

  // Gridlines and left (temperature) axis.
  const grid = el('g', { class: 'grid' }, svg);
  const axis = el('g', { class: 'axis' }, svg);
  for (let v = min; v <= max; v += step) {
    el('line', { x1: pad.left, x2: pad.left + innerW, y1: yT(v), y2: yT(v) }, grid);
    el('text', { x: pad.left - 8, y: yT(v) + 4, 'text-anchor': 'end' }, axis).textContent = `${v}°`;
  }
  // Right (rain %) axis.
  for (const p of [0, 50, 100]) {
    el('text', { x: pad.left + innerW + 8, y: yR(p) + 4, 'text-anchor': 'start' }, axis).textContent = `${p}%`;
  }

  // Rain bars.
  const bars = el('g', {}, svg);
  const barW = Math.max(2, slot * 0.6);
  hours.forEach((h, i) => {
    const p = h.precipProb ?? 0;
    if (p <= 0) return;
    el('rect', {
      class: 'rain-bar', x: x(i) - barW / 2, y: yR(p), width: barW, height: yR(0) - yR(p), rx: 2,
    }, bars);
  });

  // Midnight dividers with day names.
  hours.forEach((h, i) => {
    if (i > 0 && hourLabel(h.time) === '00:00') {
      el('line', { class: 'day-divider', x1: x(i), x2: x(i), y1: pad.top - 18, y2: pad.top + innerH }, svg);
      el('text', { class: 'day-label', x: x(i) + 4, y: pad.top - 8 }, svg).textContent = dayName(h.time, { long: true });
    }
  });

  // Temperature area + line.
  const pts = temps.map((t, i) => `${x(i).toFixed(1)},${yT(t).toFixed(1)}`);
  el('path', {
    class: 'temp-area',
    d: `M${x(0)},${yT(min)} L${pts.join(' L')} L${x(hours.length - 1)},${yT(min)} Z`,
  }, svg);
  el('path', { class: 'temp-line', d: `M${pts.join(' L')}` }, svg);

  // Hour labels along the bottom and a temperature label every few hours.
  const every = hours.length > 30 ? 6 : 3;
  hours.forEach((h, i) => {
    if (i % every !== 0) return;
    el('text', { x: x(i), y: H - 12, 'text-anchor': 'middle' }, axis).textContent = i === 0 ? 'Now' : hourLabel(h.time);
    el('text', { class: 'temp-label', x: x(i), y: yT(temps[i]) - 9, 'text-anchor': 'middle' }, svg)
      .textContent = `${roundClean(temps[i])}°`;
  });

  // Hover / touch read-out.
  const hoverLine = el('line', { class: 'hover-line', y1: pad.top, y2: pad.top + innerH, visibility: 'hidden' }, svg);
  const hoverDot = el('circle', { class: 'hover-dot', r: 5, visibility: 'hidden' }, svg);
  const hit = el('rect', { x: pad.left - slot / 2, y: 0, width: innerW + slot, height: H, fill: 'transparent' }, svg);
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;

  const show = (evt) => {
    const rect = svg.getBoundingClientRect();
    const scale = W / rect.width;
    const sx = (evt.clientX - rect.left) * scale;
    const i = Math.max(0, Math.min(hours.length - 1, Math.round((sx - pad.left) / slot)));
    const h = hours[i];
    hoverLine.setAttribute('x1', x(i));
    hoverLine.setAttribute('x2', x(i));
    hoverLine.setAttribute('visibility', 'visible');
    hoverDot.setAttribute('cx', x(i));
    hoverDot.setAttribute('cy', yT(temps[i]));
    hoverDot.setAttribute('visibility', 'visible');
    const desc = describeWeather(h.code, h.isDay);
    tip.innerHTML = '';
    const title = document.createElement('strong');
    title.textContent = `${dayName(h.time)} ${hourLabel(h.time)} · ${desc.icon} ${desc.label}`;
    const body = document.createElement('span');
    body.textContent = `${formatTemp(h.temp, units.temp)} · ${Math.round(h.precipProb ?? 0)}% rain · ${formatWind(h.wind, units.wind)}`;
    tip.append(title, body);
    tip.hidden = false;
    const cRect = container.getBoundingClientRect();
    const left = rect.left - cRect.left + container.scrollLeft + x(i) / scale;
    const top = rect.top - cRect.top + yT(temps[i]) / scale;
    tip.style.left = `${Math.max(80, Math.min(container.scrollWidth - 80, left))}px`;
    tip.style.top = `${Math.max(56, top)}px`;
  };
  const hide = () => {
    hoverLine.setAttribute('visibility', 'hidden');
    hoverDot.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  };
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', hide);

  container.append(svg, tip);
}
