# Weather & Activity Planner

A fast, accessible weather app that also answers the question I actually ask the forecast: **"Is it a good time to go for a run, or for an open-water swim?"** Rather than giving a black-box verdict, it scores the next 12 hours with simple rules that I can see and change, and it shows exactly why each hour got its score.

**Live demo:** https://ob426.github.io/weather-app/

![Screenshot of the app showing the forecast for Exeter, an hourly temperature and rain chart, the run and swim planner, and a 7-day forecast](docs/screenshot.png)

It's built with plain HTML, CSS and JavaScript: no frameworks, no build step, no dependencies and no API key.

## Features

- **Place search with autocomplete.** Suggestions come from the Open-Meteo geocoding API as you type. It defaults to Exeter, UK, and is fully keyboard-usable (arrow keys, Home/End, Enter, Escape).
- **Use my location.** This uses the browser's geolocation API. If permission is declined or unavailable, the app explains that calmly and you can carry on searching.
- **Current conditions:** temperature, "feels like", wind and gusts with compass direction, humidity, rain chance, UV index with its WHO category, sunrise and sunset.
- **Hourly chart (24 or 48 hours).** I drew this by hand in SVG: a temperature line over chance-of-rain bars, day dividers at midnight and a hover/tap read-out. The same data is also available as a table for screen-reader users.
- **7-day forecast** with a range bar that puts each day's low and high on a shared weekly scale.
- **"Is it a good time to…?" planner** for an outdoor run or an open-water swim (more on this below).
- **°C/°F and mph/km/h toggles.** Units are converted only for display, so switching never needs another request.
- **Remembers you.** Recent places, units and personal limits are saved in `localStorage` on your own device.
- **Proper states.** There's a loading skeleton, a clear "no matches" message, an offline banner, and helpful errors for timeouts, network failures and API errors, with a retry button. If a new place fails to load, the previous forecast stays visible.
- **Accessible and responsive.** I used semantic landmarks, a skip link, the ARIA 1.2 combobox pattern, `aria-live` announcements for loads and changes, visible focus styles, generous touch targets, light and dark themes via `prefers-color-scheme`, and reduced motion when requested.

## The activity planner

Each hour starts at **100** and loses points for each limit it breaks. These are the default limits:

| Rule | Run | Open-water swim |
| --- | --- | --- |
| "Feels like" temperature | 5–18 °C (−4 per °C below, −5 per °C above) | 14–30 °C (−5 per °C below) |
| Sustained wind | ≤ 30 km/h (−10 near the limit, −20 or more above) | ≤ 20 km/h (choppy water) |
| Chance of rain | ≤ 40% (−8 for possible showers, −20 or more above) | ≤ 50% |
| UV index | ≤ 6 | ≤ 6 |
| Thunderstorm forecast | −50 | −80 |
| Freezing rain | −30 | −30 |
| Fog | – | −25 (visibility) |
| After dark | −10 (wear lights) | −30 (hard to be seen) |

A score of 75 or more is **Good**, 50–74 is **Fair** and below 50 is **Poor**. Select any hour to see each deduction and the sum, for example "100 − 34 = 66 → Fair". You can change the limits under **Adjust my limits**, and they're saved for each activity.

The app does **not** say that conditions are safe. It works from a general forecast and can't see water temperature, currents, tides, water quality or how you feel on the day. That's why a caution note sits next to the scores.

## Design decisions

- **Explainable over clever.** I could have trained a model or hidden a weighted formula, but for a decision about your own body it matters more that you can see *why* an hour scores 66, disagree with it, and change the rule. Every deduction carries a plain-English reason, and the biggest one is listed first.
- **Human judgement stays in charge.** The planner suggests and explains; it never instructs. Thunder and darkness push the score down hard rather than hiding hours, so you still see the whole picture.
- **No API key, nothing to leak.** Open-Meteo is free for non-commercial use, needs no key and allows browser requests (CORS). That means the app can be hosted as static files on GitHub Pages with no backend and no secrets in the repository.
- **One request per place.** The current, hourly and daily data come back in a single call, always in metric. Unit switching and threshold changes re-render from memory.
- **Local time without time-zone bugs.** I request `timezone=auto` and compare Open-Meteo's local ISO strings directly instead of turning them into browser `Date` objects. That way someone in London looking at Sydney sees Sydney's hours.
- **Separation of concerns.** Pure logic (conversion, weather codes, scoring, chart maths) lives in `js/logic.js` and is unit-tested. Network code lives in `js/api.js`, and the DOM code in `js/app.js` and `js/chart.js`.

## Data and credit

Weather data by [Open-Meteo.com](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Place search uses the [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api), which is based on GeoNames data. Weather codes follow the WMO code table used by Open-Meteo.

## Run it locally

ES modules need to be served over HTTP rather than opened as a file:

```bash
git clone https://github.com/ob426/weather-app.git
cd weather-app
python3 -m http.server 8000
```

Then open http://localhost:8000/.

## Tests

Open **http://localhost:8000/tests.html** (or [the live version](https://ob426.github.io/weather-app/tests.html)). It's a tiny dependency-free test runner that I wrote for this project. It runs 71 assertions against `js/logic.js` and the request builder in `js/api.js`, and shows a pass/fail list in the page. The tests cover:

- unit conversions and formatting, including round-trips and never printing "−0°"
- weather-code labels, day and night icons, and unknown codes
- current-hour detection and time-zone-safe day names
- every scoring rule for running and swimming, the score floor and custom thresholds
- the best-window search, threshold validation and the recent-places list
- chart axis maths, and the Open-Meteo request format (including that there is no API key)

## Project structure

```
weather-app/
├── index.html        # App markup (semantic, accessible)
├── tests.html        # In-browser unit test page
├── css/
│   └── styles.css    # Layout, light/dark themes, responsive rules
├── js/
│   ├── app.js        # UI state, rendering, events, autocomplete, storage
│   ├── api.js        # Open-Meteo geocoding and forecast calls, error types
│   ├── chart.js      # Hand-drawn SVG hourly chart
│   ├── logic.js      # Pure functions: units, weather codes, scoring, maths
│   └── tests.js      # Test runner and test cases
├── docs/
│   └── screenshot.png
├── LICENSE
└── README.md
```

## Next steps

- Add **sea and lake temperatures** from the Open-Meteo Marine API so the swim score can use water temperature, not just air.
- Reverse geocoding, so "Use my location" shows a town name instead of coordinates.
- A "best 45-minute window" option, plus more activities (cycling, walking), each with its own rules.
- An offline-first service worker that caches the last forecast.
- Automated browser tests (for example Playwright) running in GitHub Actions alongside the unit tests.

## Licence

[MIT](LICENSE) © 2026 Olivia Bevan
