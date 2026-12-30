import axios from "axios";

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const REQUEST_TIMEOUT_MS = 10_000;
export const DAILY_TEMPERATURE_FIELD = "temperature_2m_mean";
const MEASUREMENT_FIELDS = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "precipitation",
  "wind_speed_10m",
];

// Wanted weather fields
export const CURRENT_WEATHER_FIELDS = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "precipitation",
  "wind_speed_10m",
  "weather_code",
  "is_day",
];

// Open-Meteo condition identifier mapping
const WEATHER_CONDITIONS = new Map([
  [0, "Clear sky"],
  [1, "Mainly clear"],
  [2, "Partly cloudy"],
  [3, "Overcast"],
  [45, "Fog"],
  [48, "Depositing rime fog"],
  [51, "Light drizzle"],
  [53, "Moderate drizzle"],
  [55, "Dense drizzle"],
  [56, "Light freezing drizzle"],
  [57, "Dense freezing drizzle"],
  [61, "Slight rain"],
  [63, "Moderate rain"],
  [65, "Heavy rain"],
  [66, "Light freezing rain"],
  [67, "Heavy freezing rain"],
  [71, "Slight snowfall"],
  [73, "Moderate snowfall"],
  [75, "Heavy snowfall"],
  [77, "Snow grains"],
  [80, "Slight rain showers"],
  [81, "Moderate rain showers"],
  [82, "Violent rain showers"],
  [85, "Slight snow showers"],
  [86, "Heavy snow showers"],
  [95, "Thunderstorm"],
  [96, "Thunderstorm with slight hail"],
  [99, "Thunderstorm with heavy hail"],
]);

//Convert weather code to word description
export function describeWeatherCode(code) {
  return WEATHER_CONDITIONS.get(code) ?? "Unknown weather condition";
}

export async function fetchCurrentWeather(
  location,
  httpClient = axios,
  { includeDailyAverage = false } = {},
) {
  // Axios extracts the response data; a timeout prevents indefinite waiting.
  const { data } = await httpClient.get(FORECAST_URL, {
    timeout: REQUEST_TIMEOUT_MS,
    params: {
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: location.timezone,
      current: CURRENT_WEATHER_FIELDS.join(","),
      temperature_unit: "celsius",
      wind_speed_unit: "kmh",
      precipitation_unit: "mm",
      ...(includeDailyAverage && { daily: DAILY_TEMPERATURE_FIELD, forecast_days: 1 }),
    },
  });

  const current = data?.current;
  const units = data?.current_units;
  if (
    !current || !units ||
    typeof current.time !== "string" || current.time.trim() === "" ||
    !CURRENT_WEATHER_FIELDS.every((field) => Number.isFinite(current[field])) ||
    !Number.isInteger(current.weather_code) ||
    ![0, 1].includes(current.is_day) ||
    !MEASUREMENT_FIELDS.every((field) =>
      typeof units[field] === "string" && units[field].trim() !== ""
    )
  ) {
    throw new Error("Open-Meteo returned an incomplete current-weather response.");
  }

  const weather = {
    location: {
      name: location.name,
      admin1: location.admin1,
      country: location.country,
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: location.timezone,
    },
    current: {
      observedAt: data.current.time,
      temperature: data.current.temperature_2m,
      apparentTemperature: data.current.apparent_temperature,
      relativeHumidity: data.current.relative_humidity_2m,
      precipitation: data.current.precipitation,
      windSpeed: data.current.wind_speed_10m,
      weatherCode: data.current.weather_code,
      condition: describeWeatherCode(data.current.weather_code),
      isDay: data.current.is_day === 1,
    },
    units: {
      temperature: data.current_units.temperature_2m,
      apparentTemperature: data.current_units.apparent_temperature,
      relativeHumidity: data.current_units.relative_humidity_2m,
      precipitation: data.current_units.precipitation,
      windSpeed: data.current_units.wind_speed_10m,
    },
  };

  if (includeDailyAverage) {
    const date = current.time.slice(0, 10);
    const daily = data.daily;
    const temperature = daily?.time?.[0] === date
      ? daily[DAILY_TEMPERATURE_FIELD]?.[0]
      : null;

    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(temperature)) {
      weather.dailyAverage = { date, temperature };
    }
  }

  return weather;
}
