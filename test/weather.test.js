import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import {
  createApp,
  parseLocationForm,
  validateLocation,
} from "../src/app.js";
import {
  CURRENT_WEATHER_FIELDS,
  describeWeatherCode,
  fetchCurrentWeather,
} from "../src/weather.js";

const validLocation = {
  name: "Calgary",
  admin1: "Alberta",
  country: "Canada",
  latitude: 51.05011,
  longitude: -114.08529,
  timezone: "America/Edmonton",
};

// Exercise Express body parsers, routes, and rendering without binding a port.
function requestApp(app, path, { method = "GET", headers = {}, body = "" } = {}) {
  return new Promise((resolve, reject) => {
    const payload = String(body);
    const socket = new Duplex({
      read() {},
      write(chunk, encoding, callback) { callback(); },
    });
    const request = new IncomingMessage(socket);
    request.method = method;
    request.url = path;
    request.httpVersion = "1.1";
    request.httpVersionMajor = 1;
    request.httpVersionMinor = 1;
    request.complete = true;
    request.headers = {
      host: "localhost",
      ...headers,
      "content-length": String(Buffer.byteLength(payload)),
    };

    const response = new ServerResponse(request);
    response.assignSocket(socket);
    const chunks = [];
    for (const methodName of ["write", "end"]) {
      const original = response[methodName].bind(response);
      response[methodName] = (chunk, ...args) => {
        if (chunk) chunks.push(Buffer.from(chunk));
        return original(chunk, ...args);
      };
    }
    request.on("error", reject);
    response.on("error", reject);
    response.on("finish", () => {
      const result = Buffer.concat(chunks).toString();
      resolve({
        status: response.statusCode,
        headers: response.getHeaders(),
        text: async () => result,
        json: async () => JSON.parse(result),
      });
      socket.destroy();
    });

    app(request, response);
    if (payload) request.push(Buffer.from(payload));
    request.push(null);
  });
}

describe("validateLocation", () => {
  it("accepts the selected six-field location payload", () => {
    assert.deepEqual(validateLocation(validLocation), []);
  });

  it("reports invalid coordinates and missing text fields", () => {
    const errors = validateLocation({
      ...validLocation,
      name: "",
      latitude: 91,
      longitude: Number.NaN,
    });

    assert.deepEqual(errors, [
      "name must be a non-empty string.",
      "latitude must be a number between -90 and 90.",
      "longitude must be a number between -180 and 180.",
    ]);
  });

  it("parses trimmed form text and numeric coordinate strings", () => {
    assert.deepEqual(
      parseLocationForm({
        name: "  Calgary ",
        admin1: " Alberta ",
        country: " Canada ",
        latitude: "51.05011",
        longitude: "-114.08529",
        timezone: " America/Edmonton ",
      }),
      validLocation,
    );
  });
});

describe("weather processing", () => {
  it("translates known and unknown WMO weather codes", () => {
    assert.equal(describeWeatherCode(0), "Clear sky");
    assert.equal(describeWeatherCode(73), "Moderate snowfall");
    assert.equal(describeWeatherCode(-1), "Unknown weather condition");
  });

  it("requests only the chosen fields and returns normalized data", async () => {
    const fakeClient = {
      async get(url, config) {
        assert.equal(url, "https://api.open-meteo.com/v1/forecast");
        assert.equal(config.timeout, 10_000);
        assert.deepEqual(config.params, {
          latitude: validLocation.latitude,
          longitude: validLocation.longitude,
          timezone: validLocation.timezone,
          current: CURRENT_WEATHER_FIELDS.join(","),
          temperature_unit: "celsius",
          wind_speed_unit: "kmh",
          precipitation_unit: "mm",
        });

        return {
          data: {
            current: {
              time: "2026-11-03T12:00",
              temperature_2m: 4.2,
              apparent_temperature: 1.1,
              relative_humidity_2m: 71,
              precipitation: 0.2,
              wind_speed_10m: 18.4,
              weather_code: 61,
              is_day: 1,
            },
            current_units: {
              temperature_2m: "°C",
              apparent_temperature: "°C",
              relative_humidity_2m: "%",
              precipitation: "mm",
              wind_speed_10m: "km/h",
            },
          },
        };
      },
    };

    const result = await fetchCurrentWeather(validLocation, fakeClient);

    assert.deepEqual(result, {
      location: validLocation,
      current: {
        observedAt: "2026-11-03T12:00",
        temperature: 4.2,
        apparentTemperature: 1.1,
        relativeHumidity: 71,
        precipitation: 0.2,
        windSpeed: 18.4,
        weatherCode: 61,
        condition: "Slight rain",
        isDay: true,
      },
      units: {
        temperature: "°C",
        apparentTemperature: "°C",
        relativeHumidity: "%",
        precipitation: "mm",
        windSpeed: "km/h",
      },
    });
  });

  it("rejects missing, null, or invalid weather measurements and units", async () => {
    const complete = {
      current: {
        time: "2026-11-13T12:00",
        temperature_2m: 0,
        apparent_temperature: -2,
        relative_humidity_2m: 60,
        precipitation: 0,
        wind_speed_10m: 5,
        weather_code: 0,
        is_day: 0,
      },
      current_units: {
        temperature_2m: "°C",
        apparent_temperature: "°C",
        relative_humidity_2m: "%",
        precipitation: "mm",
        wind_speed_10m: "km/h",
      },
    };
    const client = (data) => ({ get: async () => ({ data }) });
    const snapshot = await fetchCurrentWeather(validLocation, client(complete));
    assert.equal(snapshot.current.temperature, 0);
    assert.equal(snapshot.current.isDay, false);

    const dailyClient = {
      async get(url, { params }) {
        assert.equal(params.daily, "temperature_2m_mean");
        assert.equal(params.forecast_days, 1);
        return {
          data: {
            ...complete,
            daily: { time: ["2026-11-13"], temperature_2m_mean: [0] },
          },
        };
      },
    };
    const forecast = await fetchCurrentWeather(validLocation, dailyClient, { includeDailyAverage: true });
    assert.deepEqual(forecast.dailyAverage, { date: "2026-11-13", temperature: 0 });

    for (const data of [
      null,
      {},
      { ...complete, current: {} },
      { ...complete, current: { ...complete.current, temperature_2m: null } },
      { ...complete, current: { ...complete.current, wind_speed_10m: "5" } },
      { ...complete, current: { ...complete.current, is_day: 2 } },
      { ...complete, current_units: { ...complete.current_units, precipitation: "" } },
    ]) {
      await assert.rejects(
        fetchCurrentWeather(validLocation, client(data)),
        /incomplete current-weather response/,
      );
    }
  });
});

describe("GET /", () => {
  it("renders an empty city combobox with an accessible suggestion list", async () => {
    const response = await requestApp(createApp(), "/");
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.match(body, /href="\/styles\/search.css"/);
    assert.match(body, /role="combobox"[^>]*aria-controls="citySuggestions"/);
    assert.match(body, /id="citySuggestions" role="listbox"[^>]*hidden/);
    assert.match(body, /action="\/weather"/);
    assert.doesNotMatch(body, /<style>/);
  });
});

describe("POST /weather", () => {
  it("renders a fresh search page for an invalid form submission", async () => {
    const app = createApp({
      weatherService: async () => {
        throw new Error("Weather service should not be called.");
      },
    });
    const response = await requestApp(app, "/weather", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ name: "Calgary" }),
    });

    assert.equal(response.status, 400);
    const body = await response.text();
    assert.match(body, /Weather Déjà Vu/);
    assert.match(body, /Please try again\./);
  });

  it("renders the normalized weather snapshot", async () => {
    const snapshot = {
      location: validLocation,
      current: {
        observedAt: "2026-11-05T12:00",
        temperature: 6.6,
        apparentTemperature: 2.4,
        relativeHumidity: 33,
        precipitation: 0,
        windSpeed: 7.1,
        weatherCode: 0,
        condition: "Clear sky",
        isDay: true,
      },
      units: {
        temperature: "°C",
        apparentTemperature: "°C",
        relativeHumidity: "%",
        precipitation: "mm",
        windSpeed: "km/h",
      },
      dailyAverage: { date: "2026-11-05", temperature: 8 },
    };
    const app = createApp({
      weatherService: async (location, options) => {
        assert.deepEqual(location, validLocation);
        assert.deepEqual(options, { includeDailyAverage: true });
        return snapshot;
      },
      historicalService: async (location, today) => {
        assert.deepEqual(location, validLocation);
        assert.deepEqual(today, snapshot.dailyAverage);
        return {
          calendarDay: "November 5",
          recentYears: [{ year: 2025, temperature: 7.4 }, { year: 2024, temperature: null }],
          bestMatch: { year: 1981, temperature: 8.2, exact: false },
        };
      },
    });
    const response = await requestApp(app, "/weather", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(
        Object.entries(validLocation).map(([key, value]) => [key, String(value)]),
      ),
    });

    assert.equal(response.status, 200);
    const body = await response.text();
    assert.match(body, /Weather in Calgary/);
    assert.match(body, /href="\/styles\/weather.css"/);
    assert.match(body, /id="citySearch"/);
    assert.match(body, /data-celsius="6\.6"/);
    assert.match(body, /Temperature by year/);
    assert.match(body, /Warmest/);
    assert.match(body, /Coldest/);
    const chartData = body.match(/data-years="([^"]+)"/)[1];
    assert.deepEqual(JSON.parse(chartData.replaceAll("&#34;", '"').replaceAll("&quot;", '"')), [
      { year: 2025, temperature: 7.4 },
      { year: 2024, temperature: null },
    ]);
    assert.match(body, /Clear sky/);
    assert.match(body, /6\.6 °C/);
    assert.match(body, /7\.1 km\/h/);
    assert.match(body, /Today's forecast average is <strong>8 °C/);
    assert.match(body, /November 5 daily averages over the past five years/);
    assert.match(body, /<td>7\.4 °C<\/td>/);
    assert.match(body, /<td>Unavailable<\/td>/);
    assert.match(body, /closest November 5 average was <strong>8\.2 °C<\/strong> in <strong>1981/);
    const matchCard = body.match(/<section class="match panel"[^>]*>([\s\S]*?)<\/section>/)[1];
    assert.match(matchCard, /Closest match\s+<span>November 5, 1981<\/span>/);
    assert.match(matchCard, /data-celsius="8\.2">8\.2°C/);
    assert.match(matchCard, /data-difference>0\.2°C<\/span>\s+warmer/);
    assert.match(matchCard, /data-celsius="8">8°C/);

    const currentOnlyApp = createApp({
      weatherService: async () => snapshot,
      historicalService: async () => { throw new Error("Archive unavailable"); },
    });
    const currentOnlyResponse = await requestApp(currentOnlyApp, "/weather", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(validLocation),
    });
    assert.equal(currentOnlyResponse.status, 200);
    const currentOnlyBody = await currentOnlyResponse.text();
    assert.match(currentOnlyBody, /Clear sky/);
    assert.match(currentOnlyBody, /historical comparison is currently unavailable/);
    assert.doesNotMatch(currentOnlyBody, /data-years=|id="years"|id="match-heading"/);
  });

  it("renders a fresh search page when the weather provider fails", async () => {
    const app = createApp({
      weatherService: async () => {
        throw new Error("Provider unavailable");
      },
    });
    const response = await requestApp(app, "/weather", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(
        Object.entries(validLocation).map(([key, value]) => [key, String(value)]),
      ),
    });

    assert.equal(response.status, 502);
    const body = await response.text();
    assert.match(body, /Weather Déjà Vu/);
    assert.match(body, /Please try again\./);
  });
});

describe("POST /api/weather", () => {
  const jsonHeaders = { "content-type": "application/json" };

  it("returns the weather snapshot as JSON using only the six selected fields", async () => {
    const snapshot = {
      location: validLocation,
      current: {
        observedAt: "2026-11-13T12:00",
        temperature: 4.2,
        apparentTemperature: 1.1,
        relativeHumidity: 71,
        precipitation: 0,
        windSpeed: 18.4,
        weatherCode: 61,
        condition: "Slight rain",
        isDay: true,
      },
      units: {
        temperature: "°C",
        apparentTemperature: "°C",
        relativeHumidity: "%",
        precipitation: "mm",
        windSpeed: "km/h",
      },
    };
    const app = createApp({ weatherService: async (location) => {
      assert.deepEqual(location, validLocation);
      return snapshot;
    } });
    const response = await requestApp(app, "/api/weather", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ ...validLocation, name: " Calgary ", extra: "ignored" }),
    });

    assert.equal(response.status, 200);
    assert.match(response.headers["content-type"], /application\/json/);
    assert.deepEqual(await response.json(), snapshot);
  });

  it("rejects invalid locations before calling the weather service", async () => {
    let calls = 0;
    const app = createApp({ weatherService: async () => { calls += 1; } });
    for (const location of [
      {}, null, [],
      { ...validLocation, latitude: "51" },
      { ...validLocation, longitude: 181 },
      { ...validLocation, name: " " },
      { ...validLocation, timezone: "Not/A_Timezone" },
    ]) {
      const response = await requestApp(app, "/api/weather", {
        method: "POST", headers: jsonHeaders, body: JSON.stringify(location),
      });
      assert.equal(response.status, 400);
      const result = await response.json();
      assert.equal(result.error, "Please try again.");
      assert.ok(result.details.length > 0);
    }
    assert.equal(calls, 0);
  });

  it("returns JSON errors for malformed and oversized JSON", async () => {
    const app = createApp();
    for (const [body, status] of [
      ['{"name":', 400],
      [JSON.stringify({ name: "x".repeat(11_000) }), 413],
    ]) {
      const response = await requestApp(app, "/api/weather", {
        method: "POST", headers: jsonHeaders, body,
      });
      assert.equal(response.status, status);
      assert.equal((await response.json()).error, "Please try again.");
    }
  });

  it("explains that API clients must send JSON", async () => {
    const response = await requestApp(createApp(), "/api/weather", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "Calgary",
    });
    assert.equal(response.status, 415);
    assert.deepEqual(await response.json(), {
      error: "Please try again.",
      details: ["Send the location as application/json."],
    });
  });

  it("returns a retry response for provider errors, timeouts, and incomplete data", async () => {
    for (const weatherService of [
      async () => { throw new Error("Provider unavailable"); },
      async (location) => fetchCurrentWeather(location, {
        get: async () => { throw new Error("timeout of 10000ms exceeded"); },
      }),
      async (location) => fetchCurrentWeather(location, {
        get: async () => ({ data: { current: {}, current_units: {} } }),
      }),
    ]) {
      const response = await requestApp(createApp({ weatherService }), "/api/weather", {
        method: "POST", headers: jsonHeaders, body: JSON.stringify(validLocation),
      });
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: "Please try again." });
    }
  });
});
