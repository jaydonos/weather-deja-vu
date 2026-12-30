import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchHistoricalComparison } from "../src/historical-weather.js";

const location = { latitude: 53.55, longitude: -113.49, timezone: "America/Edmonton" };
const today = { date: "2026-11-05", temperature: 8 };

function archiveClient(temperatures, requests = []) {
  return {
    async get(url, { params }) {
      assert.equal(url, "https://archive-api.open-meteo.com/v1/archive");
      assert.equal(params.models, "era5");
      assert.equal(params.daily, "temperature_2m_mean");
      assert.equal(params.start_date, params.end_date);
      requests.push(params);
      const dates = params.start_date.split(",");
      const reports = dates.map(date => ({
        daily: { time: [date], temperature_2m_mean: [temperatures[date] ?? null] },
      }));
      return { data: reports.length === 1 ? reports[0] : reports.reverse() };
    },
  };
}

test("compares the same local date across the archive and prefers the newest exact match", async () => {
  const requests = [];
  const result = await fetchHistoricalComparison(location, today, archiveClient({
    "2025-11-05": 7.9,
    "2024-11-05": 0,
    "1981-11-05": 8,
    "1940-11-05": 8,
  }, requests));

  assert.equal(result.calendarDay, "November 5");
  assert.deepEqual(result.bestMatch, { year: 1981, temperature: 8, exact: true });
  assert.deepEqual(result.recentYears, [
    { year: 2025, temperature: 7.9 },
    { year: 2024, temperature: 0 },
    { year: 2023, temperature: null },
    { year: 2022, temperature: null },
    { year: 2021, temperature: null },
  ]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].timezone, location.timezone);
  assert.deepEqual(
    requests[0].start_date.split(","),
    Array.from({ length: 86 }, (_, i) => `${2025 - i}-11-05`),
  );
});

test("uses the smallest temperature gap and prefers the newest year when gaps tie", async () => {
  const result = await fetchHistoricalComparison(location, today, archiveClient({
    "2025-11-05": 9,
    "1981-11-05": 8.2,
    "1940-11-05": 7.8,
  }));

  assert.deepEqual(result.bestMatch, { year: 1981, temperature: 8.2, exact: false });

  const closerOlderYear = await fetchHistoricalComparison(location, today, archiveClient({
    "2025-11-05": 8.5,
    "1940-11-05": 7.8,
  }));
  assert.deepEqual(closerOlderYear.bestMatch, { year: 1940, temperature: 7.8, exact: false });
});

test("compares February 29 only in leap years and lists the previous five calendar years", async () => {
  const requests = [];
  const result = await fetchHistoricalComparison(
    location,
    { date: "2028-02-29", temperature: -5 },
    archiveClient({ "2024-02-29": -5 }, requests),
  );

  assert.ok(requests[0].start_date.split(",").every(date => Number(date.slice(0, 4)) % 4 === 0));
  assert.deepEqual(result.bestMatch, { year: 2024, temperature: -5, exact: true });
  assert.deepEqual(result.recentYears, [
    { year: 2027, temperature: null },
    { year: 2026, temperature: null },
    { year: 2025, temperature: null },
    { year: 2024, temperature: -5 },
    { year: 2023, temperature: null },
  ]);
});

test("reuses pending and completed archive requests with different forecast averages", async () => {
  const requests = [];
  const client = archiveClient({ "2025-11-05": 8, "2024-11-05": 3 }, requests);
  const coolerDay = { ...today, temperature: 3 };
  const [first, concurrent] = await Promise.all([
    fetchHistoricalComparison(location, today, client),
    fetchHistoricalComparison(location, coolerDay, client),
  ]);
  const repeated = await fetchHistoricalComparison(location, coolerDay, client);

  assert.equal(requests.length, 1);
  assert.deepEqual(first.bestMatch, { year: 2025, temperature: 8, exact: true });
  assert.deepEqual(concurrent.bestMatch, { year: 2024, temperature: 3, exact: true });
  assert.deepEqual(repeated, concurrent);
});

test("fetches a separate archive for each coordinate, time zone, and local date", async () => {
  const requests = [];
  const client = archiveClient({}, requests);

  await fetchHistoricalComparison(location, today, client);
  await fetchHistoricalComparison({ ...location, latitude: 54 }, today, client);
  await fetchHistoricalComparison({ ...location, longitude: -114 }, today, client);
  await fetchHistoricalComparison({ ...location, timezone: "UTC" }, today, client);
  await fetchHistoricalComparison(location, { ...today, date: "2026-11-06" }, client);
  await fetchHistoricalComparison(location, { ...today, date: "2027-11-05" }, client);

  assert.deepEqual(requests.map(({ latitude, longitude, timezone, start_date }) => (
    [latitude, longitude, timezone, start_date.split(",")[0]]
  )), [
    [53.55, -113.49, "America/Edmonton", "2025-11-05"],
    [54, -113.49, "America/Edmonton", "2025-11-05"],
    [53.55, -114, "America/Edmonton", "2025-11-05"],
    [53.55, -113.49, "UTC", "2025-11-05"],
    [53.55, -113.49, "America/Edmonton", "2025-11-06"],
    [53.55, -113.49, "America/Edmonton", "2026-11-05"],
  ]);
});

test("rejects incomplete archive data and retries the next search", async () => {
  const validClient = archiveClient({ "2025-11-05": 8 });
  let attempts = 0;
  const client = {
    async get(...args) {
      attempts += 1;
      return attempts === 1 ? { data: [] } : validClient.get(...args);
    },
  };

  await assert.rejects(
    fetchHistoricalComparison(location, today, client),
    /incomplete archive response/,
  );
  const result = await fetchHistoricalComparison(location, today, client);
  assert.equal(attempts, 2);
  assert.deepEqual(result.bestMatch, { year: 2025, temperature: 8, exact: true });
});
