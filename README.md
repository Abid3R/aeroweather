# AeroWeather

A premium, production-ready weather dashboard with a glassmorphic **bento grid** layout, animated atmospheric backgrounds, and fluid **Framer Motion** interactions.

Built with **React 18 + Vite + Tailwind CSS + Framer Motion**. All weather icons and metric graphics are hand-authored inline SVGs — zero external asset dependencies. Live data comes from **[Open-Meteo](https://open-meteo.com/)** — a free API that needs **no key and no signup**.

## Features

- **Live weather** for any city via the free Open-Meteo API (no API key required)
- Responsive bento grid with staggered, 3D card entrance animations
- Pointer-driven **3D tilt** on every card with a glass glare that tracks the cursor
- Glassmorphic cards over an animated mesh gradient that shifts color with the weather condition
- ⌘K command bar for searching locations
- Hero card, 7-day forecast, animated wind compass, UV gauge, humidity/air-quality rings, and a sunrise/sunset arc
- C° / F° toggle with a sliding indicator
- Skeleton loading states and `prefers-reduced-motion` support

## Run locally

Requires [Node.js](https://nodejs.org/) 18+.

```bash
npm install
npm run dev
```

Then open the URL printed in the terminal (usually http://localhost:5173).

To preview a production build locally:

```bash
npm run build
npm run preview
```

## Deploy to Vercel

**Option A — GitHub (recommended)**

1. Push this folder to a new GitHub repository.
2. Go to [vercel.com/new](https://vercel.com/new) and import the repository.
3. Vercel auto-detects Vite. Keep the defaults:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
4. Click **Deploy**.

**Option B — Vercel CLI**

```bash
npm i -g vercel
vercel
```

Follow the prompts; accept the detected defaults.

## Weather data (Open-Meteo)

Live data is fetched in `src/AeroWeather.jsx` by the `fetchWeather(query)` function,
which calls three free Open-Meteo endpoints — geocoding, forecast, and air quality.
No API key, account, or environment variable is needed, so deployment works out of
the box on Vercel.

`fetchWeather` returns a single documented `WeatherShape` object that the rest of the
UI consumes, so swapping in a different provider only requires editing that one
function.

## Tech

| Tool | Purpose |
| --- | --- |
| React 18 | UI |
| Vite 5 | Dev server + bundler |
| Tailwind CSS 3.4 | Styling |
| Framer Motion 11 | Animation |
| Open-Meteo | Free weather + air-quality data (no key) |
