/**
 * AeroWeather — a premium, production-ready weather dashboard.
 * --------------------------------------------------------------
 * Single-file React component. Tailwind CSS + Framer Motion.
 * Zero external asset dependencies — every icon is an inline SVG.
 *
 * Setup:
 *   npm i framer-motion
 *   Tailwind must be configured (https://tailwindcss.com/docs/installation).
 *   Recommended font: Inter. Add to index.html <head>:
 *     <link rel="preconnect" href="https://fonts.googleapis.com">
 *     <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
 *
 * Usage:
 *   import AeroWeather from './AeroWeather';
 *   export default () => <AeroWeather />;
 *
 * Plugging in a real API:
 *   The `useWeather` hook is the single integration point. Replace the
 *   body of `fetchWeather()` with a call to OpenWeatherMap (or any provider)
 *   and map the response into the `WeatherShape` object documented below.
 */

import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  useMotionValue,
  useSpring,
  useTransform,
} from "framer-motion";

/* ------------------------------------------------------------------ *
 *  1. DATA LAYER — mock data + the single API integration point
 * ------------------------------------------------------------------ */

/**
 * WeatherShape (the contract every "provider" must satisfy):
 * {
 *   location:  string,
 *   region:    string,
 *   localTime: Date,
 *   condition: 'sunny'|'clear-night'|'cloudy'|'rainy'|'stormy'|'snowy',
 *   summary:   string,
 *   tempC:     number,
 *   feelsC:    number,
 *   highC:     number,
 *   lowC:      number,
 *   wind:      { speed: number, deg: number, gust: number },  // km/h, degrees
 *   uv:        number,   // 0–11+
 *   humidity:  number,   // 0–100
 *   aqi:       number,   // US AQI 0–500
 *   sun:       { sunrise: number, sunset: number },           // 0–24 (hours)
 *   forecast:  Array<{ day: string, condition: Condition, highC: number, lowC: number }>,
 * }
 */

// Quick-pick chips. You can still search ANY city in the world by typing it —
// these are just popular shortcuts shown when the search box is empty.
const SEARCH_SUGGESTIONS = [
  "Dhaka",
  "Chattogram",
  "Sylhet",
  "London",
  "New York",
  "Tokyo",
  "Paris",
  "Dubai",
  "Singapore",
  "Sydney",
  "Toronto",
  "Los Angeles",
  "Berlin",
  "Mumbai",
  "Delhi",
  "Istanbul",
  "Cairo",
  "Moscow",
  "Beijing",
  "Shanghai",
  "Seoul",
  "Bangkok",
  "Kuala Lumpur",
  "Jakarta",
  "Karachi",
  "Riyadh",
  "Madrid",
  "Rome",
  "Amsterdam",
  "São Paulo",
  "Mexico City",
  "Cape Town",
  "Nairobi",
  "Lagos",
  "Reykjavik",
];

/**
 * WMO weather-interpretation code → AeroWeather condition.
 * Reference: https://open-meteo.com/en/docs (weather variable documentation).
 */
function wmoToCondition(code, isDay = true) {
  if (code === 0 || code === 1) return isDay ? "sunny" : "clear-night";
  if (code === 2 || code === 3 || code === 45 || code === 48) return "cloudy";
  if (code >= 95) return "stormy";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snowy";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rainy";
  return "cloudy";
}

const WMO_SUMMARY = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Dense drizzle",
  56: "Freezing drizzle",
  57: "Freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light showers",
  81: "Rain showers",
  82: "Violent showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Severe thunderstorm",
};

// "2026-05-31T14:30" (location-local, no offset) → Date with those wall-clock fields.
function parseLocalISO(s) {
  if (!s) return new Date();
  const [date, time = "00:00"] = s.split("T");
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return new Date(y, mo - 1, d, h, mi);
}

// "2026-05-31T06:12" → 6.2 (decimal hours, 0–24).
function isoToDecimalHour(s) {
  if (!s) return 0;
  const [, time = "0:0"] = s.split("T");
  const [h, mi] = time.split(":").map(Number);
  return h + mi / 60;
}

function shortWeekday(dateStr) {
  const [y, mo, d] = dateStr.split("-").map(Number);
  return new Date(y, mo - 1, d).toLocaleDateString("en-US", { weekday: "short" });
}

/**
 * The ONLY function to swap when wiring a different provider.
 * Returns a Promise<WeatherShape>.
 *
 * Powered by Open-Meteo (https://open-meteo.com) — free, no API key, no signup.
 * Three calls: geocoding → forecast → air quality.
 */
const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Network error (${res.status}).`);
  return res.json();
}

// Turn an ISO-3166 alpha-2 country code into its flag emoji (e.g. "BD" → 🇧🇩).
// Built from regional-indicator code points, so it needs no image assets.
function flagEmoji(cc) {
  if (!cc || cc.length !== 2) return "🌍";
  const A = 0x1f1e6;
  const base = "A".charCodeAt(0);
  return String.fromCodePoint(
    ...[...cc.toUpperCase()].map((c) => A + (c.charCodeAt(0) - base))
  );
}

/**
 * Live geocoder for the search box. Returns up to `count` matching places with
 * the metadata the UI needs (flag, region, coordinates) so a pick can fetch
 * weather straight from coordinates — no second, ambiguous name lookup.
 */
async function searchPlaces(query, count = 6) {
  const q = query.trim();
  if (!q) return [];
  const geo = await getJSON(
    `${GEO_URL}?name=${encodeURIComponent(q)}&count=${count}&language=en&format=json`
  );
  return (geo?.results || []).map((p) => ({
    id: p.id,
    name: p.name,
    country: p.country,
    countryCode: p.country_code,
    flag: flagEmoji(p.country_code),
    region: [p.admin1, p.country].filter(Boolean).join(", "),
    lat: p.latitude,
    lon: p.longitude,
  }));
}

// Reverse-geocode coordinates → a human place name (used after browser
// geolocation). BigDataCloud's client endpoint is free, keyless and CORS-safe.
async function reverseGeocode(lat, lon) {
  try {
    const j = await getJSON(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
    );
    const name = j.city || j.locality || j.principalSubdivision || "Your location";
    const region = [j.principalSubdivision, j.countryName].filter(Boolean).join(", ");
    return { name, region };
  } catch {
    return { name: "Your location", region: "" };
  }
}

// Core: given a resolved place, fetch the forecast + air quality and map the
// responses into the single `WeatherShape` the whole UI consumes.
async function fetchWeatherAt({ lat, lon, name, region }) {
  const forecastUrl =
    `${FORECAST_URL}?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,sunrise,sunset" +
    "&timezone=auto&wind_speed_unit=kmh&forecast_days=7";
  const airUrl = `${AIR_URL}?latitude=${lat}&longitude=${lon}&current=us_aqi&timezone=auto`;

  const [wx, air] = await Promise.all([
    getJSON(forecastUrl),
    getJSON(airUrl).catch(() => null), // AQI is best-effort; never block on it
  ]);

  const cur = wx.current;
  const daily = wx.daily;
  const isDay = cur.is_day === 1;

  const forecast = daily.time.map((t, i) => ({
    day: shortWeekday(t),
    condition: wmoToCondition(daily.weather_code[i], true),
    highC: Math.round(daily.temperature_2m_max[i]),
    lowC: Math.round(daily.temperature_2m_min[i]),
  }));

  return {
    location: name,
    region,
    localTime: parseLocalISO(cur.time),
    condition: wmoToCondition(cur.weather_code, isDay),
    summary: WMO_SUMMARY[cur.weather_code] || "—",
    tempC: Math.round(cur.temperature_2m),
    feelsC: Math.round(cur.apparent_temperature),
    highC: Math.round(daily.temperature_2m_max[0]),
    lowC: Math.round(daily.temperature_2m_min[0]),
    wind: {
      speed: Math.round(cur.wind_speed_10m),
      deg: Math.round(cur.wind_direction_10m),
      gust: Math.round(cur.wind_gusts_10m),
    },
    uv: Math.round(daily.uv_index_max[0] ?? 0),
    humidity: Math.round(cur.relative_humidity_2m),
    aqi: Math.round(air?.current?.us_aqi ?? 0),
    sun: {
      sunrise: isoToDecimalHour(daily.sunrise[0]),
      sunset: isoToDecimalHour(daily.sunset[0]),
    },
    forecast,
  };
}

// Search by city name → coordinates → weather.
async function fetchWeather(query) {
  const q = (query || "").trim();
  if (!q) throw new Error("Type a city to search.");
  const geo = await getJSON(
    `${GEO_URL}?name=${encodeURIComponent(q)}&count=1&language=en&format=json`
  );
  const place = geo?.results?.[0];
  if (!place) throw new Error(`Couldn't find “${q}”. Try another city.`);
  return fetchWeatherAt({
    lat: place.latitude,
    lon: place.longitude,
    name: place.name,
    region: [place.admin1, place.country].filter(Boolean).join(", "),
  });
}

// Fetch directly from coordinates (browser geolocation or a picked search hit).
// A known name/region skips the reverse-geocode round-trip.
async function fetchWeatherByCoords(lat, lon, name, region) {
  let label = name;
  let area = region;
  if (!label) {
    const rev = await reverseGeocode(lat, lon);
    label = rev.name;
    area = rev.region;
  }
  return fetchWeatherAt({ lat, lon, name: label, region: area });
}

// Promise wrapper around the callback-based Geolocation API.
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => reject(err),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 }
    );
  });
}

// ── Persistence + refresh tuning ──────────────────────────────────
const LS_CITY = "aeroweather:lastCity";
const LS_UNIT = "aeroweather:unit";
const REFRESH_MS = 10 * 60 * 1000; // re-pull live data every 10 minutes
const DEFAULT_CITY = "Dhaka";

function readLastCity() {
  try {
    return localStorage.getItem(LS_CITY) || DEFAULT_CITY;
  } catch {
    return DEFAULT_CITY;
  }
}

/**
 * The single data hook. A "request" is either a city name or a pair of
 * coordinates, so the same machinery powers text search, search-result picks
 * and browser geolocation. It also persists the last city, auto-refreshes on a
 * timer, and silently re-pulls when the tab regains focus.
 */
function useWeather() {
  const [request, setRequest] = useState(() => ({
    type: "city",
    value: readLastCity(),
  }));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async (req, { silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const result =
        req.type === "coords"
          ? await fetchWeatherByCoords(req.lat, req.lon, req.name, req.region)
          : await fetchWeather(req.value);
      setData(result);
      try {
        localStorage.setItem(LS_CITY, result.location);
      } catch {
        /* storage may be unavailable (private mode) — non-fatal */
      }
    } catch (e) {
      // A failed silent refresh keeps the last good data on screen.
      if (!silent) setError(e?.message || "Could not load weather.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Load whenever the active request changes.
  useEffect(() => {
    load(request);
  }, [request, load]);

  // Background refresh: every REFRESH_MS and whenever the tab becomes visible.
  useEffect(() => {
    const id = setInterval(() => load(request, { silent: true }), REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        load(request, { silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [request, load]);

  const setQuery = useCallback((city) => {
    setRequest({ type: "city", value: city });
  }, []);

  const selectPlace = useCallback((place) => {
    setRequest({
      type: "coords",
      lat: place.lat,
      lon: place.lon,
      name: place.name,
      region: place.region,
    });
  }, []);

  const locate = useCallback(async () => {
    const { lat, lon } = await getPosition();
    setRequest({ type: "coords", lat, lon });
  }, []);

  const reload = useCallback(() => load(request), [load, request]);

  const query = data?.location ?? (request.type === "city" ? request.value : "");

  return { data, loading, error, query, setQuery, selectPlace, locate, reload };
}

/* ------------------------------------------------------------------ *
 *  2. THEME — atmospheric profiles per weather condition
 * ------------------------------------------------------------------ */

const CONDITION_THEME = {
  sunny: {
    label: "Sunny",
    glow: "#f59e0b",
    mesh: ["#f59e0b", "#fb7185", "#6366f1"],
    accent: "text-amber-300",
    ring: "ring-amber-400/30",
  },
  "clear-night": {
    label: "Clear",
    glow: "#6366f1",
    mesh: ["#312e81", "#4338ca", "#0ea5e9"],
    accent: "text-indigo-300",
    ring: "ring-indigo-400/30",
  },
  cloudy: {
    label: "Cloudy",
    glow: "#94a3b8",
    mesh: ["#475569", "#64748b", "#38bdf8"],
    accent: "text-slate-300",
    ring: "ring-slate-400/30",
  },
  rainy: {
    label: "Rainy",
    glow: "#38bdf8",
    mesh: ["#0c4a6e", "#0369a1", "#64748b"],
    accent: "text-sky-300",
    ring: "ring-sky-400/30",
  },
  stormy: {
    label: "Stormy",
    glow: "#818cf8",
    mesh: ["#1e1b4b", "#334155", "#7c3aed"],
    accent: "text-violet-300",
    ring: "ring-violet-400/30",
  },
  snowy: {
    label: "Snowy",
    glow: "#bae6fd",
    mesh: ["#334155", "#64748b", "#bae6fd"],
    accent: "text-sky-100",
    ring: "ring-sky-200/30",
  },
};

/* ------------------------------------------------------------------ *
 *  3. ICONS — inline, self-contained SVGs
 * ------------------------------------------------------------------ */

const Icon = {
  Sun: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  ),
  Moon: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  ),
  Cloud: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.6 1.5A4 4 0 0 0 6.5 19z" />
    </svg>
  ),
  Rain: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M17.5 15a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.6 1.5A4 4 0 0 0 6.5 15z" />
      <path d="M8 19l-1 2M12 19l-1 2M16 19l-1 2" />
    </svg>
  ),
  Storm: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M17.5 14a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.6 1.5A4 4 0 0 0 6.5 14z" />
      <path d="M12 13l-2 4h3l-2 4" />
    </svg>
  ),
  Snow: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M17.5 15a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.6 1.5A4 4 0 0 0 6.5 15z" />
      <path d="M9 19h.01M12 20h.01M15 19h.01M12 17h.01" />
    </svg>
  ),
  Search: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  ),
  Wind: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M3 8h12a3 3 0 1 0-3-3M3 12h17a3 3 0 1 1-3 3M3 16h10a3 3 0 1 1-3 3" />
    </svg>
  ),
  Drop: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M12 2.7 6.3 9.2a7.5 7.5 0 1 0 11.4 0z" />
    </svg>
  ),
  Leaf: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M11 20A7 7 0 0 1 4 13c0-6 6-9 16-9 0 8-3 14-9 16z" />
      <path d="M4 20c4-3 7-6 9-9" />
    </svg>
  ),
  Uv: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
    </svg>
  ),
  Pin: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  ),
  Locate: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" {...p}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2v3.2M12 18.8V22M2 12h3.2M18.8 12H22" />
    </svg>
  ),
};

function conditionIcon(condition) {
  switch (condition) {
    case "sunny": return Icon.Sun;
    case "clear-night": return Icon.Moon;
    case "cloudy": return Icon.Cloud;
    case "rainy": return Icon.Rain;
    case "stormy": return Icon.Storm;
    case "snowy": return Icon.Snow;
    default: return Icon.Cloud;
  }
}

/* ------------------------------------------------------------------ *
 *  4. UTILITIES
 * ------------------------------------------------------------------ */

const cToF = (c) => Math.round((c * 9) / 5 + 32);
const fmtTemp = (c, unit) => (unit === "C" ? Math.round(c) : cToF(c));
const fmtTime = (d) =>
  d?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) ?? "--:--";
const hourToLabel = (h) => {
  const hr = Math.floor(h);
  const min = Math.round((h - hr) * 60);
  const am = hr < 12;
  const h12 = hr % 12 === 0 ? 12 : hr % 12;
  return `${h12}:${String(min).padStart(2, "0")} ${am ? "AM" : "PM"}`;
};
const compassLabel = (deg) => {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
};

function uvMeta(uv) {
  if (uv <= 2) return { label: "Low", color: "#22c55e" };
  if (uv <= 5) return { label: "Moderate", color: "#eab308" };
  if (uv <= 7) return { label: "High", color: "#f97316" };
  if (uv <= 10) return { label: "Very High", color: "#ef4444" };
  return { label: "Extreme", color: "#a855f7" };
}
function aqiMeta(aqi) {
  if (aqi <= 50) return { label: "Good", color: "#22c55e" };
  if (aqi <= 100) return { label: "Moderate", color: "#eab308" };
  if (aqi <= 150) return { label: "Unhealthy (SG)", color: "#f97316" };
  if (aqi <= 200) return { label: "Unhealthy", color: "#ef4444" };
  return { label: "Hazardous", color: "#a855f7" };
}
function humidityMeta(h) {
  if (h < 30) return { label: "Dry", color: "#f97316" };
  if (h <= 60) return { label: "Comfortable", color: "#22c55e" };
  return { label: "Humid", color: "#38bdf8" };
}

/* ------------------------------------------------------------------ *
 *  5. MOTION VARIANTS
 * ------------------------------------------------------------------ */

const gridVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.08 } },
};
const cardVariants = {
  hidden: { opacity: 0, y: 26, scale: 0.96, rotateX: -14 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    rotateX: 0,
    transition: { type: "spring", stiffness: 220, damping: 24 },
  },
};

/* ------------------------------------------------------------------ *
 *  6. SHARED CARD SHELL
 * ------------------------------------------------------------------ */

function Card({ className = "", children, interactive = true, tilt = 7, ...rest }) {
  const reduce = useReducedMotion();
  const active = interactive && !reduce;

  // Pointer-driven 3D tilt. Raw motion values are smoothed with springs so the
  // card follows the cursor with a fluid, weighty feel instead of snapping.
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const rotateX = useSpring(rx, { stiffness: 150, damping: 18, mass: 0.4 });
  const rotateY = useSpring(ry, { stiffness: 150, damping: 18, mass: 0.4 });
  // A soft glare that tracks the pointer adds the premium glass sheen.
  const glareX = useTransform(ry, [-tilt, tilt], ["18%", "82%"]);
  const glareY = useTransform(rx, [tilt, -tilt], ["18%", "82%"]);
  const glare = useTransform(
    [glareX, glareY],
    ([gx, gy]) =>
      `radial-gradient(420px circle at ${gx} ${gy}, rgba(255,255,255,0.07), transparent 60%)`
  );

  function handleMove(e) {
    if (!active) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    ry.set(px * tilt * 2);
    rx.set(py * -tilt * 2);
  }
  function handleLeave() {
    rx.set(0);
    ry.set(0);
  }

  return (
    <motion.section
      variants={cardVariants}
      layout
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      whileHover={active ? { y: -4, transition: { duration: 0.2 } } : undefined}
      style={
        active
          ? { rotateX, rotateY, transformPerspective: 1000, transformStyle: "preserve-3d" }
          : undefined
      }
      className={
        "group relative overflow-hidden rounded-3xl border border-slate-800/80 " +
        "bg-slate-900/40 backdrop-blur-md shadow-[0_8px_30px_rgba(0,0,0,0.35)] " +
        "[will-change:transform] " +
        className
      }
      {...rest}
    >
      {active && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ background: glare }}
        />
      )}
      {children}
    </motion.section>
  );
}

function CardLabel({ icon: IconC, children, accent = "text-slate-400" }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <IconC className={`h-4 w-4 ${accent}`} />
      <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
        {children}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 *  7. ANIMATED BACKGROUND MESH
 * ------------------------------------------------------------------ */

function AtmosphericBackground({ theme }) {
  const reduce = useReducedMotion();
  const [a, b, c] = theme.mesh;
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-slate-950">
      <motion.div
        className="absolute -top-1/3 -left-1/4 h-[70vh] w-[70vh] rounded-full blur-[120px]"
        animate={
          reduce ? { opacity: 0.4 } : { x: [0, 60, 0], y: [0, 40, 0], opacity: [0.35, 0.5, 0.35] }
        }
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
        style={{ backgroundColor: a }}
      />
      <motion.div
        className="absolute top-1/4 right-0 h-[60vh] w-[60vh] rounded-full blur-[120px]"
        animate={
          reduce ? { opacity: 0.4 } : { x: [0, -50, 0], y: [0, 30, 0], opacity: [0.3, 0.45, 0.3] }
        }
        transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
        style={{ backgroundColor: b }}
      />
      <motion.div
        className="absolute bottom-0 left-1/3 h-[55vh] w-[55vh] rounded-full blur-[130px]"
        animate={
          reduce ? { opacity: 0.35 } : { x: [0, 40, 0], y: [0, -30, 0], opacity: [0.25, 0.4, 0.25] }
        }
        transition={{ duration: 20, repeat: Infinity, ease: "easeInOut" }}
        style={{ backgroundColor: c }}
      />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,transparent_0%,rgba(2,6,23,0.6)_100%)]" />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 *  8. COMMAND / SEARCH BAR (⌘K)
 * ------------------------------------------------------------------ */

function CommandBar({ open, setOpen, onSelectCity, onSelectPlace, currentQuery }) {
  const [input, setInput] = useState("");
  const [places, setPlaces] = useState([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef(null);
  const seq = useRef(0); // guards against out-of-order debounced responses

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setInput("");
      setPlaces([]);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  const trimmed = input.trim();

  // Debounced live geocoder search. The Open-Meteo geocoder resolves any city
  // worldwide and returns country + flag metadata for each match.
  useEffect(() => {
    if (!trimmed) {
      setPlaces([]);
      setSearching(false);
      return;
    }
    const id = ++seq.current;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const found = await searchPlaces(trimmed, 6);
        if (id === seq.current) setPlaces(found);
      } catch {
        if (id === seq.current) setPlaces([]);
      } finally {
        if (id === seq.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [trimmed]);

  const choosePlace = (place) => {
    onSelectPlace(place);
    setOpen(false);
  };
  const chooseCity = (city) => {
    onSelectCity(city);
    setOpen(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[14vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div
            className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Search location"
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900/90 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3.5">
              {searching ? (
                <motion.span
                  className="h-5 w-5 shrink-0 rounded-full border-2 border-slate-600 border-t-sky-400"
                  animate={{ rotate: 360 }}
                  transition={{ duration: 0.7, repeat: Infinity, ease: "linear" }}
                />
              ) : (
                <Icon.Search className="h-5 w-5 shrink-0 text-slate-400" />
              )}
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (places[0]) choosePlace(places[0]);
                    else if (trimmed) chooseCity(trimmed);
                  }
                }}
                placeholder="Search for a city…"
                className="w-full bg-transparent text-base text-slate-100 placeholder-slate-500 outline-none"
              />
              <kbd className="hidden rounded-md border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:block">
                ESC
              </kbd>
            </div>
            <ul className="max-h-72 overflow-y-auto p-2">
              {/* Empty input → preset suggestion chips */}
              {!trimmed &&
                SEARCH_SUGGESTIONS.slice(0, 8).map((city) => (
                  <li key={city}>
                    <button
                      onClick={() => chooseCity(city)}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-800/80 focus:bg-slate-800/80 focus:outline-none"
                    >
                      <Icon.Pin className="h-4 w-4 text-slate-500 group-hover:text-sky-400" />
                      <span className="text-sm text-slate-200">{city}</span>
                      {city.toLowerCase() === (currentQuery || "").toLowerCase() && (
                        <span className="ml-auto text-[10px] uppercase tracking-wider text-sky-400">
                          Current
                        </span>
                      )}
                    </button>
                  </li>
                ))}

              {/* Live geocoder results with country flags */}
              {trimmed &&
                places.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => choosePlace(p)}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-800/80 focus:bg-slate-800/80 focus:outline-none"
                    >
                      <span className="grid h-6 w-6 shrink-0 place-items-center text-lg leading-none">
                        {p.flag}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-slate-200">{p.name}</span>
                        <span className="block truncate text-xs text-slate-500">{p.region}</span>
                      </span>
                    </button>
                  </li>
                ))}

              {/* No matches → free-text fallback */}
              {trimmed && !searching && places.length === 0 && (
                <li key="__freetext__">
                  <button
                    onClick={() => chooseCity(trimmed)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-800/80 focus:bg-slate-800/80 focus:outline-none"
                  >
                    <Icon.Search className="h-4 w-4 text-sky-400" />
                    <span className="text-sm text-slate-200">Search “{trimmed}”</span>
                    <span className="ml-auto text-[10px] uppercase tracking-wider text-slate-500">
                      Enter
                    </span>
                  </button>
                </li>
              )}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ *
 *  9. HERO WEATHER CARD
 * ------------------------------------------------------------------ */

function HeroCard({ data, unit, theme }) {
  const Cond = conditionIcon(data.condition);
  const reduce = useReducedMotion();
  return (
    <Card className="col-span-2 row-span-2 p-7 lg:p-8">
      {/* condition glow */}
      <motion.div
        aria-hidden
        className="absolute -right-10 -top-10 h-48 w-48 rounded-full blur-3xl"
        style={{ backgroundColor: theme.glow, opacity: 0.18 }}
        animate={reduce ? {} : { scale: [1, 1.12, 1] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      />
      <div className="relative flex h-full flex-col justify-between gap-6">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 text-slate-300">
              <Icon.Pin className="h-4 w-4" />
              <h2 className="text-lg font-semibold tracking-tight">{data.location}</h2>
            </div>
            <p className="mt-0.5 text-sm text-slate-500">{data.region}</p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-slate-700/70 bg-slate-800/40 px-3 py-1.5">
            <LivePulse />
            <span className="text-xs font-medium text-slate-300">{fmtTime(data.localTime)}</span>
          </div>
        </div>

        <div className="flex items-end gap-5">
          <motion.div
            className={theme.accent}
            animate={reduce ? {} : { y: [0, -6, 0] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
          >
            <Cond className="h-20 w-20 lg:h-24 lg:w-24" />
          </motion.div>
          <div>
            <div className="flex items-start">
              <AnimatePresence mode="popLayout">
                <motion.span
                  key={`${data.location}-${unit}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="text-7xl font-light leading-none tracking-tighter text-white lg:text-8xl"
                >
                  {fmtTemp(data.tempC, unit)}
                </motion.span>
              </AnimatePresence>
              <span className="mt-2 text-2xl font-light text-slate-400">°{unit}</span>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Feels like {fmtTemp(data.feelsC, unit)}°
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-base font-medium text-slate-200">{data.summary}</p>
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <span className="flex items-center gap-1">
              <span className="text-rose-400">↑</span> {fmtTemp(data.highC, unit)}°
            </span>
            <span className="flex items-center gap-1">
              <span className="text-sky-400">↓</span> {fmtTemp(data.lowC, unit)}°
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}

function LivePulse() {
  const reduce = useReducedMotion();
  return (
    <span className="relative flex h-2 w-2">
      {!reduce && (
        <motion.span
          className="absolute inline-flex h-full w-full rounded-full bg-emerald-400"
          animate={{ scale: [1, 2.4], opacity: [0.6, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
        />
      )}
      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
    </span>
  );
}

/* ------------------------------------------------------------------ *
 *  10. 7-DAY FORECAST
 * ------------------------------------------------------------------ */

function ForecastCard({ data, unit }) {
  const lows = data.forecast.map((d) => d.lowC);
  const highs = data.forecast.map((d) => d.highC);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = Math.max(1, max - min);

  return (
    <Card className="col-span-2 p-6">
      <CardLabel icon={Icon.Cloud}>7-Day Forecast</CardLabel>
      <div className="space-y-1">
        {data.forecast.map((d, i) => {
          const Cond = conditionIcon(d.condition);
          const left = ((d.lowC - min) / span) * 100;
          const width = ((d.highC - d.lowC) / span) * 100;
          return (
            <motion.div
              key={d.day}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.3 }}
              className="grid grid-cols-[2.5rem_1.5rem_1fr_2.5rem] items-center gap-3 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-slate-800/40"
            >
              <span className="text-sm font-medium text-slate-300">{d.day}</span>
              <Cond className="h-5 w-5 text-slate-400" />
              <div className="relative h-1.5 w-full rounded-full bg-slate-800">
                <motion.div
                  className="absolute h-full rounded-full bg-gradient-to-r from-sky-400 to-amber-400"
                  initial={{ width: 0 }}
                  animate={{ width: `${width}%` }}
                  transition={{ delay: 0.12 * i, duration: 0.5, ease: "easeOut" }}
                  style={{ left: `${left}%` }}
                />
              </div>
              <div className="flex justify-end gap-1.5 text-sm tabular-nums">
                <span className="text-slate-200">{fmtTemp(d.highC, unit)}°</span>
                <span className="text-slate-500">{fmtTemp(d.lowC, unit)}°</span>
              </div>
            </motion.div>
          );
        })}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 *  11. WIND — animated compass needle
 * ------------------------------------------------------------------ */

function WindCard({ data, unit }) {
  const reduce = useReducedMotion();
  const { deg, speed, gust } = data.wind;
  const speedDisplay = unit === "C" ? speed : Math.round(speed * 0.621);
  const gustDisplay = unit === "C" ? gust : Math.round(gust * 0.621);
  const unitLabel = unit === "C" ? "km/h" : "mph";

  return (
    <Card className="p-6">
      <CardLabel icon={Icon.Wind}>Wind</CardLabel>
      <div className="flex items-center gap-5">
        <div className="relative h-24 w-24 shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full">
            <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(148,163,184,0.15)" strokeWidth="2" />
            {["N", "E", "S", "W"].map((d, i) => (
              <text
                key={d}
                x="50"
                y={i === 0 ? 14 : i === 2 ? 90 : 53}
                dx={i === 1 ? 38 : i === 3 ? -38 : 0}
                textAnchor="middle"
                className="fill-slate-500"
                fontSize="9"
                fontWeight="600"
              >
                {d}
              </text>
            ))}
            <motion.g
              animate={{ rotate: deg }}
              transition={
                reduce
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 60, damping: 12 }
              }
              style={{ originX: "50px", originY: "50px" }}
            >
              <path d="M50 18 L57 52 L50 46 L43 52 Z" fill="#38bdf8" />
              <path d="M50 82 L43 50 L50 54 L57 50 Z" fill="#475569" />
            </motion.g>
            <circle cx="50" cy="50" r="4" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
          </svg>
        </div>
        <div>
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-light text-white">{speedDisplay}</span>
            <span className="text-sm text-slate-400">{unitLabel}</span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            From {compassLabel(deg)} ({deg}°)
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Gusts {gustDisplay} {unitLabel}
          </p>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 *  12. UV INDEX — curved gauge
 * ------------------------------------------------------------------ */

function UVCard({ data }) {
  const meta = uvMeta(data.uv);
  const pct = Math.min(data.uv / 11, 1);
  // semicircle arc, radius 40, circumference of half = π*r
  const r = 40;
  const arcLen = Math.PI * r;
  const dash = arcLen * pct;

  return (
    <Card className="p-6">
      <CardLabel icon={Icon.Uv}>UV Index</CardLabel>
      <div className="flex flex-col items-center">
        <div className="relative h-[72px] w-[120px]">
          <svg viewBox="0 0 100 56" className="h-full w-full">
            <path
              d="M10 50 A40 40 0 0 1 90 50"
              fill="none"
              stroke="rgba(148,163,184,0.15)"
              strokeWidth="8"
              strokeLinecap="round"
            />
            <motion.path
              d="M10 50 A40 40 0 0 1 90 50"
              fill="none"
              stroke={meta.color}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={arcLen}
              initial={{ strokeDashoffset: arcLen }}
              animate={{ strokeDashoffset: arcLen - dash }}
              transition={{ duration: 0.9, ease: "easeOut" }}
            />
          </svg>
          <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
            <span className="text-2xl font-light text-white">{data.uv}</span>
          </div>
        </div>
        <span
          className="mt-1 rounded-full px-3 py-0.5 text-xs font-medium"
          style={{ backgroundColor: `${meta.color}22`, color: meta.color }}
        >
          {meta.label}
        </span>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 *  13. HUMIDITY + AIR QUALITY
 * ------------------------------------------------------------------ */

function StatRing({ value, max, color, suffix, big }) {
  const r = 26;
  const circ = 2 * Math.PI * r;
  const pct = Math.min(value / max, 1);
  return (
    <div className="relative h-[68px] w-[68px] shrink-0">
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(148,163,184,0.15)" strokeWidth="6" />
        <motion.circle
          cx="32" cy="32" r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: circ - circ * pct }}
          transition={{ duration: 0.9, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-sm font-medium text-white">
          {big}
          <span className="text-[10px] text-slate-400">{suffix}</span>
        </span>
      </div>
    </div>
  );
}

function HumidityCard({ data }) {
  const meta = humidityMeta(data.humidity);
  return (
    <Card className="p-6">
      <CardLabel icon={Icon.Drop}>Humidity</CardLabel>
      <div className="flex items-center gap-4">
        <StatRing value={data.humidity} max={100} color={meta.color} big={data.humidity} suffix="%" />
        <div>
          <p className="text-sm font-medium" style={{ color: meta.color }}>{meta.label}</p>
          <p className="mt-1 text-xs text-slate-500">Relative humidity</p>
        </div>
      </div>
    </Card>
  );
}

function AirQualityCard({ data }) {
  const meta = aqiMeta(data.aqi);
  return (
    <Card className="p-6">
      <CardLabel icon={Icon.Leaf}>Air Quality</CardLabel>
      <div className="flex items-center gap-4">
        <StatRing value={data.aqi} max={300} color={meta.color} big={data.aqi} suffix="" />
        <div>
          <p className="text-sm font-medium" style={{ color: meta.color }}>{meta.label}</p>
          <p className="mt-1 text-xs text-slate-500">US AQI</p>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 *  14. SUNRISE / SUNSET — arc path
 * ------------------------------------------------------------------ */

function SunArcCard({ data }) {
  const reduce = useReducedMotion();
  const { sunrise, sunset } = data.sun;
  const now = data.localTime.getHours() + data.localTime.getMinutes() / 60;
  const dayLen = Math.max(0.01, sunset - sunrise);
  const prog = Math.min(1, Math.max(0, (now - sunrise) / dayLen));
  const isDay = now >= sunrise && now <= sunset;

  // arc geometry: width 200, baseline y=70, peak height 50
  const W = 200, BASE = 70, PEAK = 14;
  const x = 10 + prog * (W - 20);
  // parabola for the sun position along the arc
  const t = prog;
  const y = BASE - 4 * (BASE - PEAK) * t * (1 - t);

  return (
    <Card className="col-span-2 p-6">
      <CardLabel icon={Icon.Sun} accent="text-amber-300">Sunrise &amp; Sunset</CardLabel>
      <div className="flex items-center justify-between gap-4">
        <div className="text-center">
          <p className="text-xs text-slate-500">Sunrise</p>
          <p className="mt-1 text-base font-medium text-slate-100">{hourToLabel(sunrise)}</p>
        </div>

        <div className="relative h-[80px] flex-1">
          <svg viewBox="0 0 200 80" className="h-full w-full overflow-visible">
            <defs>
              <linearGradient id="aw-sun-arc" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.2" />
                <stop offset="50%" stopColor="#f59e0b" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.2" />
              </linearGradient>
            </defs>
            <line x1="6" y1={BASE} x2={W - 6} y2={BASE} stroke="rgba(148,163,184,0.2)" strokeWidth="1" />
            {/* full path (dim) */}
            <path
              d={`M10 ${BASE} Q100 ${BASE - 4 * (BASE - PEAK) * 0.5 * 0.5 * 4 / 4 - 0} ${W - 10} ${BASE}`}
              fill="none"
              stroke="rgba(148,163,184,0.18)"
              strokeWidth="2"
              strokeDasharray="3 4"
            />
            {/* traversed path (bright) */}
            <motion.path
              d={`M10 ${BASE} Q${10 + (x - 10) / 2} ${BASE - (BASE - y) * 1.6} ${x} ${y}`}
              fill="none"
              stroke="url(#aw-sun-arc)"
              strokeWidth="2.5"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1, ease: "easeOut" }}
            />
            <motion.circle
              cx={x}
              cy={y}
              r="6"
              fill={isDay ? "#fbbf24" : "#94a3b8"}
              initial={{ scale: 0 }}
              animate={reduce ? { scale: 1 } : { scale: [1, 1.15, 1] }}
              transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
              style={{ filter: "drop-shadow(0 0 6px rgba(251,191,36,0.7))" }}
            />
          </svg>
        </div>

        <div className="text-center">
          <p className="text-xs text-slate-500">Sunset</p>
          <p className="mt-1 text-base font-medium text-slate-100">{hourToLabel(sunset)}</p>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 *  15. SKELETON LOADER
 * ------------------------------------------------------------------ */

function Shimmer({ className = "" }) {
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-slate-800/40 ${className}`}>
      <motion.div
        className="absolute inset-0 bg-gradient-to-r from-transparent via-slate-700/40 to-transparent"
        animate={{ x: ["-100%", "100%"] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
      />
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid auto-rows-[minmax(120px,auto)] grid-cols-2 gap-4 lg:grid-cols-4">
      <Shimmer className="col-span-2 row-span-2 h-full min-h-[280px]" />
      <Shimmer className="col-span-2 min-h-[260px]" />
      <Shimmer className="min-h-[150px]" />
      <Shimmer className="min-h-[150px]" />
      <Shimmer className="min-h-[150px]" />
      <Shimmer className="min-h-[150px]" />
      <Shimmer className="col-span-2 min-h-[150px]" />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 *  16. UNIT TOGGLE
 * ------------------------------------------------------------------ */

function UnitToggle({ unit, setUnit }) {
  return (
    <div className="relative flex items-center rounded-full border border-slate-700/70 bg-slate-900/60 p-1 backdrop-blur-md">
      {["C", "F"].map((u) => (
        <button
          key={u}
          onClick={() => setUnit(u)}
          className="relative z-10 cursor-pointer rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors"
          style={{ color: unit === u ? "#0f172a" : "#94a3b8" }}
          aria-pressed={unit === u}
        >
          °{u}
          {unit === u && (
            <motion.span
              layoutId="unit-pill"
              className="absolute inset-0 -z-10 rounded-full bg-slate-100"
              transition={{ type: "spring", stiffness: 360, damping: 30 }}
            />
          )}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 *  17. ROOT
 * ------------------------------------------------------------------ */

export default function AeroWeather() {
  const { data, loading, error, query, setQuery, selectPlace, locate, reload } = useWeather();
  const [unit, setUnit] = useState(() => {
    try { return localStorage.getItem(LS_UNIT) || "C"; } catch { return "C"; }
  });
  const [cmdOpen, setCmdOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const theme = useMemo(
    () => CONDITION_THEME[data?.condition] ?? CONDITION_THEME.sunny,
    [data]
  );

  // Persist unit preference
  useEffect(() => {
    try { localStorage.setItem(LS_UNIT, unit); } catch {}
  }, [unit]);

  // Dynamic document title — "23° Dhaka · AeroWeather"
  useEffect(() => {
    document.title = data
      ? `${fmtTemp(data.tempC, unit)}°${unit} ${data.location} · AeroWeather`
      : "AeroWeather";
  }, [data, unit]);

  // Permission-aware auto-locate on first load (only if already granted)
  useEffect(() => {
    let cancelled = false;
    if (!navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((status) => {
        if (!cancelled && status.state === "granted") {
          locate().catch(() => {});
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [locate]);

  const handleLocate = useCallback(async () => {
    setLocating(true);
    try {
      await locate();
    } catch {
      /* permission denied / unavailable — keep current city silently */
    } finally {
      setLocating(false);
    }
  }, [locate]);

  return (
    <div className="min-h-dvh w-full font-[Inter,system-ui,sans-serif] text-slate-100 antialiased">
      <AtmosphericBackground theme={theme} />
      <CommandBar
        open={cmdOpen}
        setOpen={setCmdOpen}
        onSelectCity={setQuery}
        onSelectPlace={selectPlace}
        currentQuery={query}
      />

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
        {/* Top bar */}
        <header className="mb-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BrandMark theme={theme} />
            <span className="text-lg font-semibold tracking-tight">AeroWeather</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => setCmdOpen(true)}
              className="group flex cursor-pointer items-center gap-2 rounded-full border border-slate-700/70 bg-slate-900/60 px-3.5 py-2 text-sm text-slate-400 backdrop-blur-md transition-colors hover:border-slate-600 hover:text-slate-200"
            >
              <Icon.Search className="h-4 w-4" />
              <span className="hidden sm:inline">Search city</span>
              <kbd className="ml-1 hidden rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium sm:inline">
                ⌘K
              </kbd>
            </button>
            <button
              onClick={handleLocate}
              disabled={locating}
              title="Use my location"
              aria-label="Use my location"
              className="grid h-[38px] w-[38px] cursor-pointer place-items-center rounded-full border border-slate-700/70 bg-slate-900/60 text-slate-400 backdrop-blur-md transition-colors hover:border-slate-600 hover:text-slate-200 disabled:cursor-default disabled:opacity-60"
            >
              <motion.span
                animate={locating ? { rotate: 360 } : { rotate: 0 }}
                transition={locating ? { duration: 1, repeat: Infinity, ease: "linear" } : { duration: 0.2 }}
                className="grid place-items-center"
              >
                <Icon.Locate className="h-4 w-4" />
              </motion.span>
            </button>
            <UnitToggle unit={unit} setUnit={setUnit} />
          </div>
        </header>

        {/* Body */}
        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="skeleton"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <SkeletonGrid />
            </motion.div>
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : (
            <motion.div
              key={data.location}
              variants={gridVariants}
              initial="hidden"
              animate="show"
              className="grid auto-rows-[minmax(0,auto)] grid-cols-2 gap-4 [perspective:1400px] [transform-style:preserve-3d] lg:grid-cols-4"
            >
              <HeroCard data={data} unit={unit} theme={theme} />
              <ForecastCard data={data} unit={unit} />
              <WindCard data={data} unit={unit} />
              <UVCard data={data} />
              <HumidityCard data={data} />
              <AirQualityCard data={data} />
              <SunArcCard data={data} />
            </motion.div>
          )}
        </AnimatePresence>

        <footer className="mt-10 flex items-center justify-between text-xs text-slate-600">
          <span>Live data · <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="text-slate-500 transition-colors hover:text-slate-300">Open-Meteo</a> · auto-refreshes every 10 min</span>
          <span>AeroWeather</span>
        </footer>
      </div>
    </div>
  );
}

function BrandMark({ theme }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative grid h-8 w-8 place-items-center">
      <svg viewBox="0 0 32 32" className="h-8 w-8">
        <defs>
          <radialGradient id="aw-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={theme.glow} />
            <stop offset="100%" stopColor={theme.glow} stopOpacity="0" />
          </radialGradient>
        </defs>
        <motion.circle
          cx="16" cy="16" r="6"
          fill="url(#aw-core)"
          animate={reduce ? {} : { scale: [1, 1.15, 1] }}
          transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          style={{ originX: "16px", originY: "16px" }}
        />
        <motion.ellipse
          cx="16" cy="16" rx="13" ry="5"
          fill="none" stroke={theme.glow} strokeOpacity="0.7" strokeWidth="1.3"
          animate={reduce ? {} : { rotate: 360 }}
          transition={{ duration: 14, repeat: Infinity, ease: "linear" }}
          style={{ originX: "16px", originY: "16px" }}
        />
        <motion.ellipse
          cx="16" cy="16" rx="5" ry="13"
          fill="none" stroke="#38bdf8" strokeOpacity="0.6" strokeWidth="1.3"
          animate={reduce ? {} : { rotate: -360 }}
          transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
          style={{ originX: "16px", originY: "16px" }}
        />
      </svg>
    </span>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="grid place-items-center rounded-3xl border border-slate-800/80 bg-slate-900/40 p-12 text-center backdrop-blur-md"
    >
      <Icon.Cloud className="h-10 w-10 text-slate-600" />
      <p className="mt-4 text-base font-medium text-slate-200">Couldn’t load the forecast</p>
      <p className="mt-1 text-sm text-slate-500">{message}</p>
      <button
        onClick={onRetry}
        className="mt-5 cursor-pointer rounded-full bg-slate-100 px-5 py-2 text-sm font-medium text-slate-900 transition-transform active:scale-95"
      >
        Try again
      </button>
    </motion.div>
  );
}
