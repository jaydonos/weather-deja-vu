# Weather Déjà Vu

Ever step outside and think, “Wait, when was it last *this* warm?” Or wonder how long it’s been since you needed that jacket? Weather Déjà Vu looks back through your local weather history to find the last day with a temperature like today’s. Turns out that “I swear it felt like this recently” feeling has a date.

## How it works

1. Type at least two characters of a city name and choose a suggestion. You can
   also use the arrow keys and Enter to select a city.
2. The dashboard shows the current temperature, feels-like temperature, humidity,
   wind, and precipitation. Use Settings to switch between Celsius and Fahrenheit.
   The browser remembers your preference.
3. In **On this day**, see the historical match and chart the daily averages for
   the previous three, four, or five years. The warmest and coldest readings update
   with the selected range. Open the date button for today's forecast daily
   average and the full five-year table.

The match compares today's forecast daily average with historical daily averages
for the same calendar date in the selected city's time zone. The app checks the
Open-Meteo ERA5 archive back to 1940 and shows the most recent exact match. If no
year matches exactly, it shows the closest average, favoring the more recent year
when two years are equally close. The table marks missing dates, including
February 29 in non-leap years, as unavailable. Current conditions still appear
if the historical comparison cannot load.

## Run locally

The project was tested with Node.js 24. If Homebrew's Node fails with a `libllhttp`
error and you have Node 24 installed through nvm, run `nvm use 24` first.

```sh
npm install
npm start
```

Open <http://localhost:3000>. Set `PORT` to use a different port. Live city
lookups and weather data require internet access to Open-Meteo.

## Project structure

The browser gets city suggestions directly from Open-Meteo Geocoding. Once you
choose a city, it submits a form to `POST /weather`. Express fetches the current
conditions and today's forecast average, then looks up the historical comparison
and renders the dashboard with EJS.

- `index.js` starts the server, and `src/app.js` defines the routes and validates
  selected locations.
- `src/weather.js` fetches and normalizes the forecast, and
  `src/historical-weather.js` fetches archive data and selects the match.
- `views/` holds the page templates and shared partials. `public/` holds the
  browser scripts, styles, and SVG assets.

## Inspect the current-weather API

`POST /api/weather` returns current conditions as JSON. Send the six location
fields shown below. Coordinates must be numbers, `timezone` must be a valid time
zone, and `admin1` may be an empty string.

```sh
curl -i http://localhost:3000/api/weather \
  -H 'Content-Type: application/json' \
  --data '{"name":"Calgary","admin1":"Alberta","country":"Canada","latitude":51.05011,"longitude":-114.08529,"timezone":"America/Edmonton"}'
```

A successful response contains three objects.

- `location` contains the city's name, administrative area, country, coordinates,
  and time zone.
- `current` contains `observedAt`, `temperature`, `apparentTemperature`,
  `relativeHumidity`, `precipitation`, `windSpeed`, `weatherCode`, `condition`,
  and `isDay`.
- `units` contains the measurement units in Celsius, percent, millimetres, and km/h.

The server translates the provider's weather code into a readable condition.
`observedAt` is the local timestamp Open-Meteo provides for the selected city's
time zone. Server requests to Open-Meteo have a 10-second timeout. The JSON route
returns an error if essential current-weather data is missing.

| HTTP status | Meaning | Response |
| --- | --- | --- |
| `200` | Current weather is available | `{ "location": {...}, "current": {...}, "units": {...} }` |
| `400` | Invalid location or malformed JSON | `{ "error": "Please try again.", "details": [...] }` |
| `413` | Request exceeds 10 KB | `{ "error": "Please try again.", "details": [...] }` |
| `415` | Request is not JSON | `{ "error": "Please try again.", "details": [...] }` |
| `502` | Weather provider failed, timed out, or returned incomplete data | `{ "error": "Please try again." }` |

To check validation offline, send an incomplete location to the local server.

```sh
curl -i http://localhost:3000/api/weather \
  -H 'Content-Type: application/json' \
  --data '{"name":"Calgary"}'
```

The browser's `POST /weather` route accepts the same fields as a URL-encoded
form. If the location is invalid or the current-weather request fails, the
route renders the search page with “Please try again.”

## Verify

```sh
npm test
```

Tests cover location validation, JSON and HTML routes, weather normalization,
historical matching, and the fallback when the archive is unavailable. They run
in memory with simulated provider responses and require no live network access.
