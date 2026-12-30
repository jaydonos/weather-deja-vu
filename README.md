# weather-deja-vu

Search for a city and select a suggestion to see current conditions and daily
average temperatures for the same local date in the previous five years.
Use the date button to view today's forecast average, the historical match,
and the full table. The chart can show three, four, or five years.

Page templates are in `views/`, with shared components in `views/partials/`.
Styles live in `public/styles/` and SVG assets in `public/images/`.

## Run locally

```sh
npm install
npm start
```

Open <http://localhost:3000>. If your default Node installation fails with a
Homebrew `libllhttp` error, select the installed Node 24 runtime with `nvm use 24`
before running the commands.

## Inspect the backend response

Send a selected city's six location fields as JSON. Coordinates must be numbers,
and `timezone` must be a valid time zone. `admin1` may be an empty string.

```sh
curl -i http://localhost:3000/api/weather \
  -H 'Content-Type: application/json' \
  --data '{"name":"Calgary","admin1":"Alberta","country":"Canada","latitude":51.05011,"longitude":-114.08529,"timezone":"America/Edmonton"}'
```

A successful response has these three objects:

- `location`: the selected city's name, administrative area, country, coordinates,
  and time zone.
- `current`: `observedAt`, `temperature`, `apparentTemperature`, `relativeHumidity`,
  `precipitation`, `windSpeed`, `weatherCode`, `condition`, and `isDay`.
- `units`: units for the five measurements, using Celsius, %, mm, and km/h.

The server requests only the selected current conditions from
[Open-Meteo](https://open-meteo.com/en/docs) and translates its weather code into a
readable condition. `observedAt` is the provider's local timestamp for the selected
time zone. Requests time out after 10 seconds; the server rejects incomplete
measurement data instead of returning a partial success response.

| HTTP status | Meaning | Response |
| --- | --- | --- |
| `200` | Current weather is available | `{ "location": {...}, "current": {...}, "units": {...} }` |
| `400` | Invalid location or malformed JSON | `{ "error": "Please try again.", "details": [...] }` |
| `413` | Request exceeds 10 KB | `{ "error": "Please try again.", "details": [...] }` |
| `415` | Request is not JSON | `{ "error": "Please try again.", "details": [...] }` |
| `502` | Weather provider failed, timed out, or returned incomplete data | `{ "error": "Please try again." }` |

For example, this checks validation without needing access to Open-Meteo:

```sh
curl -i http://localhost:3000/api/weather \
  -H 'Content-Type: application/json' \
  --data '{"name":"Calgary"}'
```

`POST /weather` accepts the same six fields as a URL-encoded form and renders the
existing weather page. It returns a fresh search page with the retry message on
validation or provider errors. Both routes share the same weather service.

## Verify

```sh
npm test
```

Tests exercise request parsing, validation, JSON and HTML responses, and weather
normalization with injected provider responses. They run in memory without a
listening port or live network access. A real successful weather request still
requires internet access to Open-Meteo.
