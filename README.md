# Aether Weather

A responsive weather dashboard based on Stitch project `Modern AI Weather App` (project `9619639308643523135`). NestJS serves the browser app and provides a small weather API backed by Open-Meteo.

## Start locally

```sh
npm install
npm run start:dev
```

Open http://localhost:3000. For a production build, run `npm run build` and then `npm start`.

## API

- `GET /api/weather?q=San%20Francisco` — resolve a place and return current, hourly, and 10-day weather.
- `GET /api/weather?lat=37.77&lon=-122.42&q=San%20Francisco` — fetch weather for coordinates.
- `GET /api/geocode?q=San%20Francisco` — return matching places.

The app defaults to San Francisco. Saved cities and temperature units are stored in the browser. Weather is fetched from Open-Meteo at request time; no API key is required.

Radar imagery uses RainViewer's public historical frames (past two hours at ten-minute intervals) and OpenStreetMap tiles. RainViewer's public API is for personal and educational use; replace it with a provider licensed for your intended use before a commercial launch. The daily planner currently creates forecast-based suggestions locally and does not call an AI model.
