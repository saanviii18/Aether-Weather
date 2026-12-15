import { Injectable, ServiceUnavailableException, GatewayTimeoutException } from '@nestjs/common';

@Injectable()
export class AiService {
  async createWeatherPlan(body: Record<string, unknown>) {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new ServiceUnavailableException('AI is not enabled yet. Add OPENAI_API_KEY to the Render service environment to turn it on.');

    const city = this.clean(body.city, 100);
    const rawPreferences = body.preferences && typeof body.preferences === 'object' ? body.preferences as Record<string, unknown> : {};
    const rawWeather = body.weather && typeof body.weather === 'object' ? body.weather as Record<string, unknown> : {};
    const allowed = (value: unknown, values: string[]) => typeof value === 'string' && values.includes(value) ? value : values[0];
    const preferences = {
      activity: allowed(rawPreferences.activity, ['walk', 'run', 'commute', 'garden', 'outdoor dining']),
      style: allowed(rawPreferences.style, ['casual layers', 'sporty', 'minimal', 'modest']),
      note: this.clean(rawPreferences.note, 100),
    };
    const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
    const weather = {
      temperatureUnit: rawWeather.temperatureUnit === 'C' ? 'Celsius' : 'Fahrenheit',
      windUnit: rawWeather.windUnit === 'km/h' ? 'km/h' : 'mph',
      temperature: num(rawWeather.temperature), feelsLike: num(rawWeather.feelsLike),
      conditionCode: num(rawWeather.conditionCode), wind: num(rawWeather.wind),
      rainChance: num(rawWeather.rainChance), high: num(rawWeather.high), low: num(rawWeather.low),
      nextHours: Array.isArray(rawWeather.nextHours) ? rawWeather.nextHours.slice(0, 6).map((entry: any) => ({
        hour: this.clean(entry?.hour, 20), temperature: num(entry?.temperature), conditionCode: num(entry?.conditionCode), rainChance: num(entry?.rainChance),
      })) : [],
    };
    if (!city) throw new ServiceUnavailableException('Please refresh the forecast and try again.');

    const input = [
      'Create a concise, practical, personalized day plan using only the supplied weather facts. Do not invent forecast values or claim certainty. If a field is missing, leave it out. Mention the place, activity fit, clothing, timing, and useful preparation. Keep it warm and specific, about 100 words.',
      `Place: ${city}`,
      `Preferences: ${JSON.stringify(preferences).slice(0, 500)}`,
      `Weather forecast: ${JSON.stringify(weather)}`,
    ].join('\n');

    let response: Response;
    try {
      response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-6-luna', input, max_output_tokens: 220, store: false }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new GatewayTimeoutException('The AI planner could not be reached. Please try again shortly.');
    }
    if (!response.ok) {
      // Never return provider details or credentials to the browser.
      throw new ServiceUnavailableException('The AI planner is temporarily unavailable. Please check the server AI configuration.');
    }
    const result = await response.json() as { output?: Array<{ content?: Array<{ type?: string; text?: string }> }> };
    const plan = result.output?.flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text?.trim();
    if (!plan) throw new ServiceUnavailableException('The AI planner did not return a plan. Please try again.');
    return { plan };
  }

  private clean(value: unknown, max: number) {
    return typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max) : '';
  }
}

