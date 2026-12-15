(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const content = $('#page-content');
  const homeMarkup = content.innerHTML;
  const pages = { home: 'Overview', forecast: 'Forecast', radar: 'Radar map', planner: 'Day planner', cities: 'Saved cities' };
  const readPlannerPrefs = () => {
    try { return JSON.parse(localStorage.getItem('aether-planner-prefs') || '{}'); } catch { return {}; }
  };
  const defaults = [
    { name: 'New York', region: 'New York', country: 'United States', countryCode: 'US', latitude: 40.7128, longitude: -74.006 },
    { name: 'Seattle', region: 'Washington', country: 'United States', countryCode: 'US', latitude: 47.6062, longitude: -122.3321 },
    { name: 'San Francisco', region: 'California', country: 'United States', countryCode: 'US', latitude: 37.7749, longitude: -122.4194 }
  ];
  const weatherCodes = {
    0: ['Clear sky', '☀'], 1: ['Mostly clear', '🌤'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁'],
    45: ['Foggy', '〰'], 48: ['Freezing fog', '〰'], 51: ['Light drizzle', '🌦'], 53: ['Drizzle', '🌦'], 55: ['Heavy drizzle', '🌧'],
    56: ['Freezing drizzle', '🌧'], 57: ['Freezing drizzle', '🌧'], 61: ['Light rain', '🌦'], 63: ['Rain', '🌧'], 65: ['Heavy rain', '🌧'],
    66: ['Freezing rain', '🌧'], 67: ['Heavy freezing rain', '🌧'], 71: ['Light snow', '🌨'], 73: ['Snow', '🌨'], 75: ['Heavy snow', '❄'],
    77: ['Snow grains', '❄'], 80: ['Passing showers', '🌦'], 81: ['Showers', '🌧'], 82: ['Heavy showers', '🌧'],
    85: ['Snow showers', '🌨'], 86: ['Heavy snow showers', '🌨'], 95: ['Thunderstorms', '⛈'], 96: ['Thunder & hail', '⛈'], 99: ['Thunder & hail', '⛈']
  };
  const fahrenheitCountries = new Set(['US', 'BS', 'BZ', 'KY', 'PW', 'LR', 'MM']);
  let unit = localStorage.getItem('aether-unit') === 'F' ? 'F' : 'C';
  let currentPage = 'home';
  let currentWeather = null;
  const cityForecastCache = new Map();
  const cityForecastPending = new Map();
  const reverseLocationCache = new Map();
  let currentPlace = defaults[2];
  let pendingAddCity = false;
  let savedCities = readSaved();
  let searchTimer;
  let toastTimer;
  let radarMap = null;
  let radarFrames = [];
  let radarFrameIndex = -1;
  let radarOverlay = null;
  let radarTimer = null;
  let radarHost = '';
  const formatTemp = (f, withDegree = true) => {
    const value = unit === 'C' ? Math.round((Number(f) - 32) * 5 / 9) : Math.round(Number(f));
    return value + (withDegree ? '°' : '');
  };
  const info = code => weatherCodes[code] || ['Variable conditions', '☁'];
  const dateLabel = date => new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(date).toUpperCase();
  function readSaved() {
    try {
      const raw = localStorage.getItem('aether-cities');
      if (raw === null) return [];
      const stored = JSON.parse(raw);
      if (!Array.isArray(stored)) return [];
      return stored.filter(place => place && typeof place === 'object' && typeof place.name === 'string' && place.name.trim() &&
        Number.isFinite(Number(place.latitude)) && Number(place.latitude) >= -90 && Number(place.latitude) <= 90 &&
        Number.isFinite(Number(place.longitude)) && Number(place.longitude) >= -180 && Number(place.longitude) <= 180)
        .filter(place => !defaults.some(seed => seed.name === place.name && seed.latitude === Number(place.latitude) && seed.longitude === Number(place.longitude)))
        .slice(0, 12)
        .map(place => ({
          name: place.name.trim().slice(0, 80),
          region: typeof place.region === 'string' ? place.region.slice(0, 80) : '',
          admin1: typeof place.admin1 === 'string' ? place.admin1.slice(0, 80) : '',
          country: typeof place.country === 'string' ? place.country.slice(0, 80) : '',
          countryCode: typeof place.countryCode === 'string' && /^[A-Za-z]{2}$/.test(place.countryCode) ? place.countryCode.toUpperCase() : '',
          latitude: Number(place.latitude), longitude: Number(place.longitude),
          timezone: typeof place.timezone === 'string' && /^[A-Za-z0-9_+\/-]{1,64}$/.test(place.timezone) ? place.timezone : 'auto',
        }));
    } catch { return []; }
  }
  function writeSaved() {
    localStorage.setItem('aether-cities', JSON.stringify(savedCities));
    const badge = $('#city-count');
    if (badge) badge.textContent = savedCities.length;
  }
  function rememberCurrentLocation() {
    if (currentPlace?.latitude == null || currentPlace?.longitude == null) return;
    const index = savedCities.findIndex(place =>
      (place.name.toLowerCase() === currentPlace.name.toLowerCase() && (place.countryCode || '') === (currentPlace.countryCode || '')) ||
      (Math.abs(place.latitude - currentPlace.latitude) < 0.02 && Math.abs(place.longitude - currentPlace.longitude) < 0.02)
    );
    if (index < 0) savedCities.unshift({ ...currentPlace });
    else savedCities[index] = { ...currentPlace };
    writeSaved();
    if (currentPage === 'cities') paintCities();
  }
  function say(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
  }
  function esc(text) {
    return String(text || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function locationName(place) {
    const region = place.region || place.admin1 || '';
    const country = place.country || '';
    if (region && country === 'United States') return place.name + ', ' + (region === 'California' ? 'CA' : region === 'New York' ? 'NY' : region === 'Washington' ? 'WA' : region.slice(0, 2).toUpperCase());
    return place.name + (region ? ', ' + region : '');
  }
  async function fetchForecast(place) {
    const params = new URLSearchParams({
      latitude: String(place.latitude), longitude: String(place.longitude), timezone: place.timezone || 'auto',
      forecast_days: '10',
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
      hourly: 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max',
      temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch'
    });
    const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params);
    if (!response.ok) throw new Error('Weather data is temporarily unavailable. Please try again shortly.');
    const data = await response.json();
    return {
      location: { name: place.name, country: place.country || '', countryCode: place.countryCode || '', region: place.region || place.admin1 || '', latitude: place.latitude, longitude: place.longitude, timezone: data.timezone },
      current: data.current, hourly: data.hourly, daily: data.daily,
      units: { temperature: '°F', wind: 'mph', precipitation: 'in' }
    };
  }
  async function fetchWeather(place) {
    currentWeather = await fetchForecast(place);
    const loc = currentWeather.location;
    currentPlace = { ...place, ...loc };
    paint();
  }
  function getBrowserPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Location is not supported by this browser.'));
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  function setUnitForCountry(countryCode) {
    if (localStorage.getItem('aether-unit')) return;
    unit = fahrenheitCountries.has(String(countryCode || '').toUpperCase()) ? 'F' : 'C';
    $$('.unit-toggle button').forEach(button => button.classList.toggle('selected', button.dataset.unit === unit));
  }
  async function reverseGeocode(latitude, longitude) {
    const key = Math.round(latitude * 1000) + ',' + Math.round(longitude * 1000);
    if (reverseLocationCache.has(key)) return reverseLocationCache.get(key);
    try {
      const params = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), localityLanguage: (navigator.language || 'en').split('-')[0] });
      const response = await fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?' + params, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const data = await response.json();
      const place = {
        name: data.city || data.locality || data.principalSubdivision || 'Your location',
        region: data.principalSubdivision || '', country: data.countryName || '', countryCode: data.countryCode || ''
      };
      reverseLocationCache.set(key, place);
      return place;
    } catch { return null; }
  }
  async function useMyLocation(showMessage = true) {
    let position;
    try {
      position = await getBrowserPosition();
    } catch (error) {
      if (showMessage) say(error.code === 1 ? 'Allow location access in your browser to use this feature.' : 'Could not detect your location. Search for a city instead.');
      throw error;
    }
    const placeName = await reverseGeocode(position.coords.latitude, position.coords.longitude);
    setUnitForCountry(placeName?.countryCode);
    currentPlace = {
      name: placeName?.name || 'Your location', region: placeName?.region || '', country: placeName?.country || '',
      latitude: position.coords.latitude, longitude: position.coords.longitude,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'auto'
    };
    try {
      await fetchWeather(currentPlace);
      rememberCurrentLocation();
      if (showMessage) say('Showing weather for your location');
    } catch (error) {
      if (showMessage) say(error.message);
      throw error;
    }
  }
  async function loadInitialWeather() {
    try {
      await useMyLocation(false);
    } catch (locationError) {
      currentPlace = defaults[2];
      setUnitForCountry(currentPlace.countryCode);
      try {
        await fetchWeather(currentPlace);
        rememberCurrentLocation();
        if (locationError.code === 1) say('Location access is off; showing San Francisco.');
      } catch (error) { say(error.message); }
    }
  }
  function paint() {
    if (!currentWeather) return;
    if (currentPage === 'home') paintHome();
    if (currentPage === 'forecast') paintForecast();
    if (currentPage === 'radar') paintRadar();
    if (currentPage === 'planner') paintPlanner();
    if (currentPage === 'cities') paintCities();
    writeSaved();
  }
  function paintUnavailable(page) {
    if (page === 'home') return;
    content.innerHTML = titleBlock(pages[page], 'This section is ready, but needs a weather update to fill in the details.', 'AETHER WEATHER') +
      '<section class="panel" role="status" style="margin-top:18px;padding:24px"><h2 class="panel-title">Weather data is temporarily unavailable</h2><p class="muted">Check your connection, then try again. Your selected section will stay open.</p><button class="outline-button" id="refresh-button" style="margin-top:12px"><span>↻</span> Retry weather update</button></section>';
  }
  function paintHome() {
    const d = currentWeather.current;
    const today = currentWeather.daily;
    const loc = currentWeather.location;
    $('#welcome-title').textContent = locationName(loc);
    $('#hero-location').textContent = locationName(loc);
    $('#today-label').textContent = dateLabel(new Date());
    $('#current-temp').textContent = formatTemp(d.temperature_2m);
    $('#feels-temp').textContent = formatTemp(d.apparent_temperature);
    $('#high-temp').textContent = formatTemp(today.temperature_2m_max[0]);
    $('#low-temp').textContent = formatTemp(today.temperature_2m_min[0]);
    $('#current-condition').textContent = info(d.weather_code)[0];
    $('#current-icon').textContent = info(d.weather_code)[1];
    $('#wind-stat').innerHTML = Math.round(d.wind_speed_10m) + ' mph <i>↗</i>';
    $('#humidity-stat').textContent = Math.round(d.relative_humidity_2m) + '%';
    $('#rain-stat').textContent = Math.round(today.precipitation_probability_max?.[0] || 0) + '%';
    const uv = today.uv_index_max?.[0] || 0;
    $('#uv-stat').innerHTML = (uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : 'Very high') + ' <em>' + Math.round(uv) + '</em>';
    const saved = savedCities.some(c => c.name.toLowerCase() === loc.name.toLowerCase());
    $('#favorite-button').classList.toggle('saved', saved);
    $('#favorite-button').textContent = saved ? '♥' : '♡';
    $('#updated-time').textContent = 'Updated just now';
    renderHourly($('#hourly-list'), 8);
    renderWeek($('#week-list'), 7);
    const brief = makeBrief(d, today);
    $('#brief-copy').textContent = brief;
    $('#hour-note-text').textContent = noteFor(d, today);
  }
  function makeBrief(d, daily) {
    const code = d.weather_code, high = Math.round(daily.temperature_2m_max[0]), rain = Math.round(daily.precipitation_probability_max?.[0] || 0);
    if (code >= 95) return 'Storms are in the forecast. Keep plans flexible, bring a waterproof layer and stay indoors during lightning.';
    if (rain > 55) return 'Rain is likely today. A light waterproof layer will make getting around more comfortable.';
    if (high >= 80) return 'A warm day is taking shape. Keep water close and make time for a little shade this afternoon.';
    if (high < 48) return 'A cool day is ahead. Bundle up for the morning and give yourself a little extra time outdoors.';
    return 'A lovely day is taking shape. Take your lunch outside and enjoy ' + info(code)[0].toLowerCase() + ' skies through the afternoon.';
  }
  function noteFor(d, daily) {
    const rain = Math.round(daily.precipitation_probability_max?.[0] || 0);
    if (rain > 50) return 'Rain chances rise through the afternoon — bring an umbrella.';
    if (d.weather_code >= 95) return 'Thunderstorms nearby. Keep an eye on the sky.';
    if (d.temperature_2m > 79) return 'A warm afternoon is ahead. Take a water break outside.';
    return 'A good window for fresh air and a little sunshine.';
  }
  function hourLabel(time, first = false) {
    if (first) return 'Now';
    const d = new Date(time);
    return new Intl.DateTimeFormat('en', { hour: 'numeric' }).format(d);
  }
  function renderHourly(target, count) {
    const h = currentWeather.hourly;
    const now = new Date(currentWeather.current.time).getTime();
    let start = h.time.findIndex(t => new Date(t).getTime() >= now);
    if (start < 0) start = 0;
    target.innerHTML = Array.from({ length: count }, (_, offset) => {
      const i = (start + offset) % h.time.length;
      const item = info(h.weather_code[i]);
      const time = hourLabel(h.time[i], offset === 0);
      return '<button class="hour-item ' + (!offset ? 'active' : '') + '" data-hour="' + i + '"><small>' + time + '</small><span class="hour-icon">' + item[1] + '</span><span class="hour-temp">' + formatTemp(h.temperature_2m[i]) + '</span><span class="hour-rain">' + Math.round(h.precipitation_probability[i] || 0) + '%</span></button>';
    }).join('');
  }
  function renderWeek(target, count) {
    const d = currentWeather.daily;
    target.innerHTML = Array.from({ length: count }, (_, i) => {
      const dt = new Date(d.time[i] + 'T12:00:00');
      const label = i === 0 ? 'Today' : new Intl.DateTimeFormat('en', { weekday: 'short' }).format(dt);
      return '<div class="week-row"><span class="week-day">' + label + '</span><span class="week-icon">' + info(d.weather_code[i])[1] + '</span><span class="week-high">' + formatTemp(d.temperature_2m_max[i]) + '</span><span class="week-low">' + formatTemp(d.temperature_2m_min[i]) + '</span><span class="week-rain">' + Math.round(d.precipitation_probability_max?.[i] || 0) + '% rain</span></div>';
    }).join('');
  }
  function go(page) {
    if (!pages[page]) return;
    if (radarMap) { radarMap.remove(); radarMap = null; }
    clearInterval(radarTimer);
    radarTimer = null;
    currentPage = page;
    $$('.nav-link').forEach(n => n.classList.toggle('active', n.dataset.page === page));
    $('#crumb-page').textContent = pages[page];
    content.innerHTML = page === 'home' ? homeMarkup : '<div class="page-placeholder"></div>';
    if (currentWeather) paint();
    else paintUnavailable(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    $('#sidebar').classList.remove('open');
  }
  function titleBlock(title, subtitle, eyebrow = 'AETHER WEATHER') {
    return '<div class="page-title-row"><div class="eyebrow">' + eyebrow + '</div><h1>' + title + '</h1><p>' + subtitle + '</p></div>';
  }
  function paintForecast() {
    const daily = currentWeather.daily;
    const rows = daily.time.map((day, i) => {
      const dt = new Date(day + 'T12:00:00');
      const label = i === 0 ? 'Today' : new Intl.DateTimeFormat('en', { weekday: 'long' }).format(dt);
      return '<div class="forecast-row"><span class="day">' + label + ', ' + new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(dt) + '</span><span class="condition-cell">' + info(daily.weather_code[i])[0] + '</span><span>' + info(daily.weather_code[i])[1] + '</span><span class="range-track"><i class="range-fill" style="left:' + (i * 2) + '%;width:62%"></i></span><b style="text-align:right">' + formatTemp(daily.temperature_2m_max[i]) + '</b><span style="text-align:right;color:#9ba49e">' + formatTemp(daily.temperature_2m_min[i]) + '</span></div>';
    }).join('');
    content.innerHTML = titleBlock('Hourly & 10-day forecast', 'The shape of the day, then the week ahead.', 'YOUR FORECAST') +
      '<div class="forecast-layout"><section class="panel chart-panel"><div class="section-heading compact"><div><div class="eyebrow">NEXT 24 HOURS</div><h2 class="panel-title">Temperature & chance of rain</h2></div><div class="chart-legend"><span>Temperature</span><span>Rain chance</span></div></div><svg class="temp-chart" id="temp-chart" viewBox="0 0 900 170" preserveAspectRatio="none" aria-label="Hourly temperature chart"></svg></section><section class="panel"><div class="section-heading compact"><div><div class="eyebrow">THE WEEK AHEAD</div><h2 class="panel-title">10-day outlook</h2></div><span class="muted">High <b> / </b> Low</span></div><div class="forecast-list">' + rows + '</div></section></div>';
    drawChart();
  }
  function drawChart() {
    const svg = $('#temp-chart'), hourly = currentWeather.hourly;
    const now = new Date(currentWeather.current.time).getTime();
    let start = hourly.time.findIndex(t => new Date(t).getTime() >= now);
    if (start < 0) start = 0;
    const values = Array.from({ length: 12 }, (_, i) => hourly.temperature_2m[(start + i * 2) % hourly.time.length]);
    const min = Math.min(...values) - 3, max = Math.max(...values) + 3;
    const pts = values.map((v, i) => [32 + i * 75, 128 - ((v - min) / (max - min || 1)) * 91]);
    const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ',' + p[1]).join(' ');
    const area = path + ' L ' + pts[pts.length - 1][0] + ',145 L ' + pts[0][0] + ',145 Z';
    svg.innerHTML = '<defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#df9a70" stop-opacity=".19"/><stop offset="1" stop-color="#df9a70" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="M0 42H900 M0 86H900 M0 130H900" fill="none" stroke="#edf0eb"/><path d="' + area + '" fill="url(#area)"/><path d="' + path + '" fill="none" stroke="#d8906c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
      pts.map((p, i) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5" fill="#fff" stroke="#d8906c" stroke-width="2"/><text x="' + p[0] + '" y="' + (p[1] - 10) + '" text-anchor="middle" fill="#687970" font-size="10">' + formatTemp(values[i]) + '</text><text x="' + p[0] + '" y="163" text-anchor="middle" fill="#98a19b" font-size="9">' + hourLabel(hourly.time[(start + i * 2) % hourly.time.length]) + '</text>').join('');
  }
  function paintRadar() {
    const loc = currentWeather.location;
    content.innerHTML = titleBlock('Radar & precipitation map', 'Follow recent precipitation across your area.', 'RECENT RADAR') +
      '<div class="radar-layout"><section class="panel"><div class="section-heading compact"><div><div class="eyebrow">PRECIPITATION RADAR</div><h2 class="panel-title">' + esc(locationName(loc)) + ' & surrounding area</h2></div><span class="commute-chip" id="radar-status">LOADING</span></div><div class="radar-map" id="radar-map" aria-label="Weather radar map"><div class="radar-map-loading" id="radar-loading">Loading recent radar frames…</div></div><div class="map-toolbar"><button class="play-button" id="radar-play">▶ &nbsp;Play loop</button><input id="radar-timeline" type="range" min="0" max="0" value="0" aria-label="Radar time"><small id="radar-time">Loading radar time…</small></div></section><aside class="radar-side"><article class="radar-brief"><div class="eyebrow">AETHER RADAR BRIEF</div><h3>' + (Math.round(currentWeather.daily.precipitation_probability_max[0] || 0) > 40 ? 'A little rain may be on the way.' : 'Mostly calm skies in your area.') + '</h3><p>' + makeBrief(currentWeather.current, currentWeather.daily) + '</p></article><article class="panel"><div class="eyebrow">LOCAL CONDITIONS</div><div class="radar-metric"><span>Precipitation chance</span><b>' + Math.round(currentWeather.daily.precipitation_probability_max[0] || 0) + '%</b></div><div class="radar-metric"><span>Wind direction</span><b>' + Math.round(currentWeather.current.wind_direction_10m) + '° · ' + Math.round(currentWeather.current.wind_speed_10m) + ' mph</b></div><div class="radar-metric"><span>Humidity</span><b>' + currentWeather.current.relative_humidity_2m + '%</b></div></article><article class="panel"><div class="eyebrow">ABOUT THESE FRAMES</div><p>Radar imagery shows recent precipitation in 10-minute steps. The latest available frame may lag current conditions.</p></article></aside></div>';
    setupRadarMap(loc);
  }
  async function setupRadarMap(loc) {
    const status = $('#radar-status');
    if (!window.L) { status.textContent = 'MAP UNAVAILABLE'; $('#radar-loading').textContent = 'Map library did not load.'; return; }
    radarMap = L.map('radar-map', { zoomControl: true, scrollWheelZoom: false, minZoom: 3, maxZoom: 12 }).setView([loc.latitude, loc.longitude], 8);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(radarMap);
    L.circleMarker([loc.latitude, loc.longitude], { radius: 6, color: '#ffffff', weight: 3, fillColor: '#d8815c', fillOpacity: 1 }).addTo(radarMap).bindTooltip(esc(loc.name));
    try {
      const response = await fetch('https://api.rainviewer.com/public/weather-maps.json');
      if (!response.ok) throw new Error('Radar feed unavailable');
      const data = await response.json();
      radarFrames = data.radar?.past || [];
      if (!radarFrames.length) throw new Error('No recent radar frames are available for this area.');
      $('#radar-loading').remove();
      radarHost = data.host;
      $('#radar-timeline').max = String(radarFrames.length - 1);
      status.textContent = 'RECENT FRAMES';
      selectRadarFrame(radarFrames.length - 1, data.host);
      $('#radar-timeline').addEventListener('input', event => selectRadarFrame(Number(event.target.value), data.host));
    } catch (error) {
      status.textContent = 'RADAR UNAVAILABLE';
      $('#radar-loading').textContent = 'Recent radar is unavailable right now. The base map is still available.';
      $('#radar-time').textContent = 'Try again later';
    }
  }
  function selectRadarFrame(index, host) {
    if (!radarFrames.length || !radarMap) return;
    radarFrameIndex = Math.max(0, Math.min(radarFrames.length - 1, index));
    const frame = radarFrames[radarFrameIndex];
    if (radarOverlay) radarMap.removeLayer(radarOverlay);
    radarOverlay = L.tileLayer(host + frame.path + '/256/{z}/{x}/{y}/2/1_1.png', { opacity: 0.72, maxNativeZoom: 7, maxZoom: 12, attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>' }).addTo(radarMap);
    $('#radar-timeline').value = String(radarFrameIndex);
    $('#radar-time').textContent = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' }).format(new Date(frame.time * 1000));
  }
  function paintPlanner() {
    const d = currentWeather.current, daily = currentWeather.daily;
    const rain = daily.precipitation_probability_max[0] || 0;
    const hot = d.temperature_2m > 78, cool = d.temperature_2m < 52;
    const outfit = hot ? [['☀','Breathable top'],['⌑','Light trousers'],['◉','Sunglasses']] : cool ? [['◒','Warm knit'],['⌑','Long trousers'],['◉','Light jacket']] : [['◒','Light layers'],['⌑','Everyday trousers'],['◉','Comfortable shoes']];
    const prefs = readPlannerPrefs();
    content.innerHTML = '<section class="planner-hero"><div class="eyebrow">YOUR DAY, THOUGHTFULLY PLANNED</div><h1>A good day starts with a little foresight.</h1><p>Here’s a small plan for ' + esc(locationName(currentWeather.location)) + ', shaped around what the weather has in store.</p></section><div class="planner-grid"><article class="commute-card ai-plan-card"><div class="eyebrow">PERSONALIZED FOR YOU</div><h2>Make today feel like yours</h2><div class="sub">Tell Aether what matters today. Your choices stay in this browser.</div><div class="ai-preferences"><label>Today I’m planning to<select id="ai-activity"><option value="walk">Go for a walk</option><option value="run">Go for a run</option><option value="commute">Commute</option><option value="garden">Garden</option><option value="outdoor dining">Eat outdoors</option></select></label><label>My style is<select id="ai-style"><option value="casual layers">Casual layers</option><option value="sporty">Sporty</option><option value="minimal">Minimal</option><option value="modest">Modest</option></select></label><label class="ai-note-label">Anything else? <input id="ai-note" maxlength="100" placeholder="e.g. I prefer shade" /></label></div><button class="outline-button" id="ai-plan-generate" style="margin-top:13px"><span>✦</span> Create my plan</button><p class="ai-privacy">Your preferences stay in this browser. This free plan is created from your local forecast and does not call an AI service.</p><p id="ai-plan-result" class="ai-plan-result" aria-live="polite"></p></article><article class="commute-card"><div class="commute-top"><div><div class="eyebrow">ON THE WAY</div><h2>Work commute briefing</h2><div class="sub">A quick read before you head out</div></div><span class="commute-chip">' + (rain > 50 ? 'BRING AN UMBRELLA' : 'LOOKING GOOD') + '</span></div><div class="planner-insight"><span>✦</span><span>' + makeBrief(d, daily) + ' Winds are around ' + Math.round(d.wind_speed_10m) + ' mph. ' + (rain > 40 ? 'A compact umbrella is a good call.' : 'No need to rush — conditions look comfortable.') + '</span></div><div class="time-window"><div class="window-pill"><b>Morning</b><small>' + formatTemp(currentWeather.hourly.temperature_2m[8]) + ' · ' + info(currentWeather.hourly.weather_code[8])[0] + '</small></div><div class="window-pill"><b>Midday</b><small>' + formatTemp(daily.temperature_2m_max[0]) + ' · ' + Math.round(daily.precipitation_probability_max[0] || 0) + '% rain</small></div><div class="window-pill"><b>Evening</b><small>' + formatTemp(daily.temperature_2m_min[0] + 6) + ' · A little cooler</small></div></div></article><article class="commute-card"><div class="eyebrow">DRESS FOR THE DAY</div><h2>Layered outfit plan</h2><div class="sub">Comfortable for today&#39;s conditions</div><div class="outfit-items">' + outfit.map(item => '<div class="outfit-item"><span>' + item[0] + '</span><small>' + item[1] + '</small></div>').join('') + '</div><div class="planner-insight"><span>✦</span><span>' + (cool ? 'Mornings feel crisp. Layer up, then shed a layer as the day warms.' : hot ? 'Choose breathable fabrics and take a water break when the sun is strongest.' : 'Light layers give you options as the temperature shifts through the day.') + '</span></div></article><article class="commute-card"><div class="eyebrow">MAKE THE MOST OF IT</div><h2>Best outdoor windows</h2><div class="sub">A comfortable time to get outside</div><div class="time-window"><div class="window-pill"><b>9:00 – 11:00</b><small>' + formatTemp(currentWeather.hourly.temperature_2m[9]) + ' · fresh air</small></div><div class="window-pill"><b>3:00 – 5:00</b><small>' + formatTemp(currentWeather.hourly.temperature_2m[15]) + ' · afternoon light</small></div></div></article><article class="commute-card"><div class="eyebrow">ASK AETHER</div><h2>Ask about your day</h2><div class="sub">A few quick prompts to get you started</div><div class="brief-tags" style="margin-top:15px"><button class="brief-tags-button" data-prompt="walk">Is it a good day for a walk?</button><button class="brief-tags-button" data-prompt="rain">Will I need an umbrella?</button><button class="brief-tags-button" data-prompt="outfit">What should I wear?</button></div><p id="planner-answer" style="color:#718077;font-size:11px;line-height:1.6;margin:15px 0 0">Choose a prompt and I’ll take a look at today’s forecast.</p></article></div>';
    $('#ai-activity').value = ['walk', 'run', 'commute', 'garden', 'outdoor dining'].includes(prefs.activity) ? prefs.activity : 'walk';
    $('#ai-style').value = ['casual layers', 'sporty', 'minimal', 'modest'].includes(prefs.style) ? prefs.style : 'casual layers';
    $('#ai-note').value = typeof prefs.note === 'string' ? prefs.note.slice(0, 100) : '';

  }
  function paintCities() {
    const cards = savedCities.map((place, i) => {
      const identity = String(place.latitude) + ',' + String(place.longitude);
      const active = place.name.toLowerCase() === currentWeather.location.name.toLowerCase();
      const forecast = active ? currentWeather : cityForecastCache.get(identity);
      const temperature = forecast ? formatTemp(forecast.current.temperature_2m) : '…';
      const condition = forecast ? info(forecast.current.weather_code)[0] : 'Loading forecast';
      const icon = forecast ? info(forecast.current.weather_code)[1] : '◌';
      const high = forecast ? formatTemp(forecast.daily.temperature_2m_max[0]) : '—';
      const low = forecast ? formatTemp(forecast.daily.temperature_2m_min[0]) : '—';
      const days = forecast ? renderCityDays(forecast) : '<div class="city-day">Loading…</div>'.repeat(3);
      return '<article class="city-card ' + (active ? 'current' : '') + '" data-city-identity="' + esc(identity) + '"><div class="city-card-top"><div><h3>' + esc(place.name) + '</h3><small>' + esc(place.region || place.admin1 || place.country || '') + '</small></div><button class="remove-city" data-remove="' + i + '" aria-label="Remove ' + esc(place.name) + '">×</button></div><div class="city-temp">' + temperature + '</div><div class="city-weather"><span class="weather-mini">' + icon + '</span><span>' + condition + '</span></div><div class="city-card-bottom"><span>H ' + high + '</span><span>L ' + low + '</span><button class="text-link" data-city-index="' + i + '">View forecast →</button></div><div class="city-mini-forecast">' + days + '</div></article>';
    }).join('');
    content.innerHTML = '<div class="city-title-row">' + titleBlock('Saved cities', 'Keep an eye on the places that feel like home.', 'YOUR PLACES') + '<button class="outline-button" id="add-city">＋ Add city</button></div><div class="city-toolbar"><span class="muted">' + savedCities.length + (savedCities.length === 1 ? ' place saved' : ' places saved') + '</span></div><div class="city-cards">' + cards + '</div>';
    savedCities.forEach(place => loadCityCard(place));
  }
  async function loadCityCard(place) {
    const identity = String(place.latitude) + ',' + String(place.longitude);
    if (cityForecastCache.has(identity)) { updateCityCard(identity, cityForecastCache.get(identity)); return; }
    if (!cityForecastPending.has(identity)) {
      cityForecastPending.set(identity, fetchForecast(place).then(data => { cityForecastCache.set(identity, data); return data; }).catch(() => null).finally(() => cityForecastPending.delete(identity)));
    }
    const data = await cityForecastPending.get(identity);
    if (data) updateCityCard(identity, data);
  }
  function updateCityCard(identity, forecast) {
    const card = $$('.city-card').find(c => c.dataset.cityIdentity === identity);
    if (!card) return;
    $('.city-temp', card).textContent = formatTemp(forecast.current.temperature_2m);
    $('.weather-mini', card).textContent = info(forecast.current.weather_code)[1];
    $('.city-weather span:last-child', card).textContent = info(forecast.current.weather_code)[0];
    $('.city-card-bottom span:first-child', card).textContent = 'H ' + formatTemp(forecast.daily.temperature_2m_max[0]);
    $('.city-card-bottom span:nth-child(2)', card).textContent = 'L ' + formatTemp(forecast.daily.temperature_2m_min[0]);
    $('.city-mini-forecast', card).innerHTML = renderCityDays(forecast);
  }
  function renderCityDays(forecast) {
    return Array.from({ length: 3 }, (_, i) => {
      const date = new Date(forecast.daily.time[i] + 'T12:00:00');
      const day = i === 0 ? 'Today' : new Intl.DateTimeFormat('en', { weekday: 'short' }).format(date);
      return '<div class="city-day"><small>' + day + '</small><span>' + info(forecast.daily.weather_code[i])[1] + '</span><b>' + formatTemp(forecast.daily.temperature_2m_max[i]) + '</b></div>';
    }).join('');
  }
  async function findCities(query) {
    const box = $('#search-results');
    try {
      const params = new URLSearchParams({ name: query, count: '8', language: 'en', format: 'json' });
      const response = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + params);
      if (!response.ok) throw new Error('Search unavailable');
      const data = await response.json();
      const places = (data.results || []).map(p => ({ name: p.name, latitude: p.latitude, longitude: p.longitude, country: p.country, countryCode: p.country_code, admin1: p.admin1, timezone: p.timezone }));
      box.innerHTML = places.map((p, i) => '<button class="search-result" data-search-place="' + i + '"><span>⌖</span><span><b>' + esc(p.name) + '</b><small>' + esc([p.admin1, p.country].filter(Boolean).join(', ')) + '</small></span></button>').join('') || '<div style="padding:12px;color:#8c9690;font-size:11px">No places found.</div>';
      box._places = places;
      box.classList.remove('hidden');
    } catch { box.innerHTML = '<div style="padding:12px;color:#8c9690;font-size:11px">Could not search right now.</div>'; box.classList.remove('hidden'); }
  }
  function updateUnits(next) {
    unit = next;
    localStorage.setItem('aether-unit', unit);
    $$('.unit-toggle button').forEach(b => b.classList.toggle('selected', b.dataset.unit === unit));
    if (currentWeather) paint();
  }
  document.addEventListener('click', async event => {
    const pageButton = event.target.closest('[data-page]');
    if (pageButton) { event.preventDefault(); go(pageButton.dataset.page); return; }
    const unitButton = event.target.closest('[data-unit]');
    if (unitButton) { updateUnits(unitButton.dataset.unit); return; }
    if (event.target.closest('#mobile-menu')) { $('#sidebar').classList.toggle('open'); return; }
    if (event.target.closest('#location-button')) { useMyLocation(true).catch(() => {}); return; }
    if (event.target.closest('#refresh-button')) {
      try { await fetchWeather(currentPlace); say('Forecast refreshed'); } catch (e) { say(e.message); }
      return;
    }
    if (event.target.closest('#favorite-button')) {
      const exists = savedCities.some(c => c.name.toLowerCase() === currentWeather.location.name.toLowerCase());
      if (exists) { savedCities = savedCities.filter(c => c.name.toLowerCase() !== currentWeather.location.name.toLowerCase()); say('Removed from saved cities'); }
      else { savedCities.unshift(currentPlace); say('Added to your saved cities'); }
      writeSaved(); paint();
      return;
    }
    const searchResult = event.target.closest('[data-search-place]');
    if (searchResult) {
      const place = $('#search-results')._places[Number(searchResult.dataset.searchPlace)];
      $('#search-results').classList.add('hidden'); $('#city-search').value = '';
      setUnitForCountry(place.countryCode);
      if (pendingAddCity) {
        pendingAddCity = false;
        if (!savedCities.some(c => c.name.toLowerCase() === place.name.toLowerCase())) savedCities.unshift(place);
        writeSaved(); currentPlace = place; go('cities');
        try { await fetchWeather(place); say('City added to your list'); } catch (e) { say(e.message); }
        return;
      }
      currentPlace = place; go('home');
      try { await fetchWeather(place); } catch (e) { say(e.message); }
      return;
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) { savedCities.splice(Number(remove.dataset.remove), 1); writeSaved(); paintCities(); say('City removed'); return; }
    const cityLink = event.target.closest('[data-city-index]');
    if (cityLink) { const place = savedCities[Number(cityLink.dataset.cityIndex)]; setUnitForCountry(place.countryCode); currentPlace = place; go('home'); try { await fetchWeather(place); } catch (e) { say(e.message); } return; }
    if (event.target.closest('#add-city, #add-city-secondary')) { pendingAddCity = true; $('#city-search').focus(); say('Search for a city above to add it'); return; }
    if (event.target.closest('#ai-plan-generate')) {
      const result = $('#ai-plan-result');
      const preferences = { activity: $('#ai-activity').value, style: $('#ai-style').value, note: $('#ai-note').value.trim().slice(0, 100) };
      localStorage.setItem('aether-planner-prefs', JSON.stringify(preferences));
      const d = currentWeather.current, daily = currentWeather.daily;
      const rainChance = Number(daily.precipitation_probability_max[0] || 0);
      const temperature = Number(d.temperature_2m);
      const condition = info(d.weather_code)[0].toLowerCase();
      const activityNames = { walk: 'a walk', run: 'a run', commute: 'your commute', garden: 'time in the garden', 'outdoor dining': 'eating outdoors' };
      let timing;
      if (rainChance >= 55) timing = 'Rain is likely, so choose a covered option or keep an umbrella close.';
      else if (temperature > 88) timing = 'Plan outdoor time for the cooler morning or evening and take water.';
      else if (temperature < 48) timing = 'The cooler air may feel brisk; a warm layer will help.';
      else timing = 'Conditions look comfortable for getting outside.';
      if (preferences.activity === 'run' && rainChance >= 40) timing = 'Showers may interrupt a run; consider a covered route or a flexible start time.';
      if (preferences.activity === 'outdoor dining' && rainChance >= 35) timing = 'Pick a table with cover in case showers pass through.';
      let outfit = preferences.style === 'sporty' ? 'A sporty, quick-drying outfit and comfortable shoes should work well.'
        : preferences.style === 'minimal' ? 'Keep it simple with comfortable, breathable pieces and shoes suited to the conditions.'
        : preferences.style === 'modest' ? 'Choose breathable coverage and comfortable shoes, with a light layer if needed.'
        : 'Casual layers and comfortable shoes give you flexibility through the day.';
      if (temperature > 82) outfit += ' Choose light fabrics and sun protection.';
      if (temperature < 55) outfit += ' Add a warm outer layer.';
      if (/\bblack\b/i.test(preferences.note)) outfit += ' For your all-black preference, try breathable black fabrics; add a dark lightweight layer if the evening cools.';
      else if (preferences.note) outfit += ' Your note: ' + preferences.note + '.';
      const rainAdvice = rainChance >= 40 ? ` Rain chance: ${rainChance}%; bring an umbrella.` : ` Rain chance: ${rainChance}%; rain looks less likely.`;
      result.textContent = `${locationName(currentWeather.location)}: ${condition}, ${formatTemp(temperature)} now with a high of ${formatTemp(daily.temperature_2m_max[0])} and a low of ${formatTemp(daily.temperature_2m_min[0])}. For ${activityNames[preferences.activity] || 'your plans'}, ${timing} ${outfit}${rainAdvice} This plan uses only your forecast and stays on this device.`;
      return;
    }
    const prompt = event.target.closest('[data-prompt]');
    if (prompt) {
      const d = currentWeather.current, daily = currentWeather.daily;
      const text = prompt.dataset.prompt === 'walk'
        ? (daily.precipitation_probability_max[0] > 45 ? 'A walk can still be lovely — take a light rain layer and pick a shorter route.' : 'Yes. Conditions look comfortable for a walk today. Try late morning for a pleasant window.')
        : prompt.dataset.prompt === 'rain'
          ? (daily.precipitation_probability_max[0] > 40 ? 'There is a decent chance of rain today. It is worth bringing a compact umbrella.' : 'Rain chances are low today. You can probably leave the umbrella at home.')
          : (d.temperature_2m < 52 ? 'A warm layer will feel good, especially earlier and later in the day.' : d.temperature_2m > 78 ? 'Go for breathable fabrics, sunscreen, and sunglasses.' : 'Light layers and comfortable shoes should work well today.');
      $('#planner-answer').textContent = text;
      return;
    }
    if (event.target.closest('#radar-play')) {
      const button = $('#radar-play');
      if (radarTimer) { clearInterval(radarTimer); radarTimer = null; button.textContent = '▶   Play loop'; }
      else if (radarFrames.length) { radarTimer = setInterval(() => selectRadarFrame((radarFrameIndex + 1) % radarFrames.length, radarHost), 650); button.textContent = 'Ⅱ   Pause loop'; }
    }
    const hour = event.target.closest('[data-hour]');
    if (hour) { $$('.hour-item').forEach(x => x.classList.remove('active')); hour.classList.add('active'); }
    if (!event.target.closest('.search')) $('#search-results').classList.add('hidden');
  });
  $('#search-form').addEventListener('submit', async event => {
    event.preventDefault();
    const query = $('#city-search').value.trim();
    if (query) await findCities(query);
  });
  $('#city-search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    const query = $('#city-search').value.trim();
    if (query.length < 2) { $('#search-results').classList.add('hidden'); return; }
    searchTimer = setTimeout(() => findCities(query), 280);
  });
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#city-search').focus(); }
    if (event.key === 'Escape') $('#search-results').classList.add('hidden');
  });
  $$('.unit-toggle button').forEach(b => b.classList.toggle('selected', b.dataset.unit === unit));
  $('#today-label').textContent = dateLabel(new Date());
  writeSaved();
  loadInitialWeather();
})();

