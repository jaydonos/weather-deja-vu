import ejs from "ejs";
import express from "express";
import { fileURLToPath } from "node:url";
import { fetchCurrentWeather } from "./weather.js";
import { fetchHistoricalComparison } from "./historical-weather.js";

const REQUIRED_TEXT_FIELDS = ["name", "country", "timezone"];

// Checks that the location is an object with the required text fields.
// Returns an array of error messages, or an empty array if all checks pass.
export function validateLocation(location) {
  if (!location || typeof location !== "object" || Array.isArray(location)) {
    return ["Request body must be a location object."];
  }

  const errors = [];

  for (const field of REQUIRED_TEXT_FIELDS) {
    if (typeof location[field] !== "string" || location[field].trim() === "") {
      errors.push(`${field} must be a non-empty string.`);
    }
  }

  if (typeof location.timezone === "string" && location.timezone.trim() !== "") {
    try {
      new Intl.DateTimeFormat("en", { timeZone: location.timezone.trim() });
    } catch {
      errors.push("timezone must be a valid time zone, such as America/Edmonton.");
    }
  }

  if (typeof location.admin1 !== "string") {
    errors.push("admin1 must be a string.");
  }

  if (
    typeof location.latitude !== "number" ||
    !Number.isFinite(location.latitude) ||
    location.latitude < -90 ||
    location.latitude > 90
  ) {
    errors.push("latitude must be a number between -90 and 90.");
  }

  if (
    typeof location.longitude !== "number" ||
    !Number.isFinite(location.longitude) ||
    location.longitude < -180 ||
    location.longitude > 180
  ) {
    errors.push("longitude must be a number between -180 and 180.");
  }

  return errors;
}

function parseCoordinate(value) {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value !== "string" || value.trim() === "") {
    return Number.NaN;
  }

  return Number(value);
}

export function parseLocationForm(form = {}) {
  return {
    name: typeof form.name === "string" ? form.name.trim() : form.name,
    admin1: typeof form.admin1 === "string" ? form.admin1.trim() : form.admin1,
    country:
      typeof form.country === "string" ? form.country.trim() : form.country,
    latitude: parseCoordinate(form.latitude),
    longitude: parseCoordinate(form.longitude),
    timezone:
      typeof form.timezone === "string" ? form.timezone.trim() : form.timezone,
  };
}

// Both routes use the same weather service; one returns JSON, one renders a page.
export function createApp({
  weatherService = (location, options) => fetchCurrentWeather(location, undefined, options),
  historicalService = fetchHistoricalComparison,
} = {}) {
  const app = express();

  app.engine("ejs", ejs.renderFile);
  app.set("view engine", "ejs");
  app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));

  app.get("/", (request, response) => {
    response.render("index.ejs", { error: null });
  });

  app.post("/api/weather", express.json({ limit: "10kb" }), async (request, response) => {
    if (!request.is("application/json")) {
      return response.status(415).json({
        error: "Please try again.",
        details: ["Send the location as application/json."],
      });
    }

    const validationErrors = validateLocation(request.body);
    if (validationErrors.length > 0) {
      return response.status(400).json({
        error: "Please try again.",
        details: validationErrors,
      });
    }

    try {
      const location = parseLocationForm(request.body);
      const weather = await weatherService(location);
      return response.json(weather);
    } catch (error) {
      console.error("Open-Meteo request failed:", error.message);
      return response.status(502).json({ error: "Please try again." });
    }
  });

  // Keep malformed or oversized JSON responses readable by an API client.
  app.use("/api/weather", (error, request, response, next) => {
    if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      return response.status(error.status).json({
        error: "Please try again.",
        details: [error.type === "entity.too.large"
          ? "Request body must be no larger than 10 KB."
          : "Request body must contain valid JSON."],
      });
    }
    next(error);
  });

  // Fetches weather data and renders either the result page or a fresh search.
  app.post("/weather", async (request, response) => {
    const location = parseLocationForm(request.body);
    const validationErrors = validateLocation(location);

    if (validationErrors.length > 0) {
      return response.status(400).render("index.ejs", {
        error: "Please try again.",
      });
    }

    try {
      const weather = await weatherService(location, { includeDailyAverage: true });
      let comparison = null;
      if (weather.dailyAverage) {
        try {
          comparison = await historicalService(location, weather.dailyAverage);
        } catch (error) {
          console.error("Open-Meteo historical request failed:", error.message);
        }
      }
      return response.render("weather.ejs", { weather, comparison });
    } catch (error) {
      console.error("Open-Meteo request failed:", error.message);
      return response.status(502).render("index.ejs", {
        error: "Please try again.",
      });
    }
  });

  return app;
}

export default createApp();
