import axios from "axios";
import { DAILY_TEMPERATURE_FIELD, REQUEST_TIMEOUT_MS } from "./weather.js";

const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
const FIRST_ARCHIVE_YEAR = 1940;
const YEARS_TO_DISPLAY = 5;
const MAX_CACHED_ARCHIVE_DAYS = 256;
const archiveCaches = new WeakMap();
const calendarDayFormat = new Intl.DateTimeFormat("en-CA", {
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

async function fetchArchiveTemperatures(location, date, httpClient) {
  const [currentYear, month, day] = date.split("-").map(Number);
  const calendarDay = date.slice(5);
  const dates = [];

  for (let year = currentYear - 1; year >= FIRST_ARCHIVE_YEAR; year -= 1) {
    // February 29 rolls into March when the year is not a leap year.
    if (new Date(Date.UTC(year, month - 1, day)).getUTCMonth() === month - 1) {
      dates.push(`${year}-${calendarDay}`);
    }
  }
  if (dates.length === 0) return new Map();

  // Send every year as a separate one-day range in a single HTTP request.
  const dateList = dates.join(",");
  const { data } = await httpClient.get(ARCHIVE_URL, {
    timeout: REQUEST_TIMEOUT_MS,
    params: {
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: location.timezone,
      models: "era5",
      daily: DAILY_TEMPERATURE_FIELD,
      temperature_unit: "celsius",
      start_date: dateList,
      end_date: dateList,
    },
  });

  const reports = Array.isArray(data) ? data : [data];
  const temperatures = new Map();
  for (const report of reports) {
    const date = report?.daily?.time?.[0];
    const temperature = report?.daily?.[DAILY_TEMPERATURE_FIELD]?.[0];
    if (temperature === null || Number.isFinite(temperature)) {
      temperatures.set(date, temperature);
    }
  }

  if (!dates.every(date => temperatures.has(date))) {
    throw new Error("Open-Meteo returned an incomplete archive response.");
  }
  return new Map(dates.map(date => [date, temperatures.get(date)]));
}

function getArchiveTemperatures(location, date, httpClient) {
  let cache = archiveCaches.get(httpClient);
  if (!cache) {
    cache = new Map();
    archiveCaches.set(httpClient, cache);
  }

  // The full local date lets next year's lookup include the newly eligible year.
  const key = JSON.stringify([location.latitude, location.longitude, location.timezone, date]);
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  // Share the pending request and let later searches retry a failed lookup.
  const request = fetchArchiveTemperatures(location, date, httpClient).catch(error => {
    if (cache.get(key) === request) cache.delete(key);
    throw error;
  });
  cache.set(key, request);
  if (cache.size > MAX_CACHED_ARCHIVE_DAYS) {
    cache.delete(cache.keys().next().value);
  }
  return request;
}

export async function fetchHistoricalComparison(location, today, httpClient = axios) {
  const currentYear = Number(today.date.slice(0, 4));
  const calendarDay = today.date.slice(5);
  const temperatures = await getArchiveTemperatures(location, today.date, httpClient);

  let bestMatch = null;
  let smallestDifference = Infinity;
  for (const [date, temperature] of temperatures) {
    if (temperature === null) continue;

    const difference = Math.abs(temperature - today.temperature);
    // Newest dates come first. Allow for floating-point noise when comparing equal gaps.
    if (difference === 0 || difference < smallestDifference - 1e-9) {
      bestMatch = { year: Number(date.slice(0, 4)), temperature, exact: difference === 0 };
      smallestDifference = difference;
    }
    if (difference === 0) break;
  }

  const recentYears = Array.from({ length: YEARS_TO_DISPLAY }, (_, index) => {
    const year = currentYear - index - 1;
    return { year, temperature: temperatures.get(`${year}-${calendarDay}`) ?? null };
  });

  return {
    calendarDay: calendarDayFormat.format(new Date(`${today.date}T00:00:00Z`)),
    recentYears,
    bestMatch,
  };
}
