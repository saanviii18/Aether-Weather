import { Injectable, ServiceUnavailableException } from '@nestjs/common';

type Place = { name: string; latitude: number; longitude: number; country?: string; admin1?: string; timezone?: string };

@Injectable()
export class WeatherService {
  private readonly headers = { 'User-Agent': 'AetherWeather/1.0 (weather dashboard)' };

  async geocode(query: string): Promise<Place[]> {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', query);
    url.searchParams.set('count', '8');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');
    const data = await this.fetchJson(url.toString());
    return (data.results || []).map((p: any) => ({
      name: p.name, latitude: p.latitude, longitude: p.longitude,
      country: p.country, admin1: p.admin1, timezone: p.timezone,
    }));
  }

  async forCity(query: string) {
    const places = await this.geocode(query);
    if (!places.length) throw new ServiceUnavailableException('We could not find that place. Try a nearby city.');
    return this.forecast(places[0].latitude, places[0].longitude, places[0].name, places[0]);
  }

  async forecast(latitude: number, longitude: number, name: string, place?: Place) {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('timezone', place?.timezone || 'auto');
    url.searchParams.set('forecast_days', '10');
    url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m');
    url.searchParams.set('hourly', 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m');
    url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max');
    url.searchParams.set('temperature_unit', 'fahrenheit');
    url.searchParams.set('wind_speed_unit', 'mph');
    url.searchParams.set('precipitation_unit', 'inch');
    const data = await this.fetchJson(url.toString());
    return {
      location: { name, country: place?.country || '', region: place?.admin1 || '', latitude, longitude, timezone: data.timezone },
      current: data.current, hourly: data.hourly, daily: data.daily,
      units: { temperature: '°F', wind: 'mph', precipitation: 'in' },
    };
  }

  private async fetchJson(url: string): Promise<any> {
    try {
      const response = await fetch(url, { headers: this.headers, signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Open-Meteo returned HTTP ' + response.status);
      return await response.json();
    } catch (error) {
      console.error('[WeatherService] Open-Meteo request failed:', error instanceof Error ? error.message : 'Unknown error');
      throw new ServiceUnavailableException('Live weather is temporarily unavailable. Please try again in a moment.');
    }
  }
}

